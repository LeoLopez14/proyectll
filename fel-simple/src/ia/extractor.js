'use strict';
const Anthropic = require('@anthropic-ai/sdk');
const { jsonSchemaOutputFormat } = require('@anthropic-ai/sdk/helpers/json-schema');

const ESQUEMA = {
  type: 'object',
  properties: {
    intencion: {
      type: 'string',
      enum: ['facturar', 'otro'],
      description: '"facturar" si el mensaje pide crear o corregir una factura; "otro" en cualquier otro caso.',
    },
    receptor_nombre: { type: 'string', description: 'Nombre del cliente. Vacío si no se sabe.' },
    receptor_nit: {
      type: 'string',
      description:
        'NIT o CUI del cliente solo con dígitos y K. "CF" si es consumidor final. Vacío si no se indicó.',
    },
    receptor_correo: { type: 'string', description: 'Correo del cliente o vacío.' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          descripcion: { type: 'string' },
          cantidad: { type: 'number' },
          precio_unitario: { type: 'number', description: 'Precio por unidad en quetzales, IVA incluido.' },
          tipo: { type: 'string', enum: ['B', 'S'], description: 'B = bien/producto, S = servicio.' },
        },
        required: ['descripcion', 'cantidad', 'precio_unitario', 'tipo'],
        additionalProperties: false,
      },
    },
    dudas: {
      type: 'array',
      items: { type: 'string' },
      description: 'Datos que faltan o son ambiguos y hay que preguntarle al usuario. Vacío si todo está claro.',
    },
    respuesta: {
      type: 'string',
      description: 'Si intencion es "otro", una respuesta breve y amable en español para el usuario. Si no, vacío.',
    },
  },
  required: ['intencion', 'receptor_nombre', 'receptor_nit', 'receptor_correo', 'items', 'dudas', 'respuesta'],
  additionalProperties: false,
};

const SISTEMA = `Eres el asistente de facturación electrónica (FEL) de una empresa en Guatemala que opera por WhatsApp.
Tu único trabajo es leer lo que el usuario envía (texto, foto de un pedido, o la transcripción de una nota de voz) y extraer los datos de la factura que quiere emitir.

Reglas:
- Moneda: quetzales (Q). "Q500", "500 quetzales", "quinientos" = 500.
- Los montos que dice el usuario YA incluyen IVA, salvo que diga explícitamente "más IVA" o "sin IVA"; en ese caso multiplica por 1.12.
- Si dice un total por varias unidades ("3 sacos por Q300"), el precio_unitario es el total dividido entre la cantidad.
- Si no menciona cantidad, la cantidad es 1.
- Si no menciona precio pero el producto está en el catálogo, usa el precio del catálogo. Si no está, agrega una duda pidiendo el precio y deja precio_unitario en 0.
- Descripción: corta y clara, con mayúscula inicial ("Consultoría", "Saco de cemento 42.5 kg").
- tipo: "S" para servicios (consultoría, mano de obra, asesoría, transporte, renta...), "B" para bienes/productos físicos.
- NIT: si el usuario lo da, cópialo sin guiones. Si dice "consumidor final", "CF" o "C/F", usa "CF". Si no lo menciona, busca al cliente en la lista de clientes conocidos (por nombre parecido) y usa su NIT; si no aparece, déjalo vacío (el sistema preguntará).
- Si el cliente está en la lista de clientes conocidos, usa el nombre tal como aparece ahí.
- Si hay un BORRADOR ACTUAL, el mensaje probablemente es una corrección o un dato faltante: devuelve el borrador completo ya corregido (no solo el cambio).
- En fotos de pedidos, notas o cotizaciones, lee cliente, productos, cantidades y precios. Si algo es ilegible, agrégalo a dudas.
- No inventes datos. Las dudas deben ser preguntas cortas en español.
- Si el mensaje no tiene que ver con facturar (saludo, pregunta general), intencion = "otro" y escribe una respuesta breve explicando que puedes emitir facturas, por ejemplo: "Factura a Juan Pérez, Q500, por consultoría".`;

const MEDIA_IMAGEN = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

function crearExtractor(cfgClaude, { cliente } = {}) {
  const client = cliente || new Anthropic();

  /**
   * @param {object} p
   * @param {string} [p.texto]
   * @param {{buffer:Buffer,mime:string}} [p.imagen]
   * @param {object|null} [p.borrador]
   * @param {{nit:string,nombre:string}[]} [p.clientes]
   * @param {{descripcion:string,precioUnitario:number}[]} [p.productos]
   */
  async function extraer({ texto, imagen, borrador = null, clientes = [], productos = [] }) {
    const contexto = [
      `CLIENTES CONOCIDOS (nit | nombre):\n${clientes.map((c) => `${c.nit} | ${c.nombre}`).join('\n') || '(ninguno)'}`,
      `CATÁLOGO (descripción | precio unitario con IVA):\n${
        productos.map((p) => `${p.descripcion} | Q${p.precioUnitario}`).join('\n') || '(vacío)'
      }`,
      `BORRADOR ACTUAL:\n${borrador ? JSON.stringify(borrador) : '(ninguno)'}`,
    ].join('\n\n');

    const contenido = [{ type: 'text', text: contexto }];
    if (imagen) {
      const mime = MEDIA_IMAGEN.has(imagen.mime) ? imagen.mime : 'image/jpeg';
      contenido.push({
        type: 'image',
        source: { type: 'base64', media_type: mime, data: imagen.buffer.toString('base64') },
      });
    }
    contenido.push({
      type: 'text',
      text: `MENSAJE DEL USUARIO:\n${texto?.trim() || (imagen ? '(envió solo la imagen)' : '(vacío)')}`,
    });

    const respuesta = await client.beta.messages.parse({
      model: cfgClaude.modelo,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: SISTEMA, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: cfgClaude.esfuerzo, format: jsonSchemaOutputFormat(ESQUEMA) },
      messages: [{ role: 'user', content: contenido }],
    });

    if (respuesta.stop_reason === 'refusal') {
      throw new Error('La IA no pudo procesar este mensaje.');
    }
    if (!respuesta.parsed_output) {
      throw new Error(`Respuesta de la IA sin datos (stop_reason: ${respuesta.stop_reason}).`);
    }
    return respuesta.parsed_output;
  }

  return { extraer };
}

module.exports = { crearExtractor, ESQUEMA, SISTEMA };
