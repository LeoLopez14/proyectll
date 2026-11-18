'use strict';

/**
 * Convierte notas de voz en texto con cualquier API compatible con
 * OpenAI /v1/audio/transcriptions (OpenAI Whisper, Groq, etc.).
 * Claude no recibe audio directamente, por eso se transcribe primero.
 */
function crearTranscriptor(cfg, { fetchFn = fetch } = {}) {
  const activo = Boolean(cfg.apiKey);
  return {
    activo,
    async transcribir({ buffer, mime }) {
      if (!activo) throw new Error('Transcripción no configurada');
      const ext = /ogg|opus/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : 'ogg';
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mime || 'audio/ogg' }), `nota.${ext}`);
      form.append('model', cfg.modelo);
      form.append('language', 'es');
      const resp = await fetchFn(cfg.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        body: form,
      });
      if (!resp.ok) throw new Error(`Transcripción falló: HTTP ${resp.status} ${await resp.text()}`);
      const data = await resp.json();
      return (data.text || '').trim();
    },
  };
}

module.exports = { crearTranscriptor };
