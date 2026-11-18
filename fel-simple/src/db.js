'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS clientes (
  nit         TEXT PRIMARY KEY,
  nombre      TEXT NOT NULL,
  correo      TEXT DEFAULT '',
  actualizado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS productos (
  descripcion     TEXT PRIMARY KEY COLLATE NOCASE,
  precio_unitario REAL NOT NULL,
  tipo            TEXT NOT NULL DEFAULT 'S',
  veces_usado     INTEGER NOT NULL DEFAULT 1,
  actualizado     TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS facturas (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  telefono            TEXT NOT NULL,
  uuid                TEXT,
  serie               TEXT,
  numero              TEXT,
  fecha_emision       TEXT NOT NULL,
  fecha_certificacion TEXT,
  receptor_id         TEXT NOT NULL,
  receptor_nombre     TEXT NOT NULL,
  total               REAL NOT NULL,
  iva                 REAL NOT NULL,
  estado              TEXT NOT NULL,
  simulada            INTEGER NOT NULL DEFAULT 0,
  lineas_json         TEXT NOT NULL,
  xml_certificado     TEXT,
  pdf                 TEXT,
  errores             TEXT,
  creado              TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS borradores (
  telefono    TEXT PRIMARY KEY,
  datos_json  TEXT NOT NULL,
  actualizado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mensajes_procesados (
  id     TEXT PRIMARY KEY,
  creado TEXT NOT NULL
);
`;

function abrirDb(carpetaDatos) {
  let db;
  if (carpetaDatos === ':memory:') {
    db = new DatabaseSync(':memory:');
  } else {
    fs.mkdirSync(carpetaDatos, { recursive: true });
    db = new DatabaseSync(path.join(carpetaDatos, 'fel-simple.db'));
  }
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(ESQUEMA);
  const ahora = () => new Date().toISOString();

  return {
    raw: db,

    /** Devuelve true si el mensaje ya se había procesado (WhatsApp reintenta envíos). */
    yaProcesado(idMensaje) {
      const r = db
        .prepare('INSERT OR IGNORE INTO mensajes_procesados (id, creado) VALUES (?, ?)')
        .run(idMensaje, ahora());
      return r.changes === 0;
    },

    obtenerBorrador(telefono) {
      const fila = db.prepare('SELECT datos_json FROM borradores WHERE telefono = ?').get(telefono);
      return fila ? JSON.parse(fila.datos_json) : null;
    },
    guardarBorrador(telefono, datos) {
      db.prepare(
        `INSERT INTO borradores (telefono, datos_json, actualizado) VALUES (?, ?, ?)
         ON CONFLICT(telefono) DO UPDATE SET datos_json = excluded.datos_json, actualizado = excluded.actualizado`,
      ).run(telefono, JSON.stringify(datos), ahora());
    },
    borrarBorrador(telefono) {
      db.prepare('DELETE FROM borradores WHERE telefono = ?').run(telefono);
    },

    guardarCliente({ nit, nombre, correo = '' }) {
      if (!nit || nit === 'CF') return;
      db.prepare(
        `INSERT INTO clientes (nit, nombre, correo, actualizado) VALUES (?, ?, ?, ?)
         ON CONFLICT(nit) DO UPDATE SET nombre = excluded.nombre,
           correo = CASE WHEN excluded.correo <> '' THEN excluded.correo ELSE clientes.correo END,
           actualizado = excluded.actualizado`,
      ).run(nit, nombre, correo, ahora());
    },
    listarClientes(limite = 200) {
      return db.prepare('SELECT nit, nombre, correo FROM clientes ORDER BY actualizado DESC LIMIT ?').all(limite);
    },

    guardarProducto({ descripcion, precioUnitario, tipo }) {
      db.prepare(
        `INSERT INTO productos (descripcion, precio_unitario, tipo, veces_usado, actualizado) VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(descripcion) DO UPDATE SET precio_unitario = excluded.precio_unitario,
           tipo = excluded.tipo, veces_usado = productos.veces_usado + 1, actualizado = excluded.actualizado`,
      ).run(descripcion, precioUnitario, tipo, ahora());
    },
    listarProductos(limite = 200) {
      return db
        .prepare(
          'SELECT descripcion, precio_unitario AS precioUnitario, tipo FROM productos ORDER BY veces_usado DESC LIMIT ?',
        )
        .all(limite);
    },

    guardarFactura(f) {
      const r = db
        .prepare(
          `INSERT INTO facturas (telefono, uuid, serie, numero, fecha_emision, fecha_certificacion,
             receptor_id, receptor_nombre, total, iva, estado, simulada, lineas_json, xml_certificado, pdf, errores, creado)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          f.telefono,
          f.uuid ?? null,
          f.serie ?? null,
          f.numero ?? null,
          f.fechaEmision,
          f.fechaCertificacion ?? null,
          f.receptorId,
          f.receptorNombre,
          f.total,
          f.iva,
          f.estado,
          f.simulada ? 1 : 0,
          JSON.stringify(f.lineas),
          f.xmlCertificado ?? null,
          f.pdf ?? null,
          f.errores ? JSON.stringify(f.errores) : null,
          ahora(),
        );
      return Number(r.lastInsertRowid);
    },
    actualizarPdfFactura(id, pdf) {
      db.prepare('UPDATE facturas SET pdf = ? WHERE id = ?').run(pdf, id);
    },
    ultimasFacturas(limite = 5) {
      return db
        .prepare(
          `SELECT id, serie, numero, receptor_nombre AS receptorNombre, total, fecha_emision AS fechaEmision, simulada
           FROM facturas WHERE estado = 'CERTIFICADA' ORDER BY id DESC LIMIT ?`,
        )
        .all(limite);
    },

    cerrar() {
      db.close();
    },
  };
}

module.exports = { abrirDb };
