import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargarConfig } from '../src/config.js';

test('sin IDENTITY_SALT y CHAIN_ID != 31337 la configuracion falla', () => {
  assert.throws(() => cargarConfig({ DB_PATH: ':memory:', CHAIN_ID: '11155111' }), /IDENTITY_SALT/);
});

test('con IDENTITY_SALT se usa tal cual; en local sin sal se genera una aleatoria', () => {
  assert.equal(cargarConfig({ DB_PATH: ':memory:', CHAIN_ID: '11155111', IDENTITY_SALT: 'x' }).identitySalt, 'x');
  const a = cargarConfig({ DB_PATH: ':memory:' }).identitySalt;
  const b = cargarConfig({ DB_PATH: ':memory:' }).identitySalt;
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b);
});
