import express from 'express';
import { ethers } from 'ethers';
import { ApiError, asyncH } from '../errors.js';
import { ESTADOS } from '../chain/estados.js';
import { aniosExperiencia, normalizarLectura } from '../hv/servicio.js';

const likeEsc = (s) => `%${String(s).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
// Comparación sin mayúsculas ni tildes ("Ingeniería" coincide con "ingenieria").
const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const texto = (v) => (typeof v === 'string' ? v.trim() : '');

function numeroMin(v, nombre) {
  const t = texto(v);
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw new ApiError(400, 'PARAMETRO_INVALIDO', `${nombre} debe ser un número mayor o igual a 0`);
  return n;
}

export function crearBuscarRouter({ db, requiereSesion }) {
  const r = express.Router();
  r.get('/buscar', requiereSesion, asyncH(async (req, res) => {
    const estado = typeof req.query.estado === 'string' && req.query.estado ? req.query.estado : 'Certificada';
    if (estado !== 'Todos' && !ESTADOS.includes(estado)) throw new ApiError(400, 'ESTADO_INVALIDO', `estado debe ser uno de: ${ESTADOS.join(', ')}`);
    const profesion = plano(texto(req.query.profesion));
    const tecnologia = plano(texto(req.query.tecnologia));
    const competenciaAvalada = plano(texto(req.query.competenciaAvalada));
    const experienciaMin = numeroMin(req.query.experienciaMin, 'experienciaMin');
    const certificacionesMin = numeroMin(req.query.certificacionesMin, 'certificacionesMin');
    const contratacionesMin = numeroMin(req.query.contratacionesMin, 'contratacionesMin');
    let garantiaMin = null;
    if (texto(req.query.garantiaMinEth)) {
      try {
        garantiaMin = ethers.parseEther(texto(req.query.garantiaMinEth));
        if (garantiaMin < 0n) throw new Error('negativo');
      } catch {
        throw new ApiError(400, 'PARAMETRO_INVALIDO', 'garantiaMinEth debe ser un número de ETH mayor o igual a 0');
      }
    }

    const cond = ['h.onchain_id IS NOT NULL'];
    const params = [];
    if (estado !== 'Todos') { cond.push('o.estado_nombre = ?'); params.push(estado); }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const l = likeEsc(req.query.q.trim());
      cond.push(`(json_extract(v.contenido_canonico,'$.nombres') LIKE ? ESCAPE '\\' OR json_extract(v.contenido_canonico,'$.profesion') LIKE ? ESCAPE '\\' OR json_extract(v.contenido_canonico,'$.resumen') LIKE ? ESCAPE '\\')`);
      params.push(l, l, l);
    }
    if (typeof req.query.competencia === 'string' && req.query.competencia.trim()) {
      cond.push(`json_extract(v.contenido_canonico,'$.competencias') LIKE ? ESCAPE '\\'`);
      params.push(likeEsc(req.query.competencia.trim()));
    }
    const filas = db.prepare(`
      SELECT h.id, h.onchain_id, v.contenido_canonico, o.estado_nombre, o.avales_validos, o.postulante,
             o.hash_documento, o.garantia_wei
      FROM hojas_vida h
      JOIN hv_onchain o ON o.onchain_id = h.onchain_id
      -- Versión PUBLICADA en cadena (hash = hv_onchain.hash_documento), no el borrador más reciente.
      JOIN hv_versiones v ON v.hv_id = h.id AND lower(v.hash) = lower(o.hash_documento)
      WHERE ${cond.join(' AND ')} ORDER BY h.id DESC`).all(...params);

    // Veces que el postulante fue contratado (eventos ProfesionalContratado indexados, todas sus HV).
    const contratadasPorWallet = new Map();
    for (const f of db.prepare(`
      SELECT o.postulante AS w, COUNT(*) AS n FROM eventos_chain e
      JOIN hv_onchain o ON o.onchain_id = e.hv_onchain_id
      WHERE e.nombre = 'ProfesionalContratado' GROUP BY o.postulante`).all()) contratadasPorWallet.set(String(f.w).toLowerCase(), Number(f.n));

    // Competencias avaladas: declaración firmada por el garante sobre el hash publicado Y certificada en cadena
    // (evento CompetenciasCertificadas con el mismo garante, documento y hashCompetencias).
    const avaladas = db.prepare(`
      SELECT d.competencias_json FROM declaraciones d
      JOIN hojas_vida h ON h.id = d.hv_id
      JOIN usuarios u ON u.id = d.garante_id
      JOIN hv_onchain o ON o.onchain_id = h.onchain_id
      WHERE h.onchain_id = ? AND lower(d.hash_documento) = lower(o.hash_documento)
        AND EXISTS (SELECT 1 FROM eventos_chain e WHERE e.hv_onchain_id = h.onchain_id AND e.nombre = 'CompetenciasCertificadas'
          AND lower(json_extract(e.args_json, '$.garante')) = lower(u.wallet)
          AND lower(json_extract(e.args_json, '$.hashDocumento')) = lower(o.hash_documento)
          AND lower(json_extract(e.args_json, '$.hashCompetencias')) = lower(d.hash_competencias))`);

    const resultados = [];
    for (const f of filas) {
      const c = normalizarLectura(JSON.parse(f.contenido_canonico));
      const comps = new Set();
      for (const d of avaladas.all(f.onchain_id)) for (const x of JSON.parse(d.competencias_json)) comps.add(x);
      const competenciasAvaladas = [...comps].sort();
      const aniosExp = aniosExperiencia(c.experiencia);
      const numContrataciones = contratadasPorWallet.get(String(f.postulante).toLowerCase()) ?? 0;
      const garantiaWei = BigInt(f.garantia_wei ?? '0');

      if (profesion && !plano(c.profesion).includes(profesion) && !plano(c.especialidad).includes(profesion)) continue;
      if (tecnologia && !c.conocimientosTecnicos.some((t) => plano(t).includes(tecnologia))) continue;
      if (competenciaAvalada && !competenciasAvaladas.some((x) => plano(x).includes(competenciaAvalada))) continue;
      if (experienciaMin !== null && aniosExp < experienciaMin) continue;
      if (certificacionesMin !== null && c.certificaciones.length < certificacionesMin) continue;
      if (contratacionesMin !== null && numContrataciones < contratacionesMin) continue;
      if (garantiaMin !== null && garantiaWei < garantiaMin) continue;

      resultados.push({
        hvId: f.id, onchainId: f.onchain_id, nombres: c.nombres, profesion: c.profesion, competencias: c.competencias,
        estado: f.estado_nombre, avalesValidos: f.avales_validos, postulanteWallet: f.postulante,
        especialidad: c.especialidad, conocimientosTecnicos: c.conocimientosTecnicos, aniosExperiencia: aniosExp,
        numCertificaciones: c.certificaciones.length, competenciasAvaladas, numContrataciones,
        garantiaEth: ethers.formatEther(garantiaWei), pretensionSalarial: c.pretensionSalarial,
      });
      if (resultados.length >= 200) break;
    }
    res.json(resultados);
  }));
  return r;
}
