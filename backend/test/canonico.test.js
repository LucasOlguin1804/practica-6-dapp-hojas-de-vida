import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { canonicalizar, sha256Hex, hashCompetencias } from '../src/hv/canonico.js';

test('mismo objeto con claves en distinto orden -> mismo string y hash', () => {
  const a = { b: 1, a: { y: [1, 2, { z: 1, k: 2 }], x: 'hola' } };
  const b = { a: { x: 'hola', y: [1, 2, { k: 2, z: 1 }] }, b: 1 };
  assert.equal(canonicalizar(a), canonicalizar(b));
  assert.equal(sha256Hex(canonicalizar(a)), sha256Hex(canonicalizar(b)));
  assert.equal(canonicalizar(a), '{"a":{"x":"hola","y":[1,2,{"k":2,"z":1}]},"b":1}');
});

test('los arrays conservan su orden', () => {
  assert.notEqual(canonicalizar([1, 2]), canonicalizar([2, 1]));
});

test('strings en NFC', () => {
  assert.equal(canonicalizar('é'), canonicalizar('é'));
});

test('rechaza undefined, NaN, Infinity, funciones y bigint', () => {
  assert.throws(() => canonicalizar({ a: undefined }));
  assert.throws(() => canonicalizar(NaN));
  assert.throws(() => canonicalizar([Infinity]));
  assert.throws(() => canonicalizar({ f() {} }));
  assert.throws(() => canonicalizar(10n));
});

test('hash = 0x + sha256 del texto canónico (cabe en bytes32)', () => {
  const t = canonicalizar({ a: 1 });
  const h = sha256Hex(t);
  assert.match(h, /^0x[0-9a-f]{64}$/);
  assert.equal(h, '0x' + crypto.createHash('sha256').update(t).digest('hex'));
});

test('hashCompetencias ignora el orden de entrada', () => {
  assert.equal(hashCompetencias(['b', 'a']), hashCompetencias(['a', 'b']));
});
