'use strict';
require('dotenv').config({ quiet: true });
const path = require('node:path');

const env = (k, def = '') => (process.env[k] ?? def).toString().trim();

function leerFrases(texto) {
  return texto
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((par) => {
      const [tipo, escenario] = par.split(':').map((x) => x.trim());
      return { tipo, escenario };
    });
}

function cargarConfig() {
  const carpetaDatos = path.resolve(env('CARPETA_DATOS', './datos'));
  return {
    puerto: Number(env('PUERTO', '3000')),
    numerosAutorizados: env('NUMEROS_AUTORIZADOS')
      .split(',')
      .map((n) => n.replace(/\D/g, ''))
      .filter(Boolean),
    emisor: {
      nit: env('EMISOR_NIT').toUpperCase().replace(/[-\s]/g, ''),
      nombre: env('EMISOR_NOMBRE'),
      nombreComercial: env('EMISOR_NOMBRE_COMERCIAL') || env('EMISOR_NOMBRE'),
      codigoEstablecimiento: env('EMISOR_CODIGO_ESTABLECIMIENTO', '1'),
      direccion: env('EMISOR_DIRECCION', 'Ciudad'),
      codigoPostal: env('EMISOR_CODIGO_POSTAL', '01001'),
      municipio: env('EMISOR_MUNICIPIO', 'Guatemala'),
      departamento: env('EMISOR_DEPARTAMENTO', 'Guatemala'),
      correo: env('EMISOR_CORREO'),
      afiliacionIva: env('EMISOR_AFILIACION_IVA', 'GEN').toUpperCase(),
      frases: leerFrases(env('EMISOR_FRASES', '1:1')),
    },
    claude: {
      modelo: env('CLAUDE_MODELO', 'claude-opus-5-5'),
      esfuerzo: env('CLAUDE_ESFUERZO', 'low'),
    },
    transcripcion: {
      apiKey: env('TRANSCRIPCION_API_KEY'),
      url: env('TRANSCRIPCION_URL', 'https://api.openai.com/v1/audio/transcriptions'),
      modelo: env('TRANSCRIPCION_MODELO', 'whisper-1'),
    },
    whatsapp: {
      token: env('WHATSAPP_TOKEN'),
      phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
      appSecret: env('WHATSAPP_APP_SECRET'),
      verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
      apiVersion: env('WHATSAPP_API_VERSION', 'v23.0'),
    },
    certificador: env('CERTIFICADOR', 'simulado').toLowerCase(),
    infile: {
      usuarioFirma: env('INFILE_USUARIO_FIRMA'),
      llaveFirma: env('INFILE_LLAVE_FIRMA'),
      usuarioApi: env('INFILE_USUARIO_API'),
      llaveApi: env('INFILE_LLAVE_API'),
      urlCertificacion: env(
        'INFILE_URL_CERTIFICACION',
        'https://certificador.feel.com.gt/fel/procesounificado/transaccion/v2/xml',
      ),
      urlConsultaNit: env('INFILE_URL_CONSULTA_NIT', 'https://consultareceptores.feel.com.gt/rest/action'),
    },
    limiteConsumidorFinal: Number(env('LIMITE_CONSUMIDOR_FINAL', '2500')),
    carpetaDatos,
    carpetaFacturas: path.join(carpetaDatos, 'facturas'),
  };
}

/** Lista de problemas de configuración que impiden arrancar. */
function validarConfig(cfg, { requiereWhatsapp = true } = {}) {
  const faltan = [];
  if (!cfg.emisor.nit) faltan.push('EMISOR_NIT');
  if (!cfg.emisor.nombre) faltan.push('EMISOR_NOMBRE');
  if (!['GEN', 'PEQ'].includes(cfg.emisor.afiliacionIva)) faltan.push('EMISOR_AFILIACION_IVA (GEN o PEQ)');
  if (requiereWhatsapp) {
    if (!cfg.whatsapp.token) faltan.push('WHATSAPP_TOKEN');
    if (!cfg.whatsapp.phoneNumberId) faltan.push('WHATSAPP_PHONE_NUMBER_ID');
    if (!cfg.whatsapp.verifyToken) faltan.push('WHATSAPP_VERIFY_TOKEN');
    if (!cfg.whatsapp.appSecret) faltan.push('WHATSAPP_APP_SECRET');
    if (cfg.numerosAutorizados.length === 0) faltan.push('NUMEROS_AUTORIZADOS');
  }
  if (cfg.certificador === 'infile') {
    for (const k of ['usuarioFirma', 'llaveFirma', 'usuarioApi', 'llaveApi']) {
      if (!cfg.infile[k]) faltan.push(`INFILE_${k.replace(/([A-Z])/g, '_$1').toUpperCase()}`);
    }
  } else if (cfg.certificador !== 'simulado') {
    faltan.push('CERTIFICADOR (simulado o infile)');
  }
  return faltan;
}

module.exports = { cargarConfig, validarConfig };
