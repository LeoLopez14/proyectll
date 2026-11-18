'use strict';
const { create } = require('xmlbuilder2');

/**
 * Fecha y hora en Guatemala (UTC-6, sin horario de verano) con formato ISO
 * que exige la SAT: 2026-11-18T10:30:00-06:00
 */
function fechaGuatemala(fecha = new Date()) {
  const gt = new Date(fecha.getTime() - 6 * 60 * 60 * 1000);
  return gt.toISOString().slice(0, 19) + '-06:00';
}

const dec = (n, d = 2) => Number(n).toFixed(d);

/**
 * Construye el XML del DTE (Documento Tributario Electrónico) tipo FACT
 * según el esquema GT_Documento de la SAT (versión 0.1, namespace fel/0.2.0).
 *
 * @param {object} p
 * @param {object} p.emisor   configuración del emisor (ver config.js)
 * @param {{id:string,nombre:string,correo?:string,tipoEspecial?:'CUI'|'EXT'}} p.receptor
 * @param {ReturnType<import('./montos').calcularTotales>} p.totales
 * @param {Date} [p.fecha]
 */
function construirDte({ emisor, receptor, totales, fecha = new Date() }) {
  const doc = create({ version: '1.0', encoding: 'UTF-8' });
  const raiz = doc.ele('dte:GTDocumento', {
    'xmlns:dte': 'http://www.sat.gob.gt/dte/fel/0.2.0',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    Version: '0.1',
  });
  const datos = raiz
    .ele('dte:SAT', { ClaseDocumento: 'dte' })
    .ele('dte:DTE', { ID: 'DatosCertificados' })
    .ele('dte:DatosEmision', { ID: 'DatosEmision' });

  datos.ele('dte:DatosGenerales', {
    CodigoMoneda: 'GTQ',
    FechaHoraEmision: fechaGuatemala(fecha),
    Tipo: 'FACT',
  });

  const em = datos.ele('dte:Emisor', {
    AfiliacionIVA: emisor.afiliacionIva,
    CodigoEstablecimiento: emisor.codigoEstablecimiento,
    CorreoEmisor: emisor.correo || '',
    NITEmisor: emisor.nit,
    NombreComercial: emisor.nombreComercial,
    NombreEmisor: emisor.nombre,
  });
  const dirE = em.ele('dte:DireccionEmisor');
  dirE.ele('dte:Direccion').txt(emisor.direccion);
  dirE.ele('dte:CodigoPostal').txt(emisor.codigoPostal);
  dirE.ele('dte:Municipio').txt(emisor.municipio);
  dirE.ele('dte:Departamento').txt(emisor.departamento);
  dirE.ele('dte:Pais').txt('GT');

  const attrsReceptor = {
    CorreoReceptor: receptor.correo || '',
    IDReceptor: receptor.id,
    NombreReceptor: receptor.nombre,
  };
  if (receptor.tipoEspecial) attrsReceptor.TipoEspecial = receptor.tipoEspecial;
  datos.ele('dte:Receptor', attrsReceptor);

  const frases = datos.ele('dte:Frases');
  for (const f of emisor.frases) {
    frases.ele('dte:Frase', { CodigoEscenario: f.escenario, TipoFrase: f.tipo });
  }

  const items = datos.ele('dte:Items');
  for (const l of totales.lineas) {
    const it = items.ele('dte:Item', { BienOServicio: l.tipo, NumeroLinea: String(l.numeroLinea) });
    it.ele('dte:Cantidad').txt(String(l.cantidad));
    it.ele('dte:UnidadMedida').txt(l.unidadMedida);
    it.ele('dte:Descripcion').txt(l.descripcion);
    it.ele('dte:PrecioUnitario').txt(dec(l.precioUnitario, 6).replace(/0{1,4}$/, ''));
    it.ele('dte:Precio').txt(dec(l.precio));
    it.ele('dte:Descuento').txt(dec(l.descuento));
    if (emisor.afiliacionIva === 'GEN') {
      const imp = it.ele('dte:Impuestos').ele('dte:Impuesto');
      imp.ele('dte:NombreCorto').txt('IVA');
      imp.ele('dte:CodigoUnidadGravable').txt('1');
      imp.ele('dte:MontoGravable').txt(dec(l.montoGravable));
      imp.ele('dte:MontoImpuesto').txt(dec(l.montoImpuesto));
    }
    it.ele('dte:Total').txt(dec(l.total));
  }

  const tot = datos.ele('dte:Totales');
  if (emisor.afiliacionIva === 'GEN') {
    tot.ele('dte:TotalImpuestos').ele('dte:TotalImpuesto', {
      NombreCorto: 'IVA',
      TotalMontoImpuesto: dec(totales.totalIva),
    });
  }
  tot.ele('dte:GranTotal').txt(dec(totales.granTotal));

  return doc.end({ prettyPrint: true });
}

module.exports = { construirDte, fechaGuatemala };
