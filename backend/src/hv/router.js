import express from 'express';
import { ApiError, asyncH } from '../errors.js';
import { ahora, enTransaccion } from '../db.js';
import { auditar } from '../auditoria/servicio.js';
import { notificar } from '../notificaciones/servicio.js';
import { canonicalizar, sha256Hex, hashCompetencias as hashComps, ordenarCompetencias } from './canonico.js';
import {
  validarContenido, exigirDocumentosSubidos, obtenerHv, versionActual, exigirAcceso, esGaranteInvitado, detalleHv, resumenHv,
  mensajeDeclaracion, verificarFirma,
} from './servicio.js';

const MAX_INVITADOS = 5;

export function crearHvRouter({ db, requiereSesion }) {
  const r = express.Router();
  r.use(requiereSesion);

  r.get('/hv/mias', asyncH(async (req, res) => {
    const hvs = db.prepare('SELECT * FROM hojas_vida WHERE usuario_id = ? ORDER BY id DESC').all(req.usuario.id);
    res.json(hvs.map((h) => resumenHv(db, h)));
  }));

  r.post('/hv', asyncH(async (req, res) => {
    const contenido = validarContenido(req.body?.contenido);
    exigirDocumentosSubidos(db, contenido, req.usuario.id);
    const canonico = canonicalizar(contenido);
    const hash = sha256Hex(canonico);
    const t = ahora();
    const id = enTransaccion(db, () => {
      const hvId = db.prepare('INSERT INTO hojas_vida (usuario_id, version_actual, creado_en, actualizado_en) VALUES (?,1,?,?)')
        .run(req.usuario.id, t, t).lastInsertRowid;
      db.prepare('INSERT INTO hv_versiones (hv_id, version, contenido_canonico, hash, creado_en) VALUES (?,1,?,?,?)').run(hvId, canonico, hash, t);
      return hvId;
    });
    auditar(db, { usuarioId: req.usuario.id, accion: 'HV_CREADA', entidad: 'hv', entidadId: id, detalle: { version: 1, hash } });
    res.status(201).json(detalleHv(db, obtenerHv(db, id)));
  }));

  r.put('/hv/:id', asyncH(async (req, res) => {
    const hv = obtenerHv(db, req.params.id);
    if (hv.usuario_id !== req.usuario.id) throw new ApiError(403, 'NO_AUTORIZADO', 'Solo el dueño puede modificar la hoja de vida');
    const contenido = validarContenido(req.body?.contenido);
    exigirDocumentosSubidos(db, contenido, req.usuario.id);
    const canonico = canonicalizar(contenido);
    const actual = versionActual(db, hv);
    if (actual.contenido_canonico === canonico) return res.status(200).json(detalleHv(db, hv)); // sin cambios
    const hash = sha256Hex(canonico);
    const t = ahora();
    const nueva = hv.version_actual + 1;
    enTransaccion(db, () => {
      db.prepare('INSERT INTO hv_versiones (hv_id, version, contenido_canonico, hash, creado_en) VALUES (?,?,?,?,?)').run(hv.id, nueva, canonico, hash, t);
      db.prepare('UPDATE hojas_vida SET version_actual = ?, actualizado_en = ? WHERE id = ?').run(nueva, t, hv.id);
    });
    auditar(db, { usuarioId: req.usuario.id, accion: 'HV_VERSION', entidad: 'hv', entidadId: hv.id, detalle: { version: nueva, hash, hashAnterior: actual.hash } });
    res.json(detalleHv(db, obtenerHv(db, hv.id)));
  }));

  r.get('/hv/:id', asyncH(async (req, res) => {
    const hv = obtenerHv(db, req.params.id);
    exigirAcceso(db, hv, req.usuario);
    res.json(detalleHv(db, hv));
  }));

  r.get('/hv/:id/canonico', asyncH(async (req, res) => {
    const hv = obtenerHv(db, req.params.id);
    exigirAcceso(db, hv, req.usuario);
    const n = req.query.version === undefined ? hv.version_actual : Number(req.query.version);
    const v = Number.isInteger(n) ? db.prepare('SELECT contenido_canonico FROM hv_versiones WHERE hv_id = ? AND version = ?').get(hv.id, n) : null;
    if (!v) throw new ApiError(404, 'VERSION_NO_ENCONTRADA', 'Versión inexistente');
    res.type('text/plain; charset=utf-8').send(v.contenido_canonico);
  }));

  // ---- Invitaciones ----
  r.post('/hv/:id/invitaciones', asyncH(async (req, res) => {
    const hv = obtenerHv(db, req.params.id);
    if (hv.usuario_id !== req.usuario.id) throw new ApiError(403, 'NO_AUTORIZADO', 'Solo el dueño puede invitar garantes');
    const ci = req.body?.ciGarante;
    if (typeof ci !== 'string' || !ci.trim()) throw new ApiError(400, 'CI_INVALIDO', 'ciGarante es obligatorio');
    const ciG = ci.trim();
    if (ciG === req.usuario.ci) throw new ApiError(400, 'GARANTE_INVALIDO', 'No puede invitarse a sí mismo');
    const garante = db.prepare('SELECT * FROM usuarios WHERE ci = ?').get(ciG);
    if (!garante || !garante.wallet) throw new ApiError(409, 'GARANTE_SIN_WALLET', 'El garante no existe o no tiene billetera vinculada');
    if (db.prepare('SELECT 1 FROM invitaciones WHERE hv_id = ? AND garante_id = ?').get(hv.id, garante.id)) {
      throw new ApiError(409, 'YA_INVITADO', 'El garante ya fue invitado');
    }
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM invitaciones WHERE hv_id = ?').get(hv.id);
    if (n >= MAX_INVITADOS) throw new ApiError(409, 'MAX_INVITADOS', `Máximo ${MAX_INVITADOS} garantes por hoja de vida`);
    const t = ahora();
    const id = db.prepare('INSERT INTO invitaciones (hv_id, garante_id, creado_en) VALUES (?,?,?)').run(hv.id, garante.id, t).lastInsertRowid;
    const c = JSON.parse(versionActual(db, hv).contenido_canonico);
    notificar(db, garante.id, 'INVITACION', `${c.nombres} lo invitó como garante de su hoja de vida`, { hvId: hv.id });
    auditar(db, { usuarioId: req.usuario.id, accion: 'INVITACION', entidad: 'hv', entidadId: hv.id, detalle: { garanteId: garante.id, garanteWallet: garante.wallet } });
    res.status(201).json({
      invitacion: { id, hvId: hv.id, garante: { nombres: garante.nombres, apellidos: garante.apellidos, wallet: garante.wallet }, creadoEn: t },
      garanteWallet: garante.wallet,
    });
  }));

  r.get('/invitaciones', asyncH(async (req, res) => {
    const filas = db.prepare('SELECT * FROM invitaciones WHERE garante_id = ? ORDER BY id DESC').all(req.usuario.id);
    res.json(filas.map((i) => {
      const hv = db.prepare('SELECT * FROM hojas_vida WHERE id = ?').get(i.hv_id);
      return { id: i.id, hvId: i.hv_id, creadoEn: i.creado_en, hv: resumenHv(db, hv) };
    }));
  }));

  // ---- Declaraciones ----
  const prepararDeclaracion = (req) => {
    const hv = obtenerHv(db, req.params.id);
    if (!esGaranteInvitado(db, hv.id, req.usuario.id)) throw new ApiError(403, 'NO_INVITADO', 'No fue invitado como garante de esta hoja de vida');
    const lista = req.body?.competencias;
    if (!Array.isArray(lista) || lista.length === 0 || !lista.every((c) => typeof c === 'string' && c.trim())) {
      throw new ApiError(400, 'COMPETENCIA_INVALIDA', 'competencias debe ser un arreglo no vacío de textos');
    }
    // Se declara sobre la versión publicada en cadena (hash en hv_onchain), no sobre el borrador actual.
    const publicada = hv.onchain_id === null || hv.onchain_id === undefined ? null
      : db.prepare('SELECT hash_documento FROM hv_onchain WHERE onchain_id = ?').get(hv.onchain_id);
    const actual = publicada
      ? db.prepare('SELECT * FROM hv_versiones WHERE hv_id = ? AND hash = ?').get(hv.id, String(publicada.hash_documento).toLowerCase())
      : null;
    if (!actual) throw new ApiError(409, 'HV_NO_PUBLICADA', 'La hoja de vida aún no está publicada en cadena (o el indexador no la refleja todavía), o su versión publicada no coincide con ninguna versión guardada');
    const permitidas = new Set(JSON.parse(actual.contenido_canonico).competencias.map((c) => c.normalize('NFC')));
    const competencias = ordenarCompetencias(lista);
    const fuera = competencias.filter((c) => !permitidas.has(c));
    if (fuera.length) throw new ApiError(400, 'COMPETENCIA_INVALIDA', `Competencias que no están en la hoja de vida: ${fuera.join(', ')}`);
    const hashCompetencias = hashComps(competencias);
    const mensaje = mensajeDeclaracion({ competencias, hvId: hv.id, hashDocumento: actual.hash, hashCompetencias });
    return { hv, actual, competencias, hashCompetencias, mensaje };
  };

  r.post('/hv/:id/declaraciones/preparar', asyncH(async (req, res) => {
    const p = prepararDeclaracion(req);
    res.json({ hashDocumento: p.actual.hash, hashCompetencias: p.hashCompetencias, mensaje: p.mensaje });
  }));

  r.post('/hv/:id/declaraciones', asyncH(async (req, res) => {
    const p = prepararDeclaracion(req);
    const firma = req.body?.firma;
    if (!req.usuario.wallet) throw new ApiError(409, 'GARANTE_SIN_WALLET', 'Debe vincular su billetera antes de declarar');
    if (typeof firma !== 'string' || verificarFirma(p.mensaje, firma) !== req.usuario.wallet) {
      throw new ApiError(400, 'FIRMA_INVALIDA', 'La firma no corresponde a la billetera del garante');
    }
    const t = ahora();
    db.prepare(`INSERT INTO declaraciones (hv_id, garante_id, version, hash_documento, competencias_json, hash_competencias, mensaje, firma, creado_en)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(hv_id, garante_id, version) DO UPDATE SET competencias_json=excluded.competencias_json,
        hash_competencias=excluded.hash_competencias, mensaje=excluded.mensaje, firma=excluded.firma, creado_en=excluded.creado_en`)
      .run(p.hv.id, req.usuario.id, p.actual.version, p.actual.hash, JSON.stringify(p.competencias), p.hashCompetencias, p.mensaje, firma, t);
    auditar(db, { usuarioId: req.usuario.id, accion: 'DECLARACION', entidad: 'hv', entidadId: p.hv.id, detalle: { version: p.actual.version, hashCompetencias: p.hashCompetencias } });
    res.status(201).json({
      hvId: p.hv.id, garante: req.usuario.wallet, version: p.actual.version, hashDocumento: p.actual.hash,
      competencias: p.competencias, hashCompetencias: p.hashCompetencias, vigente: p.actual.version === p.hv.version_actual, creadoEn: t,
    });
  }));

  return r;
}
