# FEL Simple — facturas electrónicas por WhatsApp (Guatemala)

Bot de WhatsApp que emite **Facturas Electrónicas en Línea (FEL)** certificadas por la **SAT**.
Le mandas un mensaje, una foto de un pedido o una nota de voz, y te devuelve la factura en PDF.

```
Tú:  Factura a Juan Pérez, NIT 1234567-8, Q500 por consultoría
Bot: 🧾 Resumen de la factura
     Cliente: JUAN PEREZ (nombre oficial consultado en la SAT)
     NIT: 12345678
     • 1 × Consultoría — Q500.00
     IVA incluido: Q53.57
     Total: Q500.00
     ¿La certifico? Responde SÍ para emitirla, NO para cancelar…
Tú:  Sí
Bot: ✅ Factura emitida · Serie A1B2C3D4 · No. 123456789
     📎 Factura_A1B2C3D4-123456789.pdf
```

## Cómo funciona

```
WhatsApp ──► servidor (webhook) ──► ¿nota de voz? → transcripción a texto
                                   ──► Claude entiende el mensaje / la foto → borrador
                                   ──► validaciones (NIT, límite CF, precios)
                                   ──► usuario confirma "SÍ"
                                   ──► XML DTE ──► certificador FEL ──► SAT
                                   ──► PDF con QR de verificación ──► WhatsApp
```

- **Siempre pide confirmación** antes de certificar: una factura certificada no se puede editar, solo anular.
- Solo los números en `NUMEROS_AUTORIZADOS` pueden facturar.
- Valida el dígito verificador del NIT, acepta CUI (DPI) y *Consumidor Final*.
- Respeta el límite de la SAT para Consumidor Final (configurable, Q2,500 por defecto).
- Con INFILE, consulta el NIT en la SAT y usa el nombre oficial del cliente.
- Recuerda clientes y productos: la próxima vez basta con *"factura a Juan 2 consultorías"*.
- Se pueden corregir datos antes de confirmar: *"no, que sean 3"*, *"el NIT es 1234567-8"*.
- Comandos: `ayuda`, `facturas` (últimas 5), `cancelar`.

## Lo que necesitas

| Qué | Para qué | Dónde |
|---|---|---|
| **Habilitación FEL en la SAT** | Poder emitir facturas electrónicas | Agencia Virtual SAT |
| **Certificador FEL** | Firma y envía las facturas a la SAT | INFILE, Digifact, G4S, Guatefacturas, entre otros |
| **WhatsApp Business Cloud API** | Recibir y enviar mensajes | developers.facebook.com |
| **API key de Claude** | Entender texto y fotos | console.anthropic.com |
| API de transcripción *(opcional)* | Notas de voz | OpenAI, Groq u otra compatible |
| Un servidor con HTTPS | Que Meta pueda enviar los mensajes | Railway, Render, un VPS, etc. |

### 1. Certificador FEL

Todavía no tienes certificador, así que el sistema arranca en **modo simulado**
(`CERTIFICADOR=simulado`): hace todo el flujo y genera el PDF con la marca
*"SIMULACIÓN · SIN VALIDEZ FISCAL"*, pero **no envía nada a la SAT**.

Para facturar de verdad:
1. Inscríbete como emisor FEL en la Agencia Virtual de la SAT (incluye elegir certificador).
2. Contrata un certificador. Este proyecto ya trae el conector para **INFILE**
   (`src/certificadores/infile.js`). Para usar otro, hay que escribir su conector
   con el mismo formato (`certificar` y `consultarNit`).
3. Pon `CERTIFICADOR=infile` y llena `INFILE_USUARIO_FIRMA`, `INFILE_LLAVE_FIRMA`,
   `INFILE_USUARIO_API` e `INFILE_LLAVE_API` con lo que te entregue INFILE.
4. **Antes de facturar en producción**, haz pruebas en el ambiente de pruebas del
   certificador y confirma con su documentación las URLs y encabezados del `.env`.

Revisa también con tu contador `EMISOR_AFILIACION_IVA` (GEN o PEQ) y
`EMISOR_FRASES`: deben coincidir con tu RTU o la SAT rechazará la factura.

### 2. WhatsApp Business Cloud API

1. En developers.facebook.com crea una app de tipo *Business* y agrega el producto **WhatsApp**.
2. Copia el **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`.
3. Crea un **token permanente** (usuario de sistema en Business Manager con permiso
   `whatsapp_business_messaging`) → `WHATSAPP_TOKEN`.
4. En *Configuración básica* de la app copia el **App Secret** → `WHATSAPP_APP_SECRET`.
5. Inventa un texto para `WHATSAPP_VERIFY_TOKEN`.
6. En *WhatsApp → Configuración → Webhook* pon `https://TU-SERVIDOR/webhook` y el mismo
   verify token, y suscríbete al campo **messages**.

### 3. Instalar y ejecutar

Requiere **Node.js 22.13 o superior**.

```bash
cd fel-simple
npm install
cp .env.example .env     # en Windows: copy .env.example .env
# edita .env con tus datos
npm test                 # pruebas automáticas
npm run simular          # prueba el bot en la terminal, sin WhatsApp
npm start                # arranca el servidor del webhook
```

En el simulador puedes escribir mensajes normales o mandar una foto con
`/foto ruta/al/pedido.jpg`. Los PDF se guardan en `datos/facturas/`.

Para probar con WhatsApp desde tu computadora sin servidor, usa un túnel HTTPS
(por ejemplo `ngrok http 3000`) y pon esa URL en el webhook de Meta.

## Estructura

```
src/
  index.js              arranque del servidor
  servidor.js           webhook de WhatsApp (verificación, firma, cola por usuario)
  whatsapp.js           enviar texto/PDF, descargar fotos y audios
  conversacion.js       lógica del bot: borrador, confirmación, certificación
  ia/extractor.js       Claude: convierte mensaje/foto en datos de factura
  ia/transcriptor.js    notas de voz → texto
  dte.js                XML del DTE según el esquema de la SAT
  montos.js             cálculo de IVA y totales
  nit.js                validación de NIT y CUI
  pdf.js                factura en PDF con QR de verificación SAT
  db.js                 base de datos SQLite (clientes, productos, facturas)
  certificadores/       simulado e INFILE
scripts/simular.js      simulador en la terminal
test/                   pruebas automáticas
```

## Pendiente / siguientes pasos

- **Anulación** de facturas y **notas de crédito** (otros tipos de DTE).
- Conectores para certificadores además de INFILE.
- Envío de la factura por correo al cliente.
- Varios emisores (venderlo como servicio a otros negocios).
- Confirmar con el certificador la URL de verificación del QR y el formato exacto de su API.
