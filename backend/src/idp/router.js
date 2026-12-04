// IdP simulado de Ciudadanía Digital (OIDC Authorization Code + PKCE).
// Aislado: no recibe ni usa la BD del backend; solo lee `config` (valores del cliente registrado
// e issuer, este último de forma perezosa para poder apuntar a un puerto efímero en pruebas).
import express from 'express';
import crypto from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import usuarios from './usuarios.json' with { type: 'json' };

const TTL_CODE_MS = 60_000;
const TTL_ID_TOKEN_S = 600;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const igual = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb);
};

const s256 = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

function pagina(titulo, cuerpo) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:system-ui,sans-serif;background:#eef2f7;margin:0;display:flex;justify-content:center;padding:2rem}
 .caja{background:#fff;max-width:26rem;width:100%;padding:1.5rem 2rem;border-radius:8px;box-shadow:0 2px 10px #0002}
 h1{font-size:1.3rem;margin-top:0;color:#12355b}
 .aviso{background:#fff3cd;border:1px solid #e0c36a;padding:.6rem .8rem;border-radius:6px;font-size:.85rem;margin-bottom:1rem}
 label{display:block;margin:.6rem 0 .2rem;font-size:.9rem}
 input[type=text],input[type=password]{width:100%;padding:.5rem;box-sizing:border-box}
 button{margin-top:1rem;width:100%;padding:.6rem;background:#12355b;color:#fff;border:0;border-radius:6px;cursor:pointer}
 .error{color:#a40000;margin:.6rem 0}
</style></head><body><div class="caja">${cuerpo}</div></body></html>`;
}

const AVISO = `<div class="aviso"><strong>Simulador académico.</strong> Esto NO es el servicio real de Ciudadanía Digital (AGETIC). No ingrese credenciales reales.</div>`;

const CAMPOS = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'nonce', 'code_challenge', 'code_challenge_method'];

export function crearIdpRouter(config) {
  const router = express.Router();
  router.use(express.urlencoded({ extended: false }));

  const kid = crypto.randomBytes(8).toString('hex');
  const clavesP = generateKeyPair('RS256', { extractable: true });
  const jwkP = clavesP.then(async ({ publicKey }) => ({ ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' }));
  clavesP.catch(() => {});

  const codes = new Map(); // code -> datos
  const accessTokens = new Map(); // token -> {sub, exp}

  const issuer = () => config.idpIssuer;
  const claimsDe = (u) => ({
    sub: `cd-${u.ci}`,
    name: `${u.nombres} ${u.primer_apellido} ${u.segundo_apellido}`.trim(),
    documento_identidad: u.ci,
    nombres: u.nombres,
    primer_apellido: u.primer_apellido,
    segundo_apellido: u.segundo_apellido,
    fecha_nacimiento: u.fecha_nacimiento,
    email: u.email,
  });

  const limpiar = () => {
    const t = Date.now();
    for (const [k, v] of codes) if (v.exp < t) codes.delete(k);
    for (const [k, v] of accessTokens) if (v.exp < t) accessTokens.delete(k);
  };

  // Valida los parámetros de /authorize. Devuelve mensaje de error o null.
  const validarParametros = (p) => {
    if (p.client_id !== config.idpClientId) return ['unauthorized_client', 'client_id no registrado'];
    if (p.redirect_uri !== config.idpRedirectUri) return ['invalid_request', 'redirect_uri no registrada para este cliente'];
    if (p.response_type !== 'code') return ['invalid_request', 'response_type debe ser "code"'];
    if (!p.code_challenge || p.code_challenge_method !== 'S256') return ['invalid_request', 'Se requiere PKCE con code_challenge_method=S256'];
    return null;
  };

  const formulario = (p, error) => {
    const ocultos = CAMPOS.map((k) => `<input type="hidden" name="${k}" value="${esc(p[k])}">`).join('');
    return pagina('Ciudadanía Digital (simulado)', `
      <h1>Ciudadanía Digital (simulado)</h1>${AVISO}
      <p>La aplicación <strong>${esc(p.client_id)}</strong> solicita acceso a su identidad.</p>
      ${error ? `<div class="error">${esc(error)}</div>` : ''}
      <form method="post" action="${esc(issuer())}/authorize">
        ${ocultos}
        <label for="ci">Cédula de identidad (CI)</label><input id="ci" name="ci" type="text" autocomplete="username" required>
        <label for="password">Contraseña</label><input id="password" name="password" type="password" autocomplete="current-password" required>
        <button type="submit">Ingresar</button>
      </form>`);
  };

  const paginaError = (res, codigo, desc) =>
    res.status(400).type('html').send(pagina('Error - Ciudadanía Digital (simulado)', `
      <h1>Ciudadanía Digital (simulado)</h1>${AVISO}
      <div class="error"><strong>${esc(codigo)}</strong>: ${esc(desc)}</div>`));

  router.get('/.well-known/openid-configuration', (_req, res) => {
    const i = issuer();
    res.json({
      issuer: i,
      authorization_endpoint: `${i}/authorize`,
      token_endpoint: `${i}/token`,
      userinfo_endpoint: `${i}/userinfo`,
      jwks_uri: `${i}/jwks`,
      scopes_supported: ['openid', 'profile'],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      subject_types_supported: ['public'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
      id_token_signing_alg_values_supported: ['RS256'],
    });
  });

  router.get('/jwks', async (_req, res, next) => {
    try { res.json({ keys: [await jwkP] }); } catch (e) { next(e); }
  });

  router.get('/authorize', (req, res) => {
    const p = Object.fromEntries(CAMPOS.map((k) => [k, typeof req.query[k] === 'string' ? req.query[k] : '']));
    const err = validarParametros(p);
    if (err) return paginaError(res, err[0], err[1]); // nunca redirige a URIs no registradas
    res.type('html').send(formulario(p));
  });

  router.post('/authorize', (req, res) => {
    const p = Object.fromEntries(CAMPOS.map((k) => [k, typeof req.body?.[k] === 'string' ? req.body[k] : '']));
    const err = validarParametros(p);
    if (err) return paginaError(res, err[0], err[1]);
    const ci = String(req.body.ci ?? '').trim();
    const u = usuarios.find((x) => x.ci === ci);
    if (!u || !igual(u.password, req.body.password)) {
      return res.status(401).type('html').send(formulario(p, 'Cédula o contraseña incorrectas'));
    }
    limpiar();
    const code = crypto.randomBytes(24).toString('base64url');
    codes.set(code, {
      client_id: p.client_id, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge,
      nonce: p.nonce, sub: `cd-${u.ci}`, ci: u.ci, exp: Date.now() + TTL_CODE_MS,
    });
    const url = new URL(p.redirect_uri);
    url.searchParams.set('code', code);
    if (p.state) url.searchParams.set('state', p.state);
    res.redirect(302, url.toString());
  });

  router.post('/token', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
      let clientId = req.body?.client_id;
      let clientSecret = req.body?.client_secret;
      const basic = /^Basic (.+)$/i.exec(req.headers.authorization || '');
      if (basic && !clientSecret) {
        const [a, ...b] = Buffer.from(basic[1], 'base64').toString('utf8').split(':');
        clientId = clientId || decodeURIComponent(a);
        clientSecret = decodeURIComponent(b.join(':'));
      }
      if (clientId !== config.idpClientId || !igual(clientSecret, config.idpClientSecret)) {
        return res.status(401).json({ error: 'invalid_client', error_description: 'Credenciales de cliente inválidas' });
      }
      if (req.body?.grant_type !== 'authorization_code') {
        return res.status(400).json({ error: 'unsupported_grant_type' });
      }
      const code = String(req.body.code ?? '');
      const reg = codes.get(code);
      codes.delete(code); // un solo uso, incluso si la validación falla
      const invalido = (d) => res.status(400).json({ error: 'invalid_grant', error_description: d });
      if (!reg) return invalido('code inválido, expirado o ya utilizado');
      if (reg.exp < Date.now()) return invalido('code expirado');
      if (reg.client_id !== clientId) return invalido('code emitido a otro cliente');
      if (reg.redirect_uri !== req.body.redirect_uri) return invalido('redirect_uri no coincide');
      const verifier = String(req.body.code_verifier ?? '');
      if (!verifier || !igual(s256(verifier), reg.code_challenge)) return invalido('code_verifier no coincide con code_challenge');

      const u = usuarios.find((x) => x.ci === reg.ci);
      const { privateKey } = await clavesP;
      const idToken = await new SignJWT({ ...claimsDe(u), ...(reg.nonce ? { nonce: reg.nonce } : {}) })
        .setProtectedHeader({ alg: 'RS256', kid, typ: 'JWT' })
        .setIssuer(issuer())
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime(`${TTL_ID_TOKEN_S}s`)
        .sign(privateKey);
      const accessToken = crypto.randomBytes(32).toString('base64url');
      accessTokens.set(accessToken, { sub: reg.sub, ci: reg.ci, exp: Date.now() + TTL_ID_TOKEN_S * 1000 });
      res.json({ access_token: accessToken, id_token: idToken, token_type: 'Bearer', expires_in: TTL_ID_TOKEN_S });
    } catch (e) { next(e); }
  });

  router.get('/userinfo', (req, res) => {
    const m = /^Bearer (.+)$/i.exec(req.headers.authorization || '');
    const t = m && accessTokens.get(m[1]);
    if (!t || t.exp < Date.now()) {
      return res.status(401).set('WWW-Authenticate', 'Bearer error="invalid_token"').json({ error: 'invalid_token' });
    }
    const u = usuarios.find((x) => x.ci === t.ci);
    res.json({ iss: issuer(), aud: config.idpClientId, ...claimsDe(u) });
  });

  return router;
}
