'use strict';
const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { formatoQ } = require('./montos');

const TEXTO_FRASES = {
  '1:1': 'Sujeto a pagos trimestrales ISR',
  '1:2': 'Sujeto a retención definitiva ISR',
  '1:3': 'Sujeto a pago anual ISR',
  '3:1': 'No genera derecho a crédito fiscal',
};

function urlVerificacionSat({ uuid, nitEmisor, receptorId, total }) {
  const q = new URLSearchParams({
    tipo: 'autorizacion',
    numero: uuid,
    emisor: nitEmisor,
    receptor: receptorId,
    monto: Number(total).toFixed(2),
  });
  return `https://felpub.c.sat.gob.gt/verificador-web/publico/vistas/verificacionDte.jsf?${q}`;
}

function fechaLegible(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return d.toLocaleString('es-GT', { timeZone: 'America/Guatemala', dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Genera la representación gráfica (PDF) de una factura certificada.
 * @returns {Promise<string>} ruta del PDF generado
 */
async function generarPdf({ carpeta, emisor, receptor, totales, cert, certificador, fechaEmision }) {
  fs.mkdirSync(carpeta, { recursive: true });
  const nombreArchivo = `Factura_${cert.serie}-${cert.numero}.pdf`;
  const ruta = path.join(carpeta, nombreArchivo);

  const qr = await QRCode.toBuffer(
    urlVerificacionSat({ uuid: cert.uuid, nitEmisor: emisor.nit, receptorId: receptor.id, total: totales.granTotal }),
    { margin: 1, width: 220 },
  );

  const doc = new PDFDocument({ size: 'LETTER', margin: 48 });
  const salida = fs.createWriteStream(ruta);
  doc.pipe(salida);

  const gris = '#555555';
  const ancho = doc.page.width - 96;

  if (certificador.esSimulado) {
    doc.save().rotate(-35, { origin: [306, 396] }).fontSize(54).fillColor('#e11d48').opacity(0.15)
      .text('SIMULACIÓN', 60, 330, { width: 500, align: 'center' })
      .fontSize(22).text('SIN VALIDEZ FISCAL', 60, 400, { width: 500, align: 'center' })
      .restore().opacity(1);
  }

  // Encabezado: emisor
  doc.fillColor('#111').fontSize(16).font('Helvetica-Bold').text(emisor.nombreComercial, 48, 48, { width: 330 });
  doc.font('Helvetica').fontSize(9).fillColor(gris)
    .text(emisor.nombre, { width: 330 })
    .text(`NIT: ${emisor.nit}`)
    .text(`${emisor.direccion}, ${emisor.municipio}, ${emisor.departamento}`, { width: 330 });
  if (emisor.correo) doc.text(emisor.correo);

  // Recuadro: datos del DTE
  const xR = 390;
  doc.roundedRect(xR, 44, 174, 92, 6).strokeColor('#d1d5db').stroke();
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(11).text('FACTURA', xR + 10, 52, { width: 154, align: 'center' });
  doc.font('Helvetica').fontSize(7.5).fillColor(gris)
    .text('DOCUMENTO TRIBUTARIO ELECTRÓNICO', { width: 154, align: 'center' })
    .moveDown(0.4)
    .fillColor('#111').fontSize(8.5)
    .text(`Serie: ${cert.serie}`, { width: 154, align: 'center' })
    .text(`Número: ${cert.numero}`, { width: 154, align: 'center' })
    .fontSize(7).fillColor(gris)
    .text('Número de autorización:', { width: 154, align: 'center' })
    .fillColor('#111').text(cert.uuid, { width: 154, align: 'center' });

  // Receptor y fechas
  let y = 160;
  doc.moveTo(48, y - 8).lineTo(48 + ancho, y - 8).strokeColor('#e5e7eb').stroke();
  doc.fontSize(9).fillColor(gris).text('Cliente', 48, y).fillColor('#111').font('Helvetica-Bold')
    .text(receptor.nombre, 48, y + 12, { width: 300 }).font('Helvetica')
    .fillColor(gris).text(`NIT: ${receptor.id === 'CF' ? 'CF (Consumidor Final)' : receptor.id}`, 48, doc.y + 2);
  doc.fillColor(gris).text('Fecha de emisión', 390, y).fillColor('#111').text(fechaLegible(fechaEmision), 390, y + 12)
    .fillColor(gris).text('Fecha de certificación', 390, y + 28).fillColor('#111')
    .text(fechaLegible(cert.fechaCertificacion), 390, y + 40);

  // Tabla de ítems
  y = 230;
  const cols = [
    { t: 'Cant.', x: 48, w: 40, a: 'right' },
    { t: 'Descripción', x: 98, w: 250, a: 'left' },
    { t: 'P. unitario', x: 352, w: 70, a: 'right' },
    { t: 'Desc.', x: 426, w: 50, a: 'right' },
    { t: 'Total', x: 480, w: 84, a: 'right' },
  ];
  doc.rect(48, y - 4, ancho, 18).fill('#f3f4f6');
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(8.5);
  for (const c of cols) doc.text(c.t, c.x, y, { width: c.w, align: c.a });
  doc.font('Helvetica').fontSize(9);
  y += 22;
  for (const l of totales.lineas) {
    const alto = doc.heightOfString(l.descripcion, { width: 250 });
    const vals = [String(l.cantidad), l.descripcion, formatoQ(l.precioUnitario), formatoQ(l.descuento), formatoQ(l.total)];
    cols.forEach((c, i) => doc.text(vals[i], c.x, y, { width: c.w, align: c.a }));
    y += Math.max(alto, 12) + 6;
    doc.moveTo(48, y - 3).lineTo(48 + ancho, y - 3).strokeColor('#f3f4f6').stroke();
  }

  // Totales
  y += 6;
  if (emisor.afiliacionIva === 'GEN') {
    doc.fillColor(gris).text('IVA incluido (12%)', 352, y, { width: 124, align: 'right' })
      .fillColor('#111').text(formatoQ(totales.totalIva), 480, y, { width: 84, align: 'right' });
    y += 16;
  }
  doc.font('Helvetica-Bold').fontSize(12).text('TOTAL', 352, y, { width: 124, align: 'right' })
    .text(formatoQ(totales.granTotal), 480, y, { width: 84, align: 'right' }).font('Helvetica');

  // Frases, certificador y QR
  y += 40;
  doc.image(qr, 48, y, { width: 96 });
  const frases = emisor.frases.map((f) => TEXTO_FRASES[`${f.tipo}:${f.escenario}`]).filter(Boolean);
  doc.fontSize(8.5).fillColor('#111');
  let yT = y + 4;
  for (const fr of frases) {
    doc.text(fr, 156, yT, { width: 408 });
    yT = doc.y + 2;
  }
  doc.fillColor(gris).text(`Certificador: ${certificador.nombre}  ·  NIT: ${certificador.nit}`, 156, yT + 6, { width: 408 })
    .text('Escanea el código QR para verificar este documento en el portal de la SAT.', 156, doc.y + 2, { width: 408 });

  doc.end();
  await new Promise((res, rej) => {
    salida.on('finish', res);
    salida.on('error', rej);
  });
  return ruta;
}

module.exports = { generarPdf, urlVerificacionSat };
