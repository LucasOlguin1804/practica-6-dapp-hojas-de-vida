import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { crearEntorno } from './helpers.js';
import { calcularIdentidadHash } from '../src/wallet/router.js';

let env;
before(async () => { env = await crearEntorno(); });
after(async () => { await env.cerrar(); });

async function pedirNonce(u, address) {
  return (await env.api().post('/api/wallet/nonce').set(u.auth).send({ address }).expect(200)).body;
}
const vincular = (u, address, firma) => env.api().post('/api/wallet/vincular').set(u.auth).send({ address, firma });
const walletDe = (id) => env.db.prepare('SELECT wallet FROM usuarios WHERE id = ?').get(id).wallet;

test('billetera ajena: firma hecha por otra clave -> 400 FIRMA_INVALIDA y no se vincula', async () => {
  const u = await env.login('1000008');
  const objetivo = ethers.Wallet.createRandom();
  const atacante = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, objetivo.address);
  const r = await vincular(u, objetivo.address, await atacante.signMessage(n.mensaje));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'FIRMA_INVALIDA');
  assert.equal(walletDe(u.usuario.id), null);
  assert.equal(env.chain.llamadas.length, 0);
  const aud = env.db.prepare("SELECT detalle_json FROM auditoria WHERE accion='WALLET_RECHAZADA' AND usuario_id=?").get(u.usuario.id);
  assert.match(aud.detalle_json, /FIRMA_INVALIDA/);
});

test('firma con formato roto -> 400 FIRMA_INVALIDA', async () => {
  const u = await env.login('1000008');
  const w = ethers.Wallet.createRandom();
  await pedirNonce(u, w.address);
  const r = await vincular(u, w.address, '0x1234');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'FIRMA_INVALIDA');
});

test('wallet ya vinculada a otro usuario (aunque firme bien) -> 409 WALLET_YA_VINCULADA', async () => {
  const a = await env.login('1000001');
  const b = await env.login('1000002');
  const w = ethers.Wallet.createRandom();
  const na = await pedirNonce(a, w.address);
  assert.equal((await vincular(a, w.address, await w.signMessage(na.mensaje))).status, 200);
  const nb = await pedirNonce(b, w.address);
  const r = await vincular(b, w.address, await w.signMessage(nb.mensaje));
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'WALLET_YA_VINCULADA');
  assert.equal(walletDe(b.usuario.id), null);
});

test('usuario que ya tiene wallet intenta otra -> 409 USUARIO_YA_TIENE_WALLET', async () => {
  const a = await env.login('1000001'); // ya vinculó en el test anterior
  const otra = ethers.Wallet.createRandom();
  const n = await pedirNonce(a, otra.address);
  const r = await vincular(a, otra.address, await otra.signMessage(n.mensaje));
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'USUARIO_YA_TIENE_WALLET');
});

test('nonce reutilizado -> 400 NONCE_INVALIDO', async () => {
  const u = await env.login('1000003');
  const w = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, w.address);
  const firma = await w.signMessage(n.mensaje);
  assert.equal((await vincular(u, w.address, firma)).status, 200);
  const r = await vincular(u, w.address, firma);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NONCE_INVALIDO');
});

test('nonce expirado -> 400 NONCE_INVALIDO', async () => {
  const u = await env.login('1000004');
  const w = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, w.address);
  env.db.prepare('UPDATE nonces_wallet SET expira = ? WHERE nonce = ?').run(Date.now() - 1000, n.nonce);
  const r = await vincular(u, w.address, await w.signMessage(n.mensaje));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NONCE_INVALIDO');
  assert.equal(walletDe(u.usuario.id), null);
});

test('vincular sin pedir nonce para esa dirección -> 400 NONCE_INVALIDO', async () => {
  const u = await env.login('1000004');
  const w = ethers.Wallet.createRandom();
  const r = await vincular(u, w.address, await w.signMessage('cualquiera'));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NONCE_INVALIDO');
});

test('cadena caída -> 503 CHAIN_NO_DISPONIBLE y la wallet NO queda vinculada; luego se puede reintentar', async () => {
  const u = await env.login('1000005');
  const w = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, w.address);
  const firma = await w.signMessage(n.mensaje);
  env.chain.fallar = new Error('RPC caído');
  const r = await vincular(u, w.address, firma);
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'CHAIN_NO_DISPONIBLE');
  const fila = env.db.prepare('SELECT wallet, identidad_hash, wallet_vinculada_en FROM usuarios WHERE id = ?').get(u.usuario.id);
  assert.equal(fila.wallet, null);
  assert.equal(fila.identidad_hash, null);
  assert.equal(fila.wallet_vinculada_en, null);
  env.chain.fallar = null;
  assert.equal((await vincular(u, w.address, firma)).status, 200);
});

test('revert WalletYaRegistrada con la misma identidad ya en cadena -> exito idempotente', async () => {
  const u = await env.login('1000008');
  const w = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, w.address);
  env.chain.identidades[w.address.toLowerCase()] = calcularIdentidadHash(env.config.identitySalt, '1000008');
  env.chain.fallar = Object.assign(new Error('execution reverted'), { revert: { name: 'WalletYaRegistrada' } });
  const r = await vincular(u, w.address, await w.signMessage(n.mensaje));
  env.chain.fallar = null;
  assert.equal(r.status, 200);
  assert.equal(r.body.wallet, w.address.toLowerCase());
});

test('revert WalletYaRegistrada en cadena -> 409 WALLET_YA_VINCULADA y se revierte la BD', async () => {
  const u = await env.login('1000007');
  const w = ethers.Wallet.createRandom();
  const n = await pedirNonce(u, w.address);
  env.chain.fallar = Object.assign(new Error('execution reverted'), { revert: { name: 'WalletYaRegistrada' } });
  const r = await vincular(u, w.address, await w.signMessage(n.mensaje));
  env.chain.fallar = null;
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'WALLET_YA_VINCULADA');
  assert.equal(walletDe(u.usuario.id), null);
});
