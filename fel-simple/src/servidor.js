'use strict';
const express = require('express');
const { firmaValida, extraerMensajes } = require('./whatsapp');

/**
 * Servidor del webhook de WhatsApp.
 * Meta llama a GET /webhook para verificarlo y a POST /webhook con cada mensaje.
 */
function crearServidor({ cfg, db, whatsapp, conversacion, log = console }) {
  const app = express();
  app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => (req.cuerpoCrudo = buf) }));

  app.get('/', (_req, res) => res.send('FEL Simple funcionando ✅'));

  app.get('/webhook', (req, res) => {
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === cfg.whatsapp.verifyToken) {
      return res.status(200).send(req.query['hub.challenge']);
    }
    return res.sendStatus(403);
  });

  // Una cola por teléfono: los mensajes de una misma persona se procesan en orden.
  const colas = new Map();
  function encolar(telefono, tarea) {
    const anterior = colas.get(telefono) || Promise.resolve();
    const siguiente = anterior.then(tarea).catch((e) => log.error('Error procesando mensaje', e));
    colas.set(telefono, siguiente);
    siguiente.finally(() => colas.get(telefono) === siguiente && colas.delete(telefono));
    return siguiente;
  }

  async function atender(msg) {
    const telefono = msg.from;
    if (db.yaProcesado(msg.id)) return;

    if (!cfg.numerosAutorizados.includes(telefono)) {
      log.warn(`Mensaje de número no autorizado: ${telefono}`);
      await whatsapp.enviarTexto(telefono, 'Este número no está autorizado para emitir facturas.');
      return;
    }
    whatsapp.marcarLeido(msg.id);

    const entrada = { telefono, tipo: 'otro' };
    if (msg.type === 'text') {
      entrada.tipo = 'texto';
      entrada.texto = msg.text?.body || '';
    } else if (msg.type === 'image') {
      entrada.tipo = 'imagen';
      entrada.texto = msg.image?.caption || '';
      entrada.imagen = await whatsapp.descargarMedia(msg.image.id);
    } else if (msg.type === 'audio') {
      entrada.tipo = 'audio';
      entrada.audio = await whatsapp.descargarMedia(msg.audio.id);
    } else if (msg.type === 'document' && /^image\//.test(msg.document?.mime_type || '')) {
      entrada.tipo = 'imagen';
      entrada.texto = msg.document?.caption || '';
      entrada.imagen = await whatsapp.descargarMedia(msg.document.id);
    } else if (msg.type === 'interactive' || msg.type === 'button') {
      entrada.tipo = 'texto';
      entrada.texto = msg.button?.text || msg.interactive?.button_reply?.title || '';
    }

    const respuestas = await conversacion.procesar(entrada);
    for (const r of respuestas) {
      if (r.tipo === 'texto') await whatsapp.enviarTexto(telefono, r.texto);
      else if (r.tipo === 'documento') await whatsapp.enviarDocumento(telefono, r.ruta, r.nombre, r.caption);
    }
  }

  app.post('/webhook', (req, res) => {
    if (!firmaValida(req.cuerpoCrudo, req.get('x-hub-signature-256'), cfg.whatsapp.appSecret)) {
      return res.sendStatus(401);
    }
    // Responder rápido: Meta reintenta si tardamos más de unos segundos.
    res.sendStatus(200);
    for (const msg of extraerMensajes(req.body)) {
      encolar(msg.from, () => atender(msg));
    }
  });

  return { app, encolar, colas };
}

module.exports = { crearServidor };
