import express from 'express';
import { ApiError, asyncH } from '../errors.js';
import { ESTADO_EN_CONTROVERSIA } from '../chain/estados.js';
import { exigirAcceso } from '../hv/servicio.js';

export function crearAuditoriaRouter({ db, requiereSesion, requiereArbitro }) {
  const r = express.Router();

  r.get('/auditoria/:onchainId', requiereSesion, asyncH(async (req, res) => {
    const oid = Number(req.params.onchainId);
    const hv = Number.isInteger(oid) ? db.prepare('SELECT * FROM hojas_vida WHERE onchain_id = ?').get(oid) : null;
    const hayEventos = Number.isInteger(oid) && db.prepare('SELECT 1 FROM eventos_chain WHERE hv_onchain_id = ?').get(oid);
    if (!hv && !hayEventos) throw new ApiError(404, 'HV_NO_ENCONTRADA', 'No hay registro para esa hoja de vida en cadena');
    if (hv) exigirAcceso(db, hv, req.usuario);
    else if (!req.usuario.wallet && !req.usuario.es_arbitro) throw new ApiError(403, 'SIN_ACCESO', 'No tiene acceso');

    const eventos = db.prepare('SELECT * FROM eventos_chain WHERE hv_onchain_id = ? ORDER BY block_number, log_index').all(oid)
      .map((e) => ({ bloque: e.block_number, txHash: e.tx_hash, logIndex: e.log_index, nombre: e.nombre, args: JSON.parse(e.args_json), confirmado: true }));
    const acciones = hv
      ? db.prepare(`SELECT a.accion, a.detalle_json, a.creado_en, u.nombres, u.apellidos FROM auditoria a
          LEFT JOIN usuarios u ON u.id = a.usuario_id WHERE a.entidad = 'hv' AND a.entidad_id = ? ORDER BY a.id`).all(String(hv.id))
        .map((a) => ({ accion: a.accion, usuario: a.nombres ? `${a.nombres} ${a.apellidos}`.trim() : null, detalle: JSON.parse(a.detalle_json), creadoEn: a.creado_en }))
      : [];
    res.json({ eventos, acciones });
  }));

  r.get('/controversias', requiereSesion, requiereArbitro, asyncH(async (req, res) => {
    const filas = db.prepare(`
      SELECT o.*, h.id AS hv_id FROM hv_onchain o LEFT JOIN hojas_vida h ON h.onchain_id = o.onchain_id
      WHERE o.estado = ? ORDER BY o.onchain_id`).all(ESTADO_EN_CONTROVERSIA);
    res.json(filas.map((o) => {
      const evidencias = db.prepare("SELECT * FROM eventos_chain WHERE hv_onchain_id = ? AND nombre = 'EvaluacionImpugnada' ORDER BY block_number, log_index").all(o.onchain_id)
        .map((e) => { const a = JSON.parse(e.args_json); return { impugnante: String(a.impugnante).toLowerCase(), hashEvidencia: a.hashEvidencia, txHash: e.tx_hash, bloque: e.block_number }; });
      let resumen = null;
      if (o.hv_id) {
        const v = db.prepare('SELECT v.contenido_canonico FROM hv_versiones v JOIN hojas_vida h ON h.id = v.hv_id AND v.version = h.version_actual WHERE h.id = ?').get(o.hv_id);
        const c = JSON.parse(v.contenido_canonico);
        resumen = { nombres: c.nombres, profesion: c.profesion };
      }
      return { hvId: o.hv_id ?? null, onchainId: o.onchain_id, postulante: o.postulante, contratante: o.contratante, hashDocumento: o.hash_documento, estadoNombre: o.estado_nombre, hv: resumen, evidencias };
    }));
  }));
  return r;
}
