'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { crearServidor } = require('../src/servidor');
const { crearCertificadorInfile } = require('../src/certificadores/infile');
const { crearExtractor } = require('../src/ia/extractor');
const { crearTranscriptor } = require('../src/ia/transcriptor');
const { crearWhatsapp } = require('../src/whatsapp');
const { montar, logSilencioso } = require('./utilidades');

const respJson = (obj, status = 200) => ({ ok: status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) });

async function levantar(app) {
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  return { srv, url: `http://127.0.0.1:${srv.address().port}` };
}

test('Webhook: verificación, firma y respuesta por WhatsApp', async () => {
  const { cfg, db, conv } = montar({
    respuestas: [{ receptor_nombre: 'Juan', receptor_nit: 'CF', items: [{ descripcion: 'Consultoría', cantidad: 1, precio_unitario: 500, tipo: 'S' }] }],
  });
  const enviados = [];
  const whatsapp = {
    enviarTexto: async (to, t) => enviados.push({ to, t }),
    enviarDocumento: async (to, ruta, nombre) => enviados.push({ to, nombre }),
    marcarLeido: async () => {},
    descargarMedia: async () => ({ buffer: Buffer.from('img'), mime: 'image/jpeg' }),
  };
  const { app, colas } = crearServidor({ cfg, db, whatsapp, conversacion: conv, log: logSilencioso });
  const { srv, url } = await levantar(app);
  try {
    let r = await fetch(`${url}/webhook?hub.mode=subscribe&hub.verify_token=secreto-verificacion&hub.challenge=123`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '123');
    r = await fetch(`${url}/webhook?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=123`);
    assert.equal(r.status, 403);

    const enviar = async (cuerpo, firma) => {
      const raw = JSON.stringify(cuerpo);
      const sig = firma ?? 'sha256=' + crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex');
      return fetch(`${url}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: raw });
    };
    const mensaje = (id, from, body) => ({ entry: [{ changes: [{ value: { messages: [{ id, from, type: 'text', text: { body } }] } }] }] });
    const esperarColas = async () => {
      while (colas.size) await Promise.all([...colas.values()]);
    };

    r = await enviar(mensaje('m1', '50255551234', 'hola'), 'sha256=falsa');
    assert.equal(r.status, 401);

    r = await enviar(mensaje('m2', '50299999999', 'factura'));
    assert.equal(r.status, 200);
    await esperarColas();
    assert.deepEqual(enviados.pop(), { to: '50299999999', t: 'Este número no está autorizado para emitir facturas.' });

    await enviar(mensaje('m3', '50255551234', 'Factura a Juan, Q500, consultoría'));
    await enviar(mensaje('m3', '50255551234', 'Factura a Juan, Q500, consultoría')); // reintento de Meta: se ignora
    await esperarColas();
    assert.equal(enviados.length, 1);
    assert.match(enviados[0].t, /Resumen/);

    await enviar(mensaje('m4', '50255551234', 'SI'));
    await esperarColas();
    assert.match(enviados[1].t, /Factura emitida/);
    assert.match(enviados[2].nombre, /^Factura_.*\.pdf$/);
  } finally {
    srv.close();
  }
});

test('INFILE: certificación exitosa y con errores', async () => {
  const llamadas = [];
  const ok = crearCertificadorInfile(
    { usuarioFirma: 'uf', llaveFirma: 'lf', usuarioApi: 'ua', llaveApi: 'la', urlCertificacion: 'https://x/cert', urlConsultaNit: 'https://x/nit' },
    {},
    {
      fetchFn: async (url, op) => {
        llamadas.push({ url, op });
        if (url.endsWith('/nit')) return respJson({ nit: '12521337', nombre: 'INFILE,, SOCIEDAD ANONIMA', mensaje: '' });
        return respJson({
          resultado: true,
          uuid: 'ABCD1234-0000-0000-0000-000000000000',
          serie: 'ABCD1234',
          numero: 12345,
          fecha: '2026-11-18T10:30:00-06:00',
          xml_certificado: Buffer.from('<xml/>').toString('base64'),
        });
      },
    },
  );
  const r = await ok.certificar({ xml: '<dte/>', identificador: 'id-1' });
  assert.equal(r.ok, true);
  assert.equal(r.numero, '12345');
  assert.equal(r.xmlCertificado, '<xml/>');
  assert.equal(llamadas[0].op.headers.Identificador, 'id-1');
  assert.equal(llamadas[0].op.headers.LlaveApi, 'la');
  assert.deepEqual(await ok.consultarNit('12521337'), { nit: '12521337', nombre: 'INFILE SOCIEDAD ANONIMA' });

  const mal = crearCertificadorInfile({ urlCertificacion: 'https://x' }, {}, {
    fetchFn: async () => respJson({ resultado: false, descripcion_errores: [{ mensaje_error: 'NIT receptor inválido' }] }),
  });
  const r2 = await mal.certificar({ xml: '<dte/>', identificador: 'id-2' });
  assert.deepEqual(r2, { ok: false, errores: ['NIT receptor inválido'] });
});

test('Extractor: llama a Claude con imagen, esquema y fallbacks', async () => {
  let params;
  const cliente = {
    beta: {
      messages: {
        parse: async (p) => {
          params = p;
          return { stop_reason: 'end_turn', parsed_output: { intencion: 'facturar', items: [] } };
        },
      },
    },
  };
  const ex = crearExtractor({ modelo: 'claude-opus-5-5', esfuerzo: 'low' }, { cliente });
  const out = await ex.extraer({
    texto: 'factura',
    imagen: { buffer: Buffer.from('abc'), mime: 'image/jpeg' },
    clientes: [{ nit: '12521337', nombre: 'INFILE' }],
  });
  assert.equal(out.intencion, 'facturar');
  assert.equal(params.model, 'claude-opus-5-5');
  assert.equal(params.fallbacks, 'default');
  assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(params.output_config.effort, 'low');
  assert.equal(params.output_config.format.type, 'json_schema');
  const contenido = params.messages[0].content;
  assert.match(contenido[0].text, /12521337 \| INFILE/);
  assert.equal(contenido[1].type, 'image');
  assert.equal(contenido[1].source.data, Buffer.from('abc').toString('base64'));

  const rechazo = crearExtractor({ modelo: 'm', esfuerzo: 'low' }, {
    cliente: { beta: { messages: { parse: async () => ({ stop_reason: 'refusal', parsed_output: null }) } } },
  });
  await assert.rejects(rechazo.extraer({ texto: 'x' }));
});

test('Transcriptor y cliente de WhatsApp arman bien las peticiones', async () => {
  let pet;
  const tr = crearTranscriptor({ apiKey: 'k', url: 'https://t/audio', modelo: 'whisper-1' }, {
    fetchFn: async (url, op) => {
      pet = { url, op };
      return respJson({ text: ' hola ' });
    },
  });
  assert.equal(await tr.transcribir({ buffer: Buffer.from('a'), mime: 'audio/ogg; codecs=opus' }), 'hola');
  assert.equal(pet.op.headers.Authorization, 'Bearer k');
  assert.equal(pet.op.body.get('model'), 'whisper-1');

  const peticiones = [];
  const wa = crearWhatsapp({ token: 'tok', phoneNumberId: '111', apiVersion: 'v23.0' }, {
    fetchFn: async (url, op = {}) => {
      peticiones.push({ url, op });
      if (url.endsWith('/MEDIA1')) return respJson({ url: 'https://cdn/x', mime_type: 'image/jpeg' });
      if (url === 'https://cdn/x') return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
      return respJson({ id: 'ID' });
    },
  });
  await wa.enviarTexto('502', 'hola');
  assert.equal(peticiones[0].url, 'https://graph.facebook.com/v23.0/111/messages');
  assert.deepEqual(JSON.parse(peticiones[0].op.body).text.body, 'hola');
  const media = await wa.descargarMedia('MEDIA1');
  assert.equal(media.mime, 'image/jpeg');
  assert.deepEqual([...media.buffer], [1, 2]);
});
