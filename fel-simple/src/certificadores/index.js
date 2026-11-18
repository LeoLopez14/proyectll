'use strict';
const { crearCertificadorSimulado } = require('./simulado');
const { crearCertificadorInfile } = require('./infile');

function crearCertificador(cfg) {
  if (cfg.certificador === 'infile') return crearCertificadorInfile(cfg.infile, cfg.emisor);
  return crearCertificadorSimulado();
}

module.exports = { crearCertificador };
