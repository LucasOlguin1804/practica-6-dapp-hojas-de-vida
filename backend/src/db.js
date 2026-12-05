import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sub TEXT NOT NULL UNIQUE,
  ci TEXT NOT NULL UNIQUE,
  nombres TEXT NOT NULL,
  apellidos TEXT NOT NULL DEFAULT '',
  email TEXT,
  rol TEXT NOT NULL DEFAULT 'postulante',
  es_arbitro INTEGER NOT NULL DEFAULT 0,
  wallet TEXT UNIQUE,
  identidad_hash TEXT,
  wallet_vinculada_en TEXT,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nonces_wallet (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nonce TEXT NOT NULL UNIQUE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  address TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  expira INTEGER NOT NULL,
  usado INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hojas_vida (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  onchain_id INTEGER UNIQUE,
  version_actual INTEGER NOT NULL,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hv_versiones (
  hv_id INTEGER NOT NULL REFERENCES hojas_vida(id),
  version INTEGER NOT NULL,
  contenido_canonico TEXT NOT NULL,
  hash TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  UNIQUE (hv_id, version)
);
CREATE TABLE IF NOT EXISTS invitaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hv_id INTEGER NOT NULL REFERENCES hojas_vida(id),
  garante_id INTEGER NOT NULL REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  UNIQUE (hv_id, garante_id)
);
CREATE TABLE IF NOT EXISTS declaraciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hv_id INTEGER NOT NULL REFERENCES hojas_vida(id),
  garante_id INTEGER NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL,
  hash_documento TEXT NOT NULL,
  competencias_json TEXT NOT NULL,
  hash_competencias TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  firma TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  UNIQUE (hv_id, garante_id, version)
);
CREATE TABLE IF NOT EXISTS notificaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  tipo TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  datos_json TEXT NOT NULL DEFAULT '{}',
  leida INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER,
  accion TEXT NOT NULL,
  entidad TEXT,
  entidad_id TEXT,
  detalle_json TEXT NOT NULL DEFAULT '{}',
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS eventos_chain (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  nombre TEXT NOT NULL,
  hv_onchain_id INTEGER,
  args_json TEXT NOT NULL,
  UNIQUE (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_eventos_hv ON eventos_chain(hv_onchain_id);
CREATE INDEX IF NOT EXISTS idx_eventos_bloque ON eventos_chain(block_number);
CREATE TABLE IF NOT EXISTS hv_onchain (
  onchain_id INTEGER PRIMARY KEY,
  postulante TEXT NOT NULL,
  hash_documento TEXT NOT NULL,
  version INTEGER NOT NULL,
  estado INTEGER NOT NULL,
  estado_nombre TEXT NOT NULL,
  avales_validos INTEGER NOT NULL,
  contratante TEXT,
  bloque INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documentos (
  sha256 TEXT NOT NULL,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,
  tamano INTEGER NOT NULL,
  creado_en TEXT NOT NULL,
  PRIMARY KEY (sha256, usuario_id)
);
CREATE TABLE IF NOT EXISTS indexer_estado (
  clave TEXT PRIMARY KEY,
  valor TEXT
);
`;

// Migraciones idempotentes para BD creadas con versiones anteriores del esquema.
function migrar(db) {
  const cols = db.prepare('PRAGMA table_info(hv_onchain)').all().map((c) => c.name);
  // Depósito del postulante + avales en custodia (wei), leído del contrato por el indexador.
  if (!cols.includes('garantia_wei')) db.exec("ALTER TABLE hv_onchain ADD COLUMN garantia_wei TEXT NOT NULL DEFAULT '0'");
}

// Abre (o crea) la BD y asegura el esquema de forma idempotente.
export function abrirDb(ruta = ':memory:') {
  if (ruta !== ':memory:') fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  if (ruta !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(ESQUEMA);
  migrar(db);
  return db;
}

// Transacción síncrona (no mantener abierta a través de un await).
export function enTransaccion(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ya revertida */ }
    throw e;
  }
}

export const ahora = () => new Date().toISOString();
