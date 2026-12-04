import { ahora } from '../db.js';

export function auditar(db, { usuarioId = null, accion, entidad = null, entidadId = null, detalle = {} }) {
  db.prepare(
    'INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalle_json, creado_en) VALUES (?,?,?,?,?,?)',
  ).run(usuarioId, accion, entidad, entidadId === null ? null : String(entidadId), JSON.stringify(detalle), ahora());
}
