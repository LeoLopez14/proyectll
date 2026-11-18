'use strict';
const { calcularTotales, formatoQ, redondear } = require('./montos');
const { normalizarNit, nitValido, esCui } = require('./nit');
const { construirDte, fechaGuatemala } = require('./dte');
const { generarPdf } = require('./pdf');

const AYUDA = `👋 Soy *FEL Simple*. Emito facturas electrónicas certificadas por la SAT.

Mándame un mensaje como:
• _Factura a Juan Pérez, NIT 1234567-8, Q500 por consultoría_
• _Factura a consumidor final, 3 sacos de cemento a Q85 c/u_
• Una *foto* de un pedido o cotización
• Una *nota de voz* con los datos

Te mostraré un resumen y la certifico cuando respondas *SÍ*.

Otros comandos: *facturas* (últimas emitidas), *cancelar*, *ayuda*.`;

const sinAcentos = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const limpiar = (s) => sinAcentos(String(s || '').toLowerCase()).replace(/[¡!¿?.,]/g, '').trim();

const AFIRMACIONES = new Set(['si', 'sí', 'confirmar', 'confirmo', 'ok', 'dale', 'si confirmo', 'correcto', 'listo', 'va', 'emitir', 'certificar']);
const NEGACIONES = new Set(['no', 'cancelar', 'cancela', 'cancelalo', 'cancelala', 'anular borrador', 'borrar']);
const AYUDAS = new Set(['ayuda', 'menu', 'help', 'inicio', '?']);
const LISTADOS = new Set(['facturas', 'ultimas facturas', 'mis facturas', 'historial']);

/**
 * Motor de la conversación. No sabe nada de WhatsApp: recibe un mensaje
 * normalizado y devuelve la lista de respuestas a enviar.
 */
function crearConversacion({ cfg, db, extractor, transcriptor, certificador, log = console }) {
  function resumen(b) {
    const totales = calcularTotales(b.items.map(itemInterno), cfg.emisor.afiliacionIva);
    const lineas = totales.lineas
      .map((l) => `• ${l.cantidad} × ${l.descripcion} — ${formatoQ(l.precioUnitario)}${l.cantidad !== 1 ? ` = ${formatoQ(l.total)}` : ''}`)
      .join('\n');
    const nit = b.receptor.nit === 'CF' ? 'CF (Consumidor Final)' : b.receptor.nit || '❓ falta';
    let txt = `🧾 *Resumen de la factura*\n\n*Cliente:* ${b.receptor.nombre || '❓ falta'}\n*NIT:* ${nit}\n\n${lineas || '❓ sin productos'}\n\n`;
    if (cfg.emisor.afiliacionIva === 'GEN') txt += `IVA incluido: ${formatoQ(totales.totalIva)}\n`;
    txt += `*Total: ${formatoQ(totales.granTotal)}*`;
    return { txt, totales };
  }

  const itemInterno = (it) => ({
    descripcion: it.descripcion,
    cantidad: it.cantidad,
    precioUnitario: it.precio_unitario,
    tipo: it.tipo,
  });

  /** Revisa el borrador y devuelve las preguntas pendientes (vacío si está listo). */
  async function completarYValidar(b, dudasIa) {
    const dudas = [...dudasIa];
    const r = b.receptor;
    r.nit = normalizarNit(r.nit);

    if (r.nit && r.nit !== 'CF') {
      if (esCui(r.nit)) {
        r.tipoEspecial = 'CUI';
      } else if (!nitValido(r.nit)) {
        dudas.push(`El NIT *${r.nit}* no es válido (el dígito verificador no cuadra). ¿Me lo confirmas?`);
        r.nit = '';
      } else {
        delete r.tipoEspecial;
        if (!r.nitConsultado) {
          const sat = await certificador.consultarNit(r.nit);
          r.nitConsultado = true;
          if (sat?.nombre) r.nombre = sat.nombre;
        }
      }
    }
    if (r.nit === 'CF' && !r.nombre) r.nombre = 'Consumidor Final';
    if (!r.nit) dudas.push('¿Cuál es el NIT del cliente? (si no tiene, responde *CF*)');
    if (r.nit && r.nit !== 'CF' && !r.nombre) dudas.push('¿Cuál es el nombre del cliente?');

    if (!b.items.length) dudas.push('¿Qué producto o servicio vas a facturar y por cuánto?');
    for (const it of b.items) {
      if (!(it.cantidad > 0)) dudas.push(`¿Qué cantidad de *${it.descripcion}*?`);
      if (!(it.precio_unitario > 0)) dudas.push(`¿Cuál es el precio de *${it.descripcion}*?`);
      it.cantidad = redondear(Number(it.cantidad), 4);
    }

    if (r.nit === 'CF' && b.items.length) {
      const { granTotal } = calcularTotales(b.items.map(itemInterno), cfg.emisor.afiliacionIva);
      if (granTotal >= cfg.limiteConsumidorFinal) {
        dudas.push(
          `Por disposición de la SAT, una factura de ${formatoQ(granTotal)} no puede ir a Consumidor Final (límite ${formatoQ(cfg.limiteConsumidorFinal)}). ¿Cuál es el NIT o DPI del cliente?`,
        );
        r.nit = '';
      }
    }
    return [...new Set(dudas)];
  }

  async function certificarBorrador(telefono, b) {
    const totales = calcularTotales(b.items.map(itemInterno), cfg.emisor.afiliacionIva);
    const receptor = {
      id: b.receptor.nit,
      nombre: b.receptor.nombre,
      correo: b.receptor.correo || '',
      ...(b.receptor.tipoEspecial ? { tipoEspecial: b.receptor.tipoEspecial } : {}),
    };
    const fecha = new Date();
    const xml = construirDte({ emisor: cfg.emisor, receptor, totales, fecha });

    db.guardarBorrador(telefono, { ...b, certificando: true, certificandoDesde: Date.now() });
    let cert;
    try {
      cert = await certificador.certificar({ xml, identificador: b.identificador });
    } catch (e) {
      log.error('Error al certificar', e);
      cert = { ok: false, errores: ['No pude comunicarme con el certificador. Intenta de nuevo en unos minutos.'] };
    }

    const base = {
      telefono,
      fechaEmision: fechaGuatemala(fecha),
      receptorId: receptor.id,
      receptorNombre: receptor.nombre,
      total: totales.granTotal,
      iva: totales.totalIva,
      simulada: certificador.esSimulado,
      lineas: totales.lineas,
    };

    if (!cert.ok) {
      db.guardarFactura({ ...base, estado: 'RECHAZADA', errores: cert.errores });
      db.guardarBorrador(telefono, { ...b, certificando: false });
      return [
        {
          tipo: 'texto',
          texto: `❌ La SAT/certificador rechazó la factura:\n\n${cert.errores.map((e) => `• ${e}`).join('\n')}\n\nCorrige el dato (escríbeme el cambio) y responde *SÍ* de nuevo, o *cancelar*.`,
        },
      ];
    }

    const id = db.guardarFactura({
      ...base,
      estado: 'CERTIFICADA',
      uuid: cert.uuid,
      serie: cert.serie,
      numero: cert.numero,
      fechaCertificacion: cert.fechaCertificacion,
      xmlCertificado: cert.xmlCertificado,
    });
    db.borrarBorrador(telefono);
    db.guardarCliente({ nit: receptor.id, nombre: receptor.nombre, correo: receptor.correo });
    for (const l of totales.lineas) {
      db.guardarProducto({ descripcion: l.descripcion, precioUnitario: l.precioUnitario, tipo: l.tipo });
    }

    const respuestas = [
      {
        tipo: 'texto',
        texto:
          `✅ *Factura emitida*\nSerie ${cert.serie} · No. ${cert.numero}\nAutorización: ${cert.uuid}\n` +
          `${receptor.nombre} · ${formatoQ(totales.granTotal)}` +
          (certificador.esSimulado ? '\n\n⚠️ _Modo de prueba: esta factura NO fue enviada a la SAT y no tiene validez fiscal._' : ''),
      },
    ];
    try {
      const ruta = await generarPdf({
        carpeta: cfg.carpetaFacturas,
        emisor: cfg.emisor,
        receptor,
        totales,
        cert,
        certificador,
        fechaEmision: base.fechaEmision,
      });
      db.actualizarPdfFactura(id, ruta);
      respuestas.push({
        tipo: 'documento',
        ruta,
        nombre: `Factura_${cert.serie}-${cert.numero}.pdf`,
        caption: `${formatoQ(totales.granTotal)} · ${receptor.nombre}`,
      });
    } catch (e) {
      log.error('Error al generar PDF', e);
      respuestas.push({ tipo: 'texto', texto: 'La factura quedó certificada, pero no pude generar el PDF. Avísale al administrador.' });
    }
    return respuestas;
  }

  /**
   * @param {object} m
   * @param {string} m.telefono
   * @param {'texto'|'imagen'|'audio'|'otro'} m.tipo
   * @param {string} [m.texto]          texto o pie de foto
   * @param {{buffer:Buffer,mime:string}} [m.imagen]
   * @param {{buffer:Buffer,mime:string}} [m.audio]
   */
  async function procesar(m) {
    const { telefono } = m;
    let texto = m.texto || '';
    const respuestas = [];

    if (m.tipo === 'otro') {
      return [{ tipo: 'texto', texto: 'Por ahora entiendo texto, fotos y notas de voz. Escribe *ayuda* para ver ejemplos.' }];
    }

    if (m.tipo === 'audio') {
      if (!transcriptor.activo) {
        return [{ tipo: 'texto', texto: 'Las notas de voz todavía no están activadas. Por favor escríbeme los datos de la factura.' }];
      }
      try {
        texto = await transcriptor.transcribir(m.audio);
      } catch (e) {
        log.error('Error al transcribir', e);
        return [{ tipo: 'texto', texto: 'No pude escuchar bien la nota de voz. ¿Me la escribes?' }];
      }
      if (!texto) return [{ tipo: 'texto', texto: 'La nota de voz llegó vacía. ¿Me la repites o la escribes?' }];
      respuestas.push({ tipo: 'texto', texto: `🎙️ Entendí: _"${texto}"_` });
    }

    const borrador = db.obtenerBorrador(telefono);
    const t = limpiar(texto);

    if (m.tipo !== 'imagen') {
      if (AYUDAS.has(t)) return [{ tipo: 'texto', texto: AYUDA }];

      if (LISTADOS.has(t)) {
        const lista = db.ultimasFacturas(5);
        if (!lista.length) return [{ tipo: 'texto', texto: 'Todavía no has emitido facturas.' }];
        return [
          {
            tipo: 'texto',
            texto:
              '🧾 *Últimas facturas*\n\n' +
              lista.map((f) => `• ${f.serie}-${f.numero} · ${f.receptorNombre} · ${formatoQ(f.total)}${f.simulada ? ' (prueba)' : ''}`).join('\n'),
          },
        ];
      }

      if (borrador && NEGACIONES.has(t)) {
        db.borrarBorrador(telefono);
        return [{ tipo: 'texto', texto: '🗑️ Listo, cancelé esa factura. No se envió nada a la SAT.' }];
      }
      if (!borrador && NEGACIONES.has(t)) {
        return [{ tipo: 'texto', texto: 'No tienes ninguna factura pendiente.' }];
      }

      if (AFIRMACIONES.has(t)) {
        if (!borrador) return [{ tipo: 'texto', texto: 'No tienes ninguna factura pendiente de confirmar. Escribe *ayuda* para ver ejemplos.' }];
        // Si el servidor se reinició a medio certificar, después de 2 minutos se permite reintentar
        // (el mismo identificador evita que el certificador emita la factura dos veces).
        if (borrador.certificando && Date.now() - (borrador.certificandoDesde || 0) < 120000) return [{ tipo: 'texto', texto: '⏳ Ya estoy certificando esa factura, dame un momento.' }];
        if (borrador.dudas?.length) {
          return [{ tipo: 'texto', texto: `Antes de certificar necesito:\n\n${borrador.dudas.map((d) => `• ${d}`).join('\n')}` }];
        }
        respuestas.push(...(await certificarBorrador(telefono, borrador)));
        return respuestas;
      }
    }

    // Cualquier otra cosa: la IA interpreta el mensaje (nuevo pedido o corrección).
    let datos;
    try {
      datos = await extractor.extraer({
        texto,
        imagen: m.imagen,
        borrador: borrador ? { receptor: borrador.receptor, items: borrador.items } : null,
        clientes: db.listarClientes(),
        productos: db.listarProductos(),
      });
    } catch (e) {
      log.error('Error de la IA', e);
      respuestas.push({ tipo: 'texto', texto: 'Tuve un problema para entender el mensaje. ¿Me lo puedes repetir con otras palabras?' });
      return respuestas;
    }

    if (datos.intencion !== 'facturar') {
      let txt = datos.respuesta || AYUDA;
      if (borrador) txt += '\n\n_Tienes una factura pendiente: responde *SÍ* para certificarla o *cancelar*._';
      respuestas.push({ tipo: 'texto', texto: txt });
      return respuestas;
    }

    const nuevo = {
      identificador: borrador?.identificador || `${telefono}-${Date.now()}`,
      receptor: {
        nombre: datos.receptor_nombre.trim(),
        nit: datos.receptor_nit,
        correo: datos.receptor_correo.trim(),
        // Si el NIT no cambió, no volvemos a consultarlo en la SAT.
        nitConsultado:
          borrador && normalizarNit(datos.receptor_nit) === borrador.receptor.nit ? borrador.receptor.nitConsultado : false,
      },
      items: datos.items.filter((it) => it.descripcion?.trim()),
    };
    const dudas = await completarYValidar(nuevo, datos.dudas || []);
    nuevo.dudas = dudas;
    db.guardarBorrador(telefono, nuevo);

    const { txt } = resumen(nuevo);
    if (dudas.length) {
      respuestas.push({ tipo: 'texto', texto: `${txt}\n\n📝 *Me falta:*\n${dudas.map((d) => `• ${d}`).join('\n')}` });
    } else {
      respuestas.push({
        tipo: 'texto',
        texto: `${txt}\n\n¿La certifico? Responde *SÍ* para emitirla, *NO* para cancelar, o escríbeme lo que quieras corregir.`,
      });
    }
    return respuestas;
  }

  return { procesar, AYUDA };
}

module.exports = { crearConversacion };
