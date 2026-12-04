export class ApiError extends Error {
  constructor(status, error, mensaje) {
    super(mensaje || error);
    this.status = status;
    this.error = error;
  }
}

// Envuelve handlers async para que los errores lleguen al middleware de errores.
export const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function manejadorErrores(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.error, mensaje: err.message });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON_INVALIDO', mensaje: 'El cuerpo no es JSON válido' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'CUERPO_DEMASIADO_GRANDE', mensaje: 'El cuerpo excede el límite' });
  }
  console.error('[error no controlado]', err);
  return res.status(500).json({ error: 'ERROR_INTERNO', mensaje: 'Error interno del servidor' });
}
