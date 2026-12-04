import express from 'express';
import { asyncH, ApiError } from '../errors.js';

export function crearNotificacionesRouter({ db, requiereSesion }) {
  const r = express.Router();
  r.use(requiereSesion);

  r.get('/', asyncH(async (req, res) => {
    const filas = db.prepare('SELECT * FROM notificaciones WHERE usuario_id = ? ORDER BY id DESC LIMIT 200').all(req.usuario.id);
    res.json(filas.map((n) => ({
      id: n.id, tipo: n.tipo, mensaje: n.mensaje, datos: JSON.parse(n.datos_json),
      leida: !!n.leida, creadoEn: n.creado_en,
    })));
  }));

  r.post('/:id/leida', asyncH(async (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('UPDATE notificaciones SET leida = 1 WHERE id = ? AND usuario_id = ?').run(Number.isInteger(id) ? id : -1, req.usuario.id);
    if (!info.changes) throw new ApiError(404, 'NOTIFICACION_NO_ENCONTRADA', 'Notificación no encontrada');
    res.json({ ok: true });
  }));
  return r;
}
