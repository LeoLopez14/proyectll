'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { montar } = require('./utilidades');

const texto = (tel, t) => ({ telefono: tel, tipo: 'texto', texto: t });

test('Flujo completo: pedido → resumen → SÍ → factura y PDF', async () => {
  const { conv, db, tel, extractor } = montar({
    respuestas: [
      { receptor_nombre: 'Juan Pérez', receptor_nit: 'CF', items: [{ descripcion: 'Consultoría', cantidad: 1, precio_unitario: 500, tipo: 'S' }] },
    ],
  });

  const r1 = await conv.procesar(texto(tel, 'Factura a Juan Pérez, Q500, por consultoría'));
  assert.equal(r1.length, 1);
  assert.match(r1[0].texto, /Resumen de la factura/);
  assert.match(r1[0].texto, /Juan Pérez/);
  assert.match(r1[0].texto, /Q500\.00/);
  assert.match(r1[0].texto, /IVA incluido: Q53\.57/);
  assert.match(r1[0].texto, /Responde \*SÍ\*/);
  assert.equal(extractor.llamadas[0].texto, 'Factura a Juan Pérez, Q500, por consultoría');

  const r2 = await conv.procesar(texto(tel, 'Sí'));
  assert.equal(r2.length, 2);
  assert.match(r2[0].texto, /Factura emitida/);
  assert.match(r2[0].texto, /Modo de prueba/);
  assert.equal(r2[1].tipo, 'documento');
  assert.ok(fs.existsSync(r2[1].ruta));
  assert.equal(fs.readFileSync(r2[1].ruta).subarray(0, 4).toString(), '%PDF');

  assert.equal(db.obtenerBorrador(tel), null);
  const facturas = db.ultimasFacturas();
  assert.equal(facturas.length, 1);
  assert.equal(facturas[0].total, 500);
  // El producto queda en el catálogo para la próxima vez.
  assert.deepEqual(db.listarProductos().map((p) => p.descripcion), ['Consultoría']);

  const r3 = await conv.procesar(texto(tel, 'facturas'));
  assert.match(r3[0].texto, /Juan Pérez · Q500\.00 \(prueba\)/);
});

test('Falta el NIT: pregunta y luego corrige el borrador', async () => {
  const { conv, db, tel, extractor } = montar({
    respuestas: [
      { receptor_nombre: 'Ana López', receptor_nit: '', items: [{ descripcion: 'Asesoría', cantidad: 1, precio_unitario: 300, tipo: 'S' }] },
      { receptor_nombre: 'Ana López', receptor_nit: '12521337', items: [{ descripcion: 'Asesoría', cantidad: 1, precio_unitario: 300, tipo: 'S' }] },
    ],
  });
  const r1 = await conv.procesar(texto(tel, 'factura a Ana López 300 asesoría'));
  assert.match(r1[0].texto, /NIT del cliente/);
  const id1 = db.obtenerBorrador(tel).identificador;

  // Si confirma antes de completar, no certifica.
  const rSi = await conv.procesar(texto(tel, 'si'));
  assert.match(rSi[0].texto, /Antes de certificar necesito/);

  const r2 = await conv.procesar(texto(tel, 'su nit es 1252133-7'));
  assert.match(r2[0].texto, /\*NIT:\* 12521337/);
  assert.match(r2[0].texto, /Responde \*SÍ\*/);
  // La IA recibe el borrador anterior para corregirlo.
  assert.equal(extractor.llamadas[1].borrador.receptor.nombre, 'Ana López');
  // Mismo identificador: evita certificar dos veces la misma factura.
  assert.equal(db.obtenerBorrador(tel).identificador, id1);
});

test('NIT inválido se rechaza', async () => {
  const { conv, tel } = montar({
    respuestas: [{ receptor_nombre: 'X', receptor_nit: '12345678', items: [{ descripcion: 'A', cantidad: 1, precio_unitario: 10, tipo: 'B' }] }],
  });
  const r = await conv.procesar(texto(tel, 'factura'));
  assert.match(r[0].texto, /no es válido/);
});

test('Consumidor final por encima del límite pide NIT', async () => {
  const { conv, tel } = montar({
    respuestas: [{ receptor_nombre: '', receptor_nit: 'CF', items: [{ descripcion: 'Laptop', cantidad: 1, precio_unitario: 3000, tipo: 'B' }] }],
  });
  const r = await conv.procesar(texto(tel, 'factura CF laptop 3000'));
  assert.match(r[0].texto, /no puede ir a Consumidor Final/);
});

test('El nombre oficial se toma de la SAT al consultar el NIT', async () => {
  const { crearCertificadorSimulado } = require('../src/certificadores/simulado');
  const cert = crearCertificadorSimulado();
  let consultas = 0;
  cert.consultarNit = async (nit) => {
    consultas++;
    return { nit, nombre: 'PEREZ GARCIA, JUAN CARLOS' };
  };
  const item = [{ descripcion: 'A', cantidad: 1, precio_unitario: 10, tipo: 'S' }];
  const { conv, tel } = montar({
    certificador: cert,
    respuestas: [
      { receptor_nombre: 'Juan', receptor_nit: '12521337', items: item },
      { receptor_nombre: 'PEREZ GARCIA, JUAN CARLOS', receptor_nit: '12521337', items: [{ ...item[0], cantidad: 2 }] },
    ],
  });
  const r = await conv.procesar(texto(tel, 'factura a juan nit 12521337'));
  assert.match(r[0].texto, /PEREZ GARCIA, JUAN CARLOS/);
  await conv.procesar(texto(tel, 'que sean 2'));
  assert.equal(consultas, 1, 'no se vuelve a consultar el mismo NIT');
});

test('Cancelar borra el borrador', async () => {
  const { conv, db, tel } = montar({
    respuestas: [{ receptor_nombre: 'X', receptor_nit: 'CF', items: [{ descripcion: 'A', cantidad: 1, precio_unitario: 10, tipo: 'B' }] }],
  });
  await conv.procesar(texto(tel, 'factura'));
  const r = await conv.procesar(texto(tel, 'Cancelar'));
  assert.match(r[0].texto, /cancelé/);
  assert.equal(db.obtenerBorrador(tel), null);
});

test('Rechazo del certificador conserva el borrador', async () => {
  const { crearCertificadorSimulado } = require('../src/certificadores/simulado');
  const cert = crearCertificadorSimulado();
  cert.certificar = async () => ({ ok: false, errores: ['NIT del receptor no existe'] });
  const { conv, db, tel } = montar({
    certificador: cert,
    respuestas: [{ receptor_nombre: 'X', receptor_nit: 'CF', items: [{ descripcion: 'A', cantidad: 1, precio_unitario: 10, tipo: 'B' }] }],
  });
  await conv.procesar(texto(tel, 'factura'));
  const r = await conv.procesar(texto(tel, 'si'));
  assert.match(r[0].texto, /rechazó/);
  assert.match(r[0].texto, /NIT del receptor no existe/);
  const b = db.obtenerBorrador(tel);
  assert.ok(b);
  assert.equal(b.certificando, false);
  assert.equal(db.ultimasFacturas().length, 0);
});

test('Notas de voz: sin transcriptor pide escribir; con transcriptor usa el texto', async () => {
  const sin = montar();
  const r = await sin.conv.procesar({ telefono: sin.tel, tipo: 'audio', audio: { buffer: Buffer.from('x'), mime: 'audio/ogg' } });
  assert.match(r[0].texto, /no están activadas/);

  const con = montar({
    transcriptor: { activo: true, transcribir: async () => 'factura a consumidor final cien quetzales de pan' },
    respuestas: [{ receptor_nit: 'CF', items: [{ descripcion: 'Pan', cantidad: 1, precio_unitario: 100, tipo: 'B' }] }],
  });
  const r2 = await con.conv.procesar({ telefono: con.tel, tipo: 'audio', audio: { buffer: Buffer.from('x'), mime: 'audio/ogg' } });
  assert.match(r2[0].texto, /Entendí/);
  assert.match(r2[1].texto, /Consumidor Final/);
  assert.equal(con.extractor.llamadas[0].texto, 'factura a consumidor final cien quetzales de pan');
});

test('Imagen se envía a la IA', async () => {
  const { conv, tel, extractor } = montar({
    respuestas: [{ receptor_nombre: 'Juan Pérez', receptor_nit: 'CF', items: [{ descripcion: 'Consultoría', cantidad: 1, precio_unitario: 500, tipo: 'S' }] }],
  });
  const img = { buffer: Buffer.from([0xff, 0xd8, 0xff]), mime: 'image/jpeg' };
  await conv.procesar({ telefono: tel, tipo: 'imagen', texto: '', imagen: img });
  assert.equal(extractor.llamadas[0].imagen, img);
});

test('Mensajes que no son facturas y errores de la IA', async () => {
  const { conv, tel } = montar({
    respuestas: [{ intencion: 'otro', respuesta: '¡Hola! Puedo emitir facturas.' }, new Error('timeout')],
  });
  const r1 = await conv.procesar(texto(tel, 'hola'));
  assert.equal(r1[0].texto, '¡Hola! Puedo emitir facturas.');
  const r2 = await conv.procesar(texto(tel, 'algo'));
  assert.match(r2[0].texto, /problema para entender/);
  const r3 = await conv.procesar(texto(tel, 'ayuda'));
  assert.match(r3[0].texto, /FEL Simple/);
  const r4 = await conv.procesar(texto(tel, 'si'));
  assert.match(r4[0].texto, /ninguna factura pendiente/);
});
