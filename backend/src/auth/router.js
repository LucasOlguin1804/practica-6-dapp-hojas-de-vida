import express from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ApiError, asyncH } from '../errors.js';
import { ahora } from '../db.js';
import { auditar } from '../auditoria/servicio.js';
import { emitirSesion } from './sesion.js';
import { toUsuario } from './usuario.js';

const jwksCache = new Map();
const jwksDe = (issuer) => {
  if (!jwksCache.has(issuer)) jwksCache.set(issuer, createRemoteJWKSet(new URL(`${issuer}/jwks`)));
  return jwksCache.get(issuer);
};

const ROLES = ['postulante', 'garante', 'contratante'];

export function crearAuthRouter({ db, config, requiereSesion }) {
  const r = express.Router();

  r.post('/auth/callback', asyncH(async (req, res) => {
    const { code, code_verifier: verifier, nonce } = req.body ?? {};
    if (![code, verifier, nonce].every((v) => typeof v === 'string' && v)) {
      throw new ApiError(400, 'CODIGO_INVALIDO', 'Se requieren code, code_verifier y nonce');
    }
    const issuer = config.idpIssuer;
    let resp;
    try {
      resp = await fetch(`${issuer}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code, redirect_uri: config.idpRedirectUri,
          client_id: config.idpClientId, client_secret: config.idpClientSecret, code_verifier: verifier,
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ApiError(502, 'IDP_NO_DISPONIBLE', 'No se pudo contactar al proveedor de identidad');
    }
    if (!resp.ok) throw new ApiError(400, 'CODIGO_INVALIDO', 'El proveedor de identidad rechazó el código');
    const tokens = await resp.json();

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(tokens.id_token, jwksDe(issuer), {
        issuer, audience: config.idpClientId, algorithms: ['RS256'],
      }));
    } catch {
      throw new ApiError(400, 'CODIGO_INVALIDO', 'id_token inválido');
    }
    if (claims.nonce !== nonce) throw new ApiError(400, 'NONCE_INVALIDO', 'El nonce del id_token no coincide');
    if (!claims.documento_identidad || !claims.sub) throw new ApiError(400, 'CODIGO_INVALIDO', 'id_token sin identidad');

    const ci = String(claims.documento_identidad);
    const esArbitro = config.arbitroCis.includes(ci) ? 1 : 0;
    const apellidos = [claims.primer_apellido, claims.segundo_apellido].filter(Boolean).join(' ');
    db.prepare(`
      INSERT INTO usuarios (sub, ci, nombres, apellidos, email, rol, es_arbitro, creado_en)
      VALUES (?,?,?,?,?, 'postulante', ?, ?)
      ON CONFLICT(sub) DO UPDATE SET nombres=excluded.nombres, apellidos=excluded.apellidos,
        email=excluded.email, es_arbitro=excluded.es_arbitro
    `).run(claims.sub, ci, claims.nombres ?? claims.name ?? ci, apellidos, claims.email ?? null, esArbitro, ahora());
    const usuario = db.prepare('SELECT * FROM usuarios WHERE sub = ?').get(claims.sub);
    auditar(db, { usuarioId: usuario.id, accion: 'LOGIN', entidad: 'usuario', entidadId: usuario.id, detalle: { sub: claims.sub } });
    res.json({ token: await emitirSesion(config, usuario.id), usuario: toUsuario(usuario) });
  }));

  r.get('/me', requiereSesion, (req, res) => res.json(toUsuario(req.usuario)));

  r.patch('/me', requiereSesion, asyncH(async (req, res) => {
    const { rol } = req.body ?? {};
    if (!ROLES.includes(rol)) throw new ApiError(400, 'ROL_INVALIDO', `rol debe ser uno de: ${ROLES.join(', ')}`);
    db.prepare('UPDATE usuarios SET rol = ? WHERE id = ?').run(rol, req.usuario.id);
    res.json(toUsuario(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id)));
  }));

  return r;
}
