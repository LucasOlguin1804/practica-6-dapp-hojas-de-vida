import { ethers } from 'ethers';
import { ApiError } from '../errors.js';

const NOMBRE = (v) => typeof v === 'string' && v.trim().length > 0;
const TXT = (v) => (v === undefined || v === null ? '' : v);

// Valida y normaliza `contenido` a la forma de interfaces §7 (descarta claves desconocidas).
export function validarContenido(c) {
  const err = (m) => { throw new ApiError(400, 'CONTENIDO_INVALIDO', m); };
  if (!c || typeof c !== 'object' || Array.isArray(c)) err('contenido debe ser un objeto');
  if (!NOMBRE(c.nombres)) err('nombres es obligatorio');
  if (!NOMBRE(c.profesion)) err('profesion es obligatoria');
  if (c.resumen !== undefined && typeof c.resumen !== 'string') err('resumen debe ser texto');
  for (const k of ['experiencia', 'educacion', 'competencias']) {
    if (!Array.isArray(c[k])) err(`${k} debe ser un arreglo`);
  }
  const texto = (v, campo) => {
    const t = TXT(v);
    if (typeof t !== 'string') err(`${campo} debe ser texto`);
    return t;
  };
  const experiencia = c.experiencia.map((e, i) => {
    if (!e || typeof e !== 'object') err(`experiencia[${i}] inválida`);
    return {
      cargo: texto(e.cargo, `experiencia[${i}].cargo`), empresa: texto(e.empresa, `experiencia[${i}].empresa`),
      desde: texto(e.desde, `experiencia[${i}].desde`), hasta: texto(e.hasta, `experiencia[${i}].hasta`),
      descripcion: texto(e.descripcion, `experiencia[${i}].descripcion`),
    };
  });
  const educacion = c.educacion.map((e, i) => {
    if (!e || typeof e !== 'object') err(`educacion[${i}] inválida`);
    const anio = TXT(e.anio);
    if (!(typeof anio === 'string' || (typeof anio === 'number' && Number.isFinite(anio)))) err(`educacion[${i}].anio inválido`);
    return { titulo: texto(e.titulo, `educacion[${i}].titulo`), institucion: texto(e.institucion, `educacion[${i}].institucion`), anio };
  });
  if (!c.competencias.every(NOMBRE)) err('competencias debe contener textos no vacíos');
  return {
    nombres: c.nombres, profesion: c.profesion, resumen: TXT(c.resumen),
    experiencia, educacion, competencias: c.competencias,
  };
}

export function obtenerHv(db, idParam) {
  const id = Number(idParam);
  const hv = Number.isInteger(id) && id > 0 ? db.prepare('SELECT * FROM hojas_vida WHERE id = ?').get(id) : null;
  if (!hv) throw new ApiError(404, 'HV_NO_ENCONTRADA', 'Hoja de vida no encontrada');
  return hv;
}

export const versionActual = (db, hv) =>
  db.prepare('SELECT * FROM hv_versiones WHERE hv_id = ? AND version = ?').get(hv.id, hv.version_actual);

export const esGaranteInvitado = (db, hvId, usuarioId) =>
  !!db.prepare('SELECT 1 FROM invitaciones WHERE hv_id = ? AND garante_id = ?').get(hvId, usuarioId);

// Dueño, garantes invitados, árbitro, o cualquier usuario con wallet si la HV ya está en cadena.
export function puedeVer(db, hv, u) {
  return u.id === hv.usuario_id || !!u.es_arbitro || esGaranteInvitado(db, hv.id, u.id) || (!!u.wallet && hv.onchain_id !== null);
}
export function exigirAcceso(db, hv, u) {
  if (!puedeVer(db, hv, u)) throw new ApiError(403, 'SIN_ACCESO', 'No tiene acceso a esta hoja de vida');
}

export function onchainDe(db, hv) {
  if (hv.onchain_id === null || hv.onchain_id === undefined) return null;
  const o = db.prepare('SELECT * FROM hv_onchain WHERE onchain_id = ?').get(hv.onchain_id);
  if (!o) return null;
  return { estado: o.estado, estadoNombre: o.estado_nombre, hashDocumento: o.hash_documento, version: o.version, avalesValidos: o.avales_validos, contratante: o.contratante };
}

// hvDetalle (interfaces §7). Nunca incluye el CI de nadie.
export function detalleHv(db, hv) {
  const vers = db.prepare('SELECT * FROM hv_versiones WHERE hv_id = ? ORDER BY version').all(hv.id);
  const actual = vers.find((v) => v.version === hv.version_actual);
  const invitaciones = db.prepare(`
    SELECT i.id, i.creado_en, u.nombres, u.apellidos, u.wallet FROM invitaciones i
    JOIN usuarios u ON u.id = i.garante_id WHERE i.hv_id = ? ORDER BY i.id`).all(hv.id)
    .map((i) => ({ id: i.id, garante: { nombres: i.nombres, apellidos: i.apellidos, wallet: i.wallet }, creadoEn: i.creado_en }));
  const declaraciones = db.prepare(`
    SELECT d.*, u.wallet FROM declaraciones d JOIN usuarios u ON u.id = d.garante_id WHERE d.hv_id = ? ORDER BY d.id`).all(hv.id)
    .map((d) => ({
      garante: d.wallet, version: d.version, hashCompetencias: d.hash_competencias,
      competencias: JSON.parse(d.competencias_json), vigente: d.version === hv.version_actual,
    }));
  return {
    id: hv.id,
    onchainId: hv.onchain_id ?? null,
    versionActual: hv.version_actual,
    hashActual: actual.hash,
    contenido: JSON.parse(actual.contenido_canonico),
    versiones: vers.map((v) => ({ version: v.version, hash: v.hash, creadoEn: v.creado_en })),
    onchain: onchainDe(db, hv),
    invitaciones,
    declaraciones,
  };
}

export function resumenHv(db, hv) {
  const actual = versionActual(db, hv);
  const c = JSON.parse(actual.contenido_canonico);
  const o = onchainDe(db, hv);
  return {
    id: hv.id, onchainId: hv.onchain_id ?? null, versionActual: hv.version_actual, hashActual: actual.hash,
    nombres: c.nombres, profesion: c.profesion, competencias: c.competencias,
    estado: o?.estado ?? null, estadoNombre: o?.estadoNombre ?? null, avalesValidos: o?.avalesValidos ?? null,
    actualizadoEn: hv.actualizado_en,
  };
}

export const mensajeDeclaracion = ({ competencias, hvId, hashDocumento, hashCompetencias }) =>
  `Declaro que avalo las competencias ${competencias.join(', ')} de la hoja de vida ${hvId} con hash ${hashDocumento}. hashCompetencias: ${hashCompetencias}`;

export const verificarFirma = (mensaje, firma) => {
  try { return ethers.verifyMessage(mensaje, firma).toLowerCase(); } catch { return null; }
};
