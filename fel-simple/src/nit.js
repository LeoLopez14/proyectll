'use strict';

/** Normaliza un NIT: mayúsculas, sin guiones ni espacios. "CF" para consumidor final. */
function normalizarNit(nit) {
  const n = String(nit ?? '').toUpperCase().replace(/[-\s.]/g, '');
  if (n === 'C/F' || n === 'CF' || n === 'CONSUMIDORFINAL') return 'CF';
  return n.replace('/', '');
}

/**
 * Valida el dígito verificador de un NIT guatemalteco (módulo 11).
 * El último carácter es el verificador (0-9 o K).
 */
function nitValido(nit) {
  const n = normalizarNit(nit);
  if (n === 'CF') return true;
  if (!/^\d{1,12}[\dK]$/.test(n)) return false;
  const cuerpo = n.slice(0, -1);
  const verificador = n.slice(-1);
  let suma = 0;
  for (let i = 0; i < cuerpo.length; i++) {
    suma += Number(cuerpo[cuerpo.length - 1 - i]) * (i + 2);
  }
  const resultado = (11 - (suma % 11)) % 11;
  const esperado = resultado === 10 ? 'K' : String(resultado);
  return verificador === esperado;
}

/** CUI (DPI) guatemalteco: 13 dígitos. Validación de formato. */
function esCui(valor) {
  return /^\d{13}$/.test(String(valor ?? '').replace(/[-\s]/g, ''));
}

module.exports = { normalizarNit, nitValido, esCui };
