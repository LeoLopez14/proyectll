'use strict';

/**
 * Conector con el certificador INFILE (FEL Guatemala).
 *
 * Usa el "proceso unificado" de INFILE, que firma y certifica el DTE en una sola
 * llamada. Las URLs y los nombres de los encabezados se configuran en .env;
 * verifícalos con la documentación que INFILE entrega al contratar el servicio.
 */
function crearCertificadorInfile(cfgInfile, emisor, { fetchFn = fetch } = {}) {
  return {
    nombre: 'INFILE, S.A.',
    nit: '12521337',
    esSimulado: false,

    async certificar({ xml, identificador }) {
      const resp = await fetchFn(cfgInfile.urlCertificacion, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/xml',
          UsuarioFirma: cfgInfile.usuarioFirma,
          LlaveFirma: cfgInfile.llaveFirma,
          UsuarioApi: cfgInfile.usuarioApi,
          LlaveApi: cfgInfile.llaveApi,
          // Identificador único por factura: evita certificar dos veces la misma
          // si se reintenta la llamada.
          Identificador: identificador,
        },
        body: xml,
      });
      let data;
      try {
        data = await resp.json();
      } catch {
        return { ok: false, errores: [`El certificador respondió HTTP ${resp.status} sin JSON.`] };
      }
      if (!resp.ok || data.resultado !== true) {
        const errores = [];
        if (Array.isArray(data.descripcion_errores)) {
          for (const e of data.descripcion_errores) {
            errores.push(e.mensaje_error || e.descripcion || JSON.stringify(e));
          }
        }
        if (errores.length === 0) errores.push(data.descripcion || `HTTP ${resp.status}`);
        return { ok: false, errores };
      }
      return {
        ok: true,
        uuid: data.uuid,
        serie: data.serie,
        numero: String(data.numero),
        fechaCertificacion: data.fecha,
        xmlCertificado: data.xml_certificado
          ? Buffer.from(data.xml_certificado, 'base64').toString('utf8')
          : null,
        errores: [],
      };
    },

    /** Devuelve el nombre registrado en la SAT para un NIT, o null si no existe. */
    async consultarNit(nit) {
      try {
        const resp = await fetchFn(cfgInfile.urlConsultaNit, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            emisor_codigo: cfgInfile.usuarioApi,
            emisor_clave: cfgInfile.llaveApi,
            nit_consulta: nit,
          }),
        });
        const data = await resp.json();
        const nombre = (data.nombre || '').trim();
        return nombre ? { nit, nombre: nombre.replace(/,+/g, ' ').replace(/\s+/g, ' ').trim() } : null;
      } catch {
        return null;
      }
    },
  };
}

module.exports = { crearCertificadorInfile };
