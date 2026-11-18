'use strict';
const { cargarConfig, validarConfig } = require('./config');
const { abrirDb } = require('./db');
const { crearExtractor } = require('./ia/extractor');
const { crearTranscriptor } = require('./ia/transcriptor');
const { crearCertificador } = require('./certificadores');
const { crearWhatsapp } = require('./whatsapp');
const { crearConversacion } = require('./conversacion');
const { crearServidor } = require('./servidor');

const cfg = cargarConfig();
const faltan = validarConfig(cfg);
if (faltan.length) {
  console.error('❌ Falta configurar en el archivo .env:\n  - ' + faltan.join('\n  - '));
  process.exit(1);
}

const db = abrirDb(cfg.carpetaDatos);
const certificador = crearCertificador(cfg);
const conversacion = crearConversacion({
  cfg,
  db,
  extractor: crearExtractor(cfg.claude),
  transcriptor: crearTranscriptor(cfg.transcripcion),
  certificador,
});
const whatsapp = crearWhatsapp(cfg.whatsapp);
const { app } = crearServidor({ cfg, db, whatsapp, conversacion });

app.listen(cfg.puerto, () => {
  console.log(`✅ FEL Simple escuchando en el puerto ${cfg.puerto}`);
  console.log(`   Certificador: ${certificador.nombre}`);
  if (certificador.esSimulado) console.log('   ⚠️  MODO DE PRUEBA: las facturas NO se envían a la SAT.');
});
