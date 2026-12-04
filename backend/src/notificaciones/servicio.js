import { ahora } from '../db.js';

export function notificar(db, usuarioId, tipo, mensaje, datos = {}) {
  if (!usuarioId) return null;
  return db.prepare(
    'INSERT INTO notificaciones (usuario_id, tipo, mensaje, datos_json, leida, creado_en) VALUES (?,?,?,?,0,?)',
  ).run(usuarioId, tipo, mensaje, JSON.stringify(datos), ahora()).lastInsertRowid;
}
