import { ethers } from 'ethers';
import { ApiError } from '../errors.js';

const NOMBRE = (v) => typeof v === 'string' && v.trim().length > 0;
const TXT = (v) => (v === undefined || v === null ? '' : v);
export const TIPOS_DOC = ['pdf', 'png', 'jpg'];
const MONEDAS = ['BOB', 'USD'];
const SHA256_RE = /^[0-9a-f]{64}$/;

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

  // Campos de 6.2 agregados en T-19 (opcionales: si faltan se tratan como vacíos).
  const especialidad = texto(c.especialidad, 'especialidad');
  const tecn = c.conocimientosTecnicos ?? [];
  if (!Array.isArray(tecn) || !tecn.every(NOMBRE)) err('conocimientosTecnicos debe ser un arreglo de textos no vacíos');
  const certs = c.certificaciones ?? [];
  if (!Array.isArray(certs)) err('certificaciones debe ser un arreglo');
  const certificaciones = certs.map((x, i) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) err(`certificaciones[${i}] inválida`);
    if (!NOMBRE(x.nombre)) err(`certificaciones[${i}].nombre es obligatorio`);
    const anio = TXT(x.anio);
    if (!(typeof anio === 'string' || (typeof anio === 'number' && Number.isFinite(anio)))) err(`certificaciones[${i}].anio inválido`);
    return { nombre: x.nombre, institucion: texto(x.institucion, `certificaciones[${i}].institucion`), anio };
  });
  const ps = c.pretensionSalarial ?? { monto: 0, moneda: 'BOB' };
  if (!ps || typeof ps !== 'object' || Array.isArray(ps)) err('pretensionSalarial debe ser un objeto');
  if (typeof ps.monto !== 'number' || !Number.isFinite(ps.monto) || ps.monto < 0) err('pretensionSalarial.monto debe ser un número mayor o igual a 0');
  if (!MONEDAS.includes(ps.moneda)) err(`pretensionSalarial.moneda debe ser una de: ${MONEDAS.join(', ')}`);
  const docs = c.documentos ?? [];
  if (!Array.isArray(docs)) err('documentos debe ser un arreglo');
  const vistos = new Set();
  const documentos = docs.map((d, i) => {
    if (!d || typeof d !== 'object' || Array.isArray(d)) err(`documentos[${i}] inválido`);
    if (!NOMBRE(d.nombre) || d.nombre.length > 200) err(`documentos[${i}].nombre es obligatorio (máx. 200 caracteres)`);
    if (!TIPOS_DOC.includes(d.tipo)) err(`documentos[${i}].tipo debe ser uno de: ${TIPOS_DOC.join(', ')}`);
    if (typeof d.sha256 !== 'string' || !SHA256_RE.test(d.sha256)) err(`documentos[${i}].sha256 debe ser 64 caracteres hexadecimales en minúscula`);
    if (vistos.has(d.sha256)) err(`documentos[${i}] está repetido`);
    vistos.add(d.sha256);
    return { nombre: d.nombre, tipo: d.tipo, sha256: d.sha256 };
  });
  return {
    nombres: c.nombres, profesion: c.profesion, resumen: TXT(c.resumen),
    experiencia, educacion, competencias: c.competencias,
    especialidad, conocimientosTecnicos: tecn, certificaciones,
    pretensionSalarial: { monto: ps.monto, moneda: ps.moneda }, documentos,
  };
}

// Lectura tolerante: HV guardadas antes de T-19 no tienen los campos nuevos; se tratan como vacíos.
export function normalizarLectura(c) {
  const o = c && typeof c === 'object' ? c : {};
  return {
    ...o,
    especialidad: typeof o.especialidad === 'string' ? o.especialidad : '',
    conocimientosTecnicos: Array.isArray(o.conocimientosTecnicos) ? o.conocimientosTecnicos : [],
    certificaciones: Array.isArray(o.certificaciones) ? o.certificaciones : [],
    pretensionSalarial: o.pretensionSalarial && typeof o.pretensionSalarial === 'object'
      ? o.pretensionSalarial : { monto: 0, moneda: 'BOB' },
    documentos: Array.isArray(o.documentos) ? o.documentos : [],
    experiencia: Array.isArray(o.experiencia) ? o.experiencia : [],
    educacion: Array.isArray(o.educacion) ? o.educacion : [],
    competencias: Array.isArray(o.competencias) ? o.competencias : [],
  };
}

// Años totales de experiencia: unión de los intervalos [desde, hasta] (sin doble conteo si se solapan).
// "desde"/"hasta" admiten "2020", 2020 o "2020-06"; "hasta" vacío = hoy. Entradas sin año válido se ignoran.
const aFraccionAnio = (v) => {
  const m = /^\s*(\d{4})(?:-(\d{1,2}))?/.exec(String(v ?? ''));
  if (!m) return null;
  const mes = m[2] ? Math.min(Math.max(Number(m[2]), 1), 12) : 1;
  return Number(m[1]) + (mes - 1) / 12;
};
export function aniosExperiencia(experiencia, hoy = new Date()) {
  const ahoraFrac = hoy.getUTCFullYear() + hoy.getUTCMonth() / 12;
  const tramos = [];
  for (const e of Array.isArray(experiencia) ? experiencia : []) {
    const d = aFraccionAnio(e?.desde);
    if (d === null) continue;
    const hTxt = String(e?.hasta ?? '').trim();
    const h = hTxt === '' ? ahoraFrac : aFraccionAnio(hTxt);
    if (h === null || h <= d) continue;
    tramos.push([d, h]);
  }
  tramos.sort((a, b) => a[0] - b[0]);
  let total = 0; let fin = -Infinity;
  for (const [d, h] of tramos) {
    const ini = Math.max(d, fin);
    if (h > ini) total += h - ini;
    fin = Math.max(fin, h);
  }
  return Math.round(total * 10) / 10;
}

// Los documentos referenciados deben haber sido subidos por quien los referencia.
export function exigirDocumentosSubidos(db, contenido, usuarioId) {
  for (const d of contenido.documentos) {
    const fila = db.prepare('SELECT 1 FROM documentos WHERE sha256 = ? AND usuario_id = ?').get(d.sha256, usuarioId);
    if (!fila) throw new ApiError(400, 'DOCUMENTO_INEXISTENTE', `El documento "${d.nombre}" no fue subido (use POST /api/documentos primero)`);
  }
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
    contenido: normalizarLectura(JSON.parse(actual.contenido_canonico)),
    versiones: vers.map((v) => ({ version: v.version, hash: v.hash, creadoEn: v.creado_en })),
    onchain: onchainDe(db, hv),
    invitaciones,
    declaraciones,
  };
}

export function resumenHv(db, hv) {
  const actual = versionActual(db, hv);
  const c = normalizarLectura(JSON.parse(actual.contenido_canonico));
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
