import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError, asyncH } from '../errors.js';
import { ahora } from '../db.js';
import { auditar } from '../auditoria/servicio.js';
import { TIPOS_DOC } from '../hv/servicio.js';

export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DOCUMENTOS = 20;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/;
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' };
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

// Firma binaria ("magic bytes") para que el tipo declarado coincida con el contenido real.
const coincideFirma = (tipo, b) => {
  if (tipo === 'pdf') return b.subarray(0, 5).toString('latin1') === '%PDF-';
  if (tipo === 'png') return b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (tipo === 'jpg') return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return false;
};

// Quién puede leer un archivo: quien lo subió; un garante invitado a una HV que lo referencia
// (cualquier versión); un contratante (o árbitro) si la versión publicada en cadena de una HV lo referencia.
function puedeLeer(db, sha, u) {
  if (db.prepare('SELECT 1 FROM documentos WHERE sha256 = ? AND usuario_id = ?').get(sha, u.id)) return true;
  const refs = db.prepare(`
    SELECT h.id AS hv_id, h.onchain_id, v.hash, o.hash_documento
    FROM hv_versiones v
    JOIN hojas_vida h ON h.id = v.hv_id
    LEFT JOIN hv_onchain o ON o.onchain_id = h.onchain_id
    WHERE json_valid(v.contenido_canonico)
      AND EXISTS (SELECT 1 FROM json_each(json_extract(v.contenido_canonico, '$.documentos')) d WHERE json_extract(d.value, '$.sha256') = ?)`).all(sha);
  const esContratante = !!u.wallet && (u.rol === 'contratante' || !!u.es_arbitro);
  for (const r of refs) {
    if (db.prepare('SELECT 1 FROM invitaciones WHERE hv_id = ? AND garante_id = ?').get(r.hv_id, u.id)) return true;
    if (esContratante && r.onchain_id !== null && r.hash_documento && String(r.hash_documento).toLowerCase() === String(r.hash).toLowerCase()) return true;
  }
  return false;
}

export function crearDocumentosRouter({ db, config, requiereSesion }) {
  const r = express.Router();
  const dir = config.documentosDir;
  const archivo = (sha) => path.join(dir, sha);

  // Límite propio (base64 de 2 MB ~ 2,8 MB); un cuerpo mayor también es un tamaño inválido (400).
  const json = express.json({ limit: '4mb' });
  const parseo = (req, res, next) => json(req, res, (err) => {
    if (err?.type === 'entity.too.large') return next(new ApiError(400, 'ARCHIVO_DEMASIADO_GRANDE', 'El archivo excede el máximo de 2 MB'));
    next(err);
  });

  r.post('/documentos', requiereSesion, parseo, asyncH(async (req, res) => {
    const { nombre, tipo, contenidoBase64 } = req.body ?? {};
    if (typeof nombre !== 'string' || !nombre.trim() || nombre.length > 200) throw new ApiError(400, 'NOMBRE_INVALIDO', 'nombre es obligatorio (máx. 200 caracteres)');
    if (!TIPOS_DOC.includes(tipo)) throw new ApiError(400, 'TIPO_INVALIDO', `tipo debe ser uno de: ${TIPOS_DOC.join(', ')}`);
    if (typeof contenidoBase64 !== 'string' || !contenidoBase64 || contenidoBase64.length % 4 !== 0 || !BASE64_RE.test(contenidoBase64)) {
      throw new ApiError(400, 'CONTENIDO_INVALIDO', 'contenidoBase64 debe ser base64 válido');
    }
    const bytes = Buffer.from(contenidoBase64, 'base64');
    if (bytes.length === 0) throw new ApiError(400, 'CONTENIDO_INVALIDO', 'El archivo está vacío');
    if (bytes.length > MAX_BYTES) throw new ApiError(400, 'ARCHIVO_DEMASIADO_GRANDE', 'El archivo excede el máximo de 2 MB');
    if (!coincideFirma(tipo, bytes)) throw new ApiError(400, 'TIPO_NO_COINCIDE', `El contenido no corresponde a un archivo ${tipo}`);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    // Cuota por usuario (los archivos ya subidos por él no cuentan de nuevo).
    if (!db.prepare('SELECT 1 FROM documentos WHERE sha256 = ? AND usuario_id = ?').get(sha256, req.usuario.id)) {
      const uso = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(tamano), 0) AS b FROM documentos WHERE usuario_id = ?').get(req.usuario.id);
      if (uso.n >= MAX_DOCUMENTOS || uso.b + bytes.length > MAX_TOTAL_BYTES) {
        throw new ApiError(400, 'CUOTA_EXCEDIDA', `Cuota de documentos excedida (máx. ${MAX_DOCUMENTOS} archivos o 20 MB por usuario)`);
      }
    }
    fs.mkdirSync(dir, { recursive: true });
    const destino = archivo(sha256);
    if (!fs.existsSync(destino)) {
      const tmp = `${destino}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, destino);
    }
    db.prepare('INSERT OR IGNORE INTO documentos (sha256, usuario_id, nombre, tipo, tamano, creado_en) VALUES (?,?,?,?,?,?)')
      .run(sha256, req.usuario.id, nombre.trim(), tipo, bytes.length, ahora());
    auditar(db, { usuarioId: req.usuario.id, accion: 'DOCUMENTO_SUBIDO', entidad: 'documento', entidadId: sha256, detalle: { nombre: nombre.trim(), tipo, tamano: bytes.length } });
    res.status(201).json({ sha256, nombre: nombre.trim(), tipo });
  }));

  r.get('/documentos/:sha256', requiereSesion, asyncH(async (req, res) => {
    const sha = String(req.params.sha256).toLowerCase();
    if (!SHA256_RE.test(sha)) throw new ApiError(400, 'SHA256_INVALIDO', 'sha256 debe ser 64 caracteres hexadecimales');
    if (!puedeLeer(db, sha, req.usuario)) throw new ApiError(403, 'SIN_ACCESO', 'No tiene acceso a este documento');
    let bytes;
    try { bytes = fs.readFileSync(archivo(sha)); } catch { throw new ApiError(404, 'DOCUMENTO_NO_ENCONTRADO', 'Documento no encontrado'); }
    const tipo = bytes[0] === 0x25 ? 'pdf' : bytes[0] === 0x89 ? 'png' : 'jpg';
    res.set({
      'Content-Type': MIME[tipo],
      'Content-Disposition': `attachment; filename="documento.${tipo}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(bytes);
  }));

  return r;
}
