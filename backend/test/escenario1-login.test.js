import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import { crearEntorno, pkce } from './helpers.js';
import { calcularIdentidadHash } from '../src/wallet/router.js';

let env;
before(async () => { env = await crearEntorno(); });
after(async () => { await env.cerrar(); });

const intentar = (p, extra = {}) => env.api().post('/idp/authorize').type('form').send({ ...env.params(p), ci: '1000001', password: 'demo123', ...extra });
const nuevoPkce = () => ({ ...pkce(), nonce: crypto.randomBytes(8).toString('hex') });
const codeDe = (r) => new URL(r.headers.location).searchParams.get('code');

test('discovery y jwks del IdP', async () => {
  const d = await env.api().get('/idp/.well-known/openid-configuration').expect(200);
  assert.equal(d.body.issuer, env.config.idpIssuer);
  assert.deepEqual(d.body.code_challenge_methods_supported, ['S256']);
  const j = await env.api().get('/idp/jwks').expect(200);
  assert.equal(j.body.keys[0].alg, 'RS256');
  assert.equal(j.body.keys[0].d, undefined, 'no debe publicar la clave privada');
});

test('GET /idp/authorize devuelve el formulario con aviso de simulador', async () => {
  const r = await env.api().get('/idp/authorize').query(env.params(nuevoPkce())).expect(200);
  assert.match(r.text, /Ciudadanía Digital \(simulado\)/);
  assert.match(r.text, /Simulador académico/);
  assert.match(r.text, /<form/);
});

test('flujo completo: authorize -> 302 con code y state -> callback -> /api/me', async () => {
  const p = nuevoPkce();
  const r = await intentar(p).expect(302);
  const loc = new URL(r.headers.location);
  assert.equal(`${loc.origin}${loc.pathname}`, env.config.idpRedirectUri);
  assert.equal(loc.searchParams.get('state'), 'st123');
  const code = loc.searchParams.get('code');
  assert.ok(code);
  const cb = await env.api().post('/api/auth/callback').send({ code, code_verifier: p.verifier, nonce: p.nonce }).expect(200);
  assert.ok(cb.body.token);
  assert.equal(cb.body.usuario.ci, '1000001');
  assert.equal(cb.body.usuario.rol, 'postulante');
  assert.equal(cb.body.usuario.esArbitro, false);
  assert.equal(cb.body.usuario.wallet, null);
  const me = await env.api().get('/api/me').set('Authorization', `Bearer ${cb.body.token}`).expect(200);
  assert.equal(me.body.ci, '1000001');
  assert.equal(me.body.id, cb.body.usuario.id);
  assert.ok(env.db.prepare("SELECT COUNT(*) n FROM auditoria WHERE accion='LOGIN'").get().n >= 1);
});

test('reusar el mismo code -> error', async () => {
  const p = nuevoPkce();
  const code = codeDe(await intentar(p).expect(302));
  await env.api().post('/api/auth/callback').send({ code, code_verifier: p.verifier, nonce: p.nonce }).expect(200);
  const r = await env.api().post('/api/auth/callback').send({ code, code_verifier: p.verifier, nonce: p.nonce });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'CODIGO_INVALIDO');
});

test('code_verifier incorrecto -> error', async () => {
  const p = nuevoPkce();
  const code = codeDe(await intentar(p).expect(302));
  const r = await env.api().post('/api/auth/callback').send({ code, code_verifier: pkce().verifier, nonce: p.nonce });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'CODIGO_INVALIDO');
});

test('nonce distinto -> NONCE_INVALIDO', async () => {
  const p = nuevoPkce();
  const code = codeDe(await intentar(p).expect(302));
  const r = await env.api().post('/api/auth/callback').send({ code, code_verifier: p.verifier, nonce: 'otro' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NONCE_INVALIDO');
});

test('contraseña incorrecta -> sin redirect ni code', async () => {
  const r = await intentar(nuevoPkce(), { password: 'mala' });
  assert.equal(r.status, 401);
  assert.equal(r.headers.location, undefined);
  assert.match(r.text, /incorrectas/);
});

test('redirect_uri no registrada -> rechazada sin redirigir (GET y POST)', async () => {
  const p = nuevoPkce();
  const g = await env.api().get('/idp/authorize').query(env.params(p, { redirect_uri: 'http://evil.example/cb' }));
  assert.equal(g.status, 400);
  assert.equal(g.headers.location, undefined);
  assert.match(g.text, /invalid_request/);
  const po = await intentar(p, { redirect_uri: 'http://evil.example/cb' });
  assert.equal(po.status, 400);
  assert.equal(po.headers.location, undefined);
});

test('client_id desconocido -> unauthorized_client', async () => {
  const r = await env.api().get('/idp/authorize').query(env.params(nuevoPkce(), { client_id: 'otro' }));
  assert.equal(r.status, 400);
  assert.match(r.text, /unauthorized_client/);
});

test('/idp/token rechaza client_secret incorrecto (invalid_client)', async () => {
  const r = await env.api().post('/idp/token').type('form').send({ grant_type: 'authorization_code', client_id: env.config.idpClientId, client_secret: 'x', code: 'c' });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'invalid_client');
});

test('/api/me sin token o con token inválido -> 401', async () => {
  await env.api().get('/api/me').expect(401);
  await env.api().get('/api/me').set('Authorization', 'Bearer basura').expect(401);
});

test('árbitro por ARBITRO_CIS y PATCH /api/me de rol', async () => {
  const arb = await env.login('1000006');
  assert.equal(arb.usuario.esArbitro, true);
  const ana = await env.login('1000001');
  const r = await env.api().patch('/api/me').set(ana.auth).send({ rol: 'garante' }).expect(200);
  assert.equal(r.body.rol, 'garante');
  await env.api().patch('/api/me').set(ana.auth).send({ rol: 'arbitro' }).expect(400);
});

test('vincular wallet con firma válida: wallet en minúsculas, registrarIdentidad una vez con identidadHash correcto', async () => {
  const u = await env.login('1000002');
  const w = ethers.Wallet.createRandom();
  const n = await env.api().post('/api/wallet/nonce').set(u.auth).send({ address: w.address }).expect(200);
  assert.match(n.body.mensaje, new RegExp(`^Vincular billetera a DApp Hojas de Vida\\nUsuario: ${u.usuario.id}\\nBilletera: ${w.address.toLowerCase()}\\nNonce: ${n.body.nonce}\\nEmitido: \\d{4}-`));
  const firma = await w.signMessage(n.body.mensaje);
  const antes = env.chain.llamadas.length;
  const r = await env.api().post('/api/wallet/vincular').set(u.auth).send({ address: w.address, firma }).expect(200);
  assert.equal(r.body.wallet, w.address.toLowerCase());
  assert.ok(r.body.walletVinculadaEn);
  assert.equal(env.chain.llamadas.length, antes + 1);
  const ll = env.chain.llamadas.at(-1);
  assert.equal(ll.wallet, w.address.toLowerCase());
  assert.equal(ll.identidadHash, calcularIdentidadHash(env.config.identitySalt, '1000002'));
  assert.equal(ll.identidadHash, `0x${crypto.createHmac('sha256', env.config.identitySalt).update('1000002').digest('hex')}`);
  assert.match(ll.identidadHash, /^0x[0-9a-f]{64}$/);
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM auditoria WHERE accion='WALLET_VINCULADA' AND usuario_id=?").get(u.usuario.id).n, 1);
});

test('wallet/nonce con dirección inválida -> 400; sin sesión -> 401', async () => {
  const u = await env.login('1000003');
  await env.api().post('/api/wallet/nonce').set(u.auth).send({ address: '0x123' }).expect(400);
  await env.api().post('/api/wallet/nonce').send({ address: ethers.Wallet.createRandom().address }).expect(401);
});
