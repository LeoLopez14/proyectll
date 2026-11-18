'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nitValido, normalizarNit, esCui } = require('../src/nit');
const { calcularTotales } = require('../src/montos');
const { construirDte, fechaGuatemala } = require('../src/dte');
const { create } = require('xmlbuilder2');
const { cfgPrueba } = require('./utilidades');

test('NIT: valida dígito verificador (módulo 11)', () => {
  assert.equal(nitValido('12521337'), true); // NIT real de INFILE
  assert.equal(nitValido('1252133-7'), true);
  assert.equal(nitValido('12521338'), false);
  assert.equal(nitValido('CF'), true);
  assert.equal(nitValido('C/F'), true);
  assert.equal(nitValido('abc'), false);
  // Verificador K: 10 → K
  assert.equal(nitValido('8K'), false);
  assert.equal(normalizarNit(' 1252133-7 '), '12521337');
  assert.equal(normalizarNit('c/f'), 'CF');
  assert.equal(esCui('2456 78901 0101'), true);
  assert.equal(esCui('12521337'), false);
});

test('NIT con verificador K', () => {
  // Buscamos un cuerpo cuyo verificador sea K y comprobamos ambos sentidos.
  let cuerpo = 1;
  for (; cuerpo < 1000; cuerpo++) {
    if (nitValido(`${cuerpo}K`)) break;
  }
  assert.ok(cuerpo < 1000, 'debe existir algún NIT con K');
  for (let d = 0; d <= 9; d++) assert.equal(nitValido(`${cuerpo}${d}`), false);
});

test('Montos: IVA incluido 12%', () => {
  const t = calcularTotales([{ descripcion: 'Consultoría', cantidad: 1, precioUnitario: 500, tipo: 'S' }], 'GEN');
  assert.equal(t.granTotal, 500);
  assert.equal(t.lineas[0].montoGravable, 446.43);
  assert.equal(t.lineas[0].montoImpuesto, 53.57);
  assert.equal(t.totalIva, 53.57);

  const t2 = calcularTotales(
    [
      { descripcion: 'Cemento', cantidad: 3, precioUnitario: 85, tipo: 'B' },
      { descripcion: 'Flete', cantidad: 1, precioUnitario: 100, tipo: 'S' },
    ],
    'GEN',
  );
  assert.equal(t2.granTotal, 355);
  for (const l of t2.lineas) assert.equal(Math.round((l.montoGravable + l.montoImpuesto) * 100), Math.round(l.total * 100));

  const peq = calcularTotales([{ descripcion: 'X', cantidad: 2, precioUnitario: 10, tipo: 'B' }], 'PEQ');
  assert.equal(peq.totalIva, 0);
  assert.equal(peq.granTotal, 20);
});

test('Fecha en hora de Guatemala', () => {
  assert.equal(fechaGuatemala(new Date('2026-11-18T16:30:00Z')), '2026-11-18T10:30:00-06:00');
});

test('DTE: XML con la estructura de la SAT', () => {
  const cfg = cfgPrueba();
  const totales = calcularTotales([{ descripcion: 'Consultoría & asesoría <legal>', cantidad: 1, precioUnitario: 500, tipo: 'S' }], 'GEN');
  const xml = construirDte({
    emisor: cfg.emisor,
    receptor: { id: 'CF', nombre: 'Consumidor Final' },
    totales,
    fecha: new Date('2026-11-18T16:30:00Z'),
  });
  const obj = create(xml).end({ format: 'object' });
  const de = obj['dte:GTDocumento']['dte:SAT']['dte:DTE']['dte:DatosEmision'];
  assert.equal(obj['dte:GTDocumento']['@xmlns:dte'], 'http://www.sat.gob.gt/dte/fel/0.2.0');
  assert.equal(de['dte:DatosGenerales']['@Tipo'], 'FACT');
  assert.equal(de['dte:DatosGenerales']['@FechaHoraEmision'], '2026-11-18T10:30:00-06:00');
  assert.equal(de['dte:Emisor']['@NITEmisor'], '12521337');
  assert.equal(de['dte:Receptor']['@IDReceptor'], 'CF');
  assert.equal(de['dte:Frases']['dte:Frase']['@TipoFrase'], '1');
  const item = de['dte:Items']['dte:Item'];
  assert.equal(item['@BienOServicio'], 'S');
  assert.match(xml, /<dte:Descripcion>Consultoría &amp; asesoría &lt;legal&gt;<\/dte:Descripcion>/);
  assert.equal(item['dte:PrecioUnitario'], '500.00');
  assert.equal(item['dte:Impuestos']['dte:Impuesto']['dte:MontoImpuesto'], '53.57');
  assert.equal(de['dte:Totales']['dte:GranTotal'], '500.00');
  assert.equal(de['dte:Totales']['dte:TotalImpuestos']['dte:TotalImpuesto']['@TotalMontoImpuesto'], '53.57');
  assert.match(xml, /&amp; asesoría &lt;legal&gt;/);
});

test('DTE pequeño contribuyente: sin impuestos', () => {
  const cfg = cfgPrueba();
  cfg.emisor.afiliacionIva = 'PEQ';
  cfg.emisor.frases = [{ tipo: '3', escenario: '1' }];
  const totales = calcularTotales([{ descripcion: 'X', cantidad: 1, precioUnitario: 50, tipo: 'B' }], 'PEQ');
  const xml = construirDte({ emisor: cfg.emisor, receptor: { id: 'CF', nombre: 'Consumidor Final' }, totales });
  assert.doesNotMatch(xml, /Impuesto/);
  assert.match(xml, /AfiliacionIVA="PEQ"/);
});
