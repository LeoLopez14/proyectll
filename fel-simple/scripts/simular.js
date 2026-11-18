'use strict';
/**
 * Prueba el bot desde la terminal, sin WhatsApp.
 *   npm run simular
 * Escribe mensajes como si fueras el usuario. Para mandar una foto:  /foto ruta/a/imagen.jpg [texto]
 * Para salir: /salir
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { cargarConfig, validarConfig } = require('../src/config');
const { abrirDb } = require('../src/db');
const { crearExtractor } = require('../src/ia/extractor');
const { crearTranscriptor } = require('../src/ia/transcriptor');
const { crearCertificador } = require('../src/certificadores');
const { crearConversacion } = require('../src/conversacion');

const cfg = cargarConfig();
const faltan = validarConfig(cfg, { requiereWhatsapp: false });
if (faltan.length) {
  console.error('❌ Falta configurar en .env:\n  - ' + faltan.join('\n  - '));
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) console.warn('⚠️  Sin ANTHROPIC_API_KEY: solo funcionarán los comandos (ayuda, facturas, cancelar).');
const db = abrirDb(cfg.carpetaDatos);
const conversacion = crearConversacion({
  cfg,
  db,
  extractor: crearExtractor(cfg.claude),
  transcriptor: crearTranscriptor(cfg.transcripcion),
  certificador: crearCertificador(cfg),
});

const TELEFONO = 'simulador';
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '\nTú> ' });
console.log('FEL Simple — simulador. Escribe "ayuda", "/foto ruta.jpg" o "/salir".');
rl.prompt();
rl.on('line', async (linea) => {
  linea = linea.trim();
  if (linea === '/salir') return rl.close();
  rl.pause();
  let entrada = { telefono: TELEFONO, tipo: 'texto', texto: linea };
  const foto = linea.match(/^\/foto\s+(\S+)\s*(.*)$/);
  if (foto) {
    const ext = path.extname(foto[1]).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    entrada = { telefono: TELEFONO, tipo: 'imagen', texto: foto[2], imagen: { buffer: fs.readFileSync(foto[1]), mime } };
  }
  try {
    for (const r of await conversacion.procesar(entrada)) {
      if (r.tipo === 'texto') console.log(`\nBot> ${r.texto}`);
      else console.log(`\nBot> 📎 ${r.nombre} (${r.caption})\n     Guardado en: ${r.ruta}`);
    }
  } catch (e) {
    console.error(e);
  }
  rl.resume();
  rl.prompt();
});
