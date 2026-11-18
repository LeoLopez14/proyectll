'use strict';
const crypto = require('node:crypto');

/**
 * Certificador de PRUEBA. No se comunica con la SAT.
 * Devuelve un número de autorización inventado para poder probar todo el flujo.
 * Las facturas generadas en este modo NO tienen validez fiscal.
 */
function crearCertificadorSimulado() {
  let correlativo = 0;
  return {
    nombre: 'SIMULADO (sin validez fiscal)',
    nit: '0000000-0',
    esSimulado: true,

    async certificar({ xml }) {
      correlativo += 1;
      const uuid = crypto.randomUUID().toUpperCase();
      const hex = uuid.replace(/-/g, '');
      return {
        ok: true,
        uuid,
        // En FEL la serie son los primeros 8 caracteres del UUID y el número
        // es el siguiente bloque convertido a decimal.
        serie: hex.slice(0, 8),
        numero: String(parseInt(hex.slice(8, 16), 16)),
        fechaCertificacion: new Date().toISOString(),
        xmlCertificado: xml,
        errores: [],
      };
    },

    async consultarNit() {
      return null; // sin consulta en modo simulado
    },
  };
}

module.exports = { crearCertificadorSimulado };
