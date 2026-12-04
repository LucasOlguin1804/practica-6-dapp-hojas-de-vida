import express from 'express';
import { ApiError, asyncH } from '../errors.js';
import { ESTADOS } from '../chain/estados.js';

const likeEsc = (s) => `%${String(s).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function crearBuscarRouter({ db, requiereSesion }) {
  const r = express.Router();
  r.get('/buscar', requiereSesion, asyncH(async (req, res) => {
    const estado = typeof req.query.estado === 'string' && req.query.estado ? req.query.estado : 'Certificada';
    if (estado !== 'Todos' && !ESTADOS.includes(estado)) throw new ApiError(400, 'ESTADO_INVALIDO', `estado debe ser uno de: ${ESTADOS.join(', ')}`);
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
      SELECT h.id, h.onchain_id, v.contenido_canonico, o.estado_nombre, o.avales_validos, o.postulante
      FROM hojas_vida h
      JOIN hv_versiones v ON v.hv_id = h.id AND v.version = h.version_actual
      JOIN hv_onchain o ON o.onchain_id = h.onchain_id
      WHERE ${cond.join(' AND ')} ORDER BY h.id DESC LIMIT 200`).all(...params);
    res.json(filas.map((f) => {
      const c = JSON.parse(f.contenido_canonico);
      return {
        hvId: f.id, onchainId: f.onchain_id, nombres: c.nombres, profesion: c.profesion, competencias: c.competencias,
        estado: f.estado_nombre, avalesValidos: f.avales_validos, postulanteWallet: f.postulante,
      };
    }));
  }));
  return r;
}
