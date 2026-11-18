'use strict';

const TASA_IVA = 0.12;

const redondear = (n, dec = 2) => {
  const f = 10 ** dec;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/**
 * Calcula líneas y totales de una factura.
 * Los precios unitarios YA incluyen IVA (así se factura en Guatemala).
 * @param {{descripcion:string,cantidad:number,precioUnitario:number,tipo:'B'|'S'}[]} items
 * @param {'GEN'|'PEQ'} afiliacionIva
 */
function calcularTotales(items, afiliacionIva = 'GEN') {
  const lineas = items.map((it, i) => {
    const cantidad = Number(it.cantidad);
    const precioUnitario = redondear(Number(it.precioUnitario), 6);
    const precio = redondear(cantidad * precioUnitario, 2);
    const descuento = redondear(Number(it.descuento || 0), 2);
    const total = redondear(precio - descuento, 2);
    let montoGravable = 0;
    let montoImpuesto = 0;
    if (afiliacionIva === 'GEN') {
      montoGravable = redondear(total / (1 + TASA_IVA), 2);
      montoImpuesto = redondear(total - montoGravable, 2);
    }
    return {
      numeroLinea: i + 1,
      tipo: it.tipo === 'B' ? 'B' : 'S',
      descripcion: String(it.descripcion).trim(),
      cantidad,
      unidadMedida: it.unidadMedida || 'UNI',
      precioUnitario,
      precio,
      descuento,
      montoGravable,
      montoImpuesto,
      total,
    };
  });
  const granTotal = redondear(lineas.reduce((s, l) => s + l.total, 0), 2);
  const totalIva = redondear(lineas.reduce((s, l) => s + l.montoImpuesto, 0), 2);
  return { lineas, granTotal, totalIva };
}

const formatoQ = (n) =>
  'Q' + Number(n).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

module.exports = { calcularTotales, redondear, formatoQ, TASA_IVA };
