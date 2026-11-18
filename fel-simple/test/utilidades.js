'use strict';
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { abrirDb } = require('../src/db');
const { crearCertificadorSimulado } = require('../src/certificadores/simulado');
const { crearConversacion } = require('../src/conversacion');

function cfgPrueba(extra = {}) {
  const carpetaDatos = fs.mkdtempSync(path.join(os.tmpdir(), 'fel-'));
  return {
    numerosAutorizados: ['50255551234'],
    emisor: {
      nit: '12521337',
      nombre: 'EMPRESA DE PRUEBA, SOCIEDAD ANONIMA',
      nombreComercial: 'Empresa de Prueba',
      codigoEstablecimiento: '1',
      direccion: '5a avenida 5-55 zona 14',
      codigoPostal: '01014',
      municipio: 'Guatemala',
      departamento: 'Guatemala',
      correo: 'facturas@ejemplo.com',
      afiliacionIva: 'GEN',
      frases: [{ tipo: '1', escenario: '1' }],
    },
    whatsapp: { verifyToken: 'secreto-verificacion', appSecret: 'app-secret' },
    limiteConsumidorFinal: 2500,
    carpetaDatos,
    carpetaFacturas: path.join(carpetaDatos, 'facturas'),
    ...extra,
  };
}

/** Extractor falso: devuelve las respuestas en orden y guarda lo que recibió. */
function extractorFalso(respuestas) {
  const llamadas = [];
  return {
    llamadas,
    async extraer(args) {
      llamadas.push(args);
      const r = respuestas.shift();
      if (r instanceof Error) throw r;
      return {
        intencion: 'facturar',
        receptor_nombre: '',
        receptor_nit: '',
        receptor_correo: '',
        items: [],
        dudas: [],
        respuesta: '',
        ...r,
      };
    },
  };
}

const logSilencioso = { error() {}, warn() {}, log() {} };

function montar({ respuestas = [], transcriptor, certificador, cfg } = {}) {
  cfg = cfg || cfgPrueba();
  const db = abrirDb(':memory:');
  const extractor = extractorFalso(respuestas);
  certificador = certificador || crearCertificadorSimulado();
  transcriptor = transcriptor || { activo: false };
  const conv = crearConversacion({ cfg, db, extractor, transcriptor, certificador, log: logSilencioso });
  return { cfg, db, extractor, certificador, conv, tel: '50255551234' };
}

module.exports = { cfgPrueba, extractorFalso, montar, logSilencioso };
