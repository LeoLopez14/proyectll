'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** Cliente mínimo de la WhatsApp Business Cloud API (Meta). */
function crearWhatsapp(cfg, { fetchFn = fetch } = {}) {
  const base = `https://graph.facebook.com/${cfg.apiVersion}`;
  const auth = { Authorization: `Bearer ${cfg.token}` };

  async function llamar(url, opciones) {
    const resp = await fetchFn(url, opciones);
    if (!resp.ok) throw new Error(`WhatsApp API ${resp.status}: ${await resp.text()}`);
    return resp;
  }

  return {
    async enviarTexto(para, texto) {
      await llamar(`${base}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: para,
          type: 'text',
          text: { body: texto.slice(0, 4096), preview_url: false },
        }),
      });
    },

    async enviarDocumento(para, ruta, nombre, caption) {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', 'application/pdf');
      form.append('file', new Blob([fs.readFileSync(ruta)], { type: 'application/pdf' }), nombre || path.basename(ruta));
      const subida = await llamar(`${base}/${cfg.phoneNumberId}/media`, { method: 'POST', headers: auth, body: form });
      const { id } = await subida.json();
      await llamar(`${base}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: para,
          type: 'document',
          document: { id, filename: nombre, caption },
        }),
      });
    },

    async marcarLeido(idMensaje) {
      await llamar(`${base}/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: idMensaje }),
      }).catch(() => {});
    },

    /** Descarga una imagen o audio enviado por el usuario. */
    async descargarMedia(idMedia) {
      const info = await (await llamar(`${base}/${idMedia}`, { headers: auth })).json();
      const archivo = await llamar(info.url, { headers: auth });
      return { buffer: Buffer.from(await archivo.arrayBuffer()), mime: info.mime_type };
    },
  };
}

/** Verifica la firma X-Hub-Signature-256 que Meta agrega a cada webhook. */
function firmaValida(cuerpoCrudo, firma, appSecret) {
  if (!firma || !firma.startsWith('sha256=')) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', appSecret).update(cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperado);
  const b = Buffer.from(firma);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Extrae los mensajes entrantes del cuerpo de un webhook de WhatsApp. */
function extraerMensajes(cuerpo) {
  const salida = [];
  for (const entry of cuerpo?.entry || []) {
    for (const change of entry.changes || []) {
      for (const msg of change.value?.messages || []) salida.push(msg);
    }
  }
  return salida;
}

module.exports = { crearWhatsapp, firmaValida, extraerMensajes };
