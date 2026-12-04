import { SignJWT, jwtVerify } from 'jose';
import { ApiError, asyncH } from '../errors.js';

const clave = (config) => new TextEncoder().encode(config.sessionSecret);

export const emitirSesion = (config, usuarioId) =>
  new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(String(usuarioId)).setIssuedAt().setExpirationTime('8h').sign(clave(config));

export function crearMiddlewares({ db, config }) {
  const requiereSesion = asyncH(async (req, _res, next) => {
    const m = /^Bearer (.+)$/i.exec(req.headers.authorization || '');
    if (!m) throw new ApiError(401, 'NO_AUTENTICADO', 'Falta el token de sesión');
    let payload;
    try {
      ({ payload } = await jwtVerify(m[1], clave(config), { algorithms: ['HS256'] }));
    } catch {
      throw new ApiError(401, 'SESION_INVALIDA', 'Sesión inválida o expirada');
    }
    const usuario = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(Number(payload.sub));
    if (!usuario) throw new ApiError(401, 'SESION_INVALIDA', 'Usuario inexistente');
    req.usuario = usuario;
    next();
  });
  const requiereArbitro = (req, _res, next) => {
    if (!req.usuario?.es_arbitro) return next(new ApiError(403, 'SOLO_ARBITRO', 'Operación reservada al árbitro'));
    next();
  };
  return { requiereSesion, requiereArbitro };
}
