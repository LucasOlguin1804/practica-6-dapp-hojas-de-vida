// Escenario 15: fallback de RPC. La primera URL está caída y la segunda responde (servidor JSON-RPC mínimo
// levantado en la propia prueba, sin nodo Hardhat). Las lecturas siguen funcionando y estadoRpc marca la caída.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { ethers } from 'ethers';
import { crearServicioCadena } from '../src/chain/servicio.js';
import { createApp } from '../src/app.js';
import { abrirDb } from '../src/db.js';
import { cargarConfig } from '../src/config.js';

const CAIDA = 'http://127.0.0.1:1'; // puerto 1: conexión rechazada
const MONTO = 123456789n;
const DIRECCION = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const ABI = ['function montoGarantia() view returns (uint256)'];

let servidor; let urlViva; let dirTmp; let peticiones;
before(async () => {
  peticiones = [];
  servidor = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (d) => { cuerpo += d; });
    req.on('end', () => {
      const responder = (m) => {
        peticiones.push(m.method);
        let result;
        switch (m.method) {
          case 'eth_chainId': result = '0x7a69'; break;
          case 'net_version': result = '31337'; break;
          case 'eth_blockNumber': result = '0x2a'; break;
          case 'eth_call': result = ethers.AbiCoder.defaultAbiCoder().encode(['uint256'], [MONTO]); break;
          case 'eth_getBlockByNumber': result = { number: '0x2a', hash: `0x${'11'.repeat(32)}`, timestamp: '0x1', transactions: [] }; break;
          default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `no soportado: ${m.method}` } };
        }
        return { jsonrpc: '2.0', id: m.id, result };
      };
      const msg = JSON.parse(cuerpo);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(Array.isArray(msg) ? msg.map(responder) : responder(msg)));
    });
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  urlViva = `http://127.0.0.1:${servidor.address().port}`;
  dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esc15-'));
  fs.writeFileSync(path.join(dirTmp, 'deployment.json'), JSON.stringify({ address: DIRECCION, abi: ABI, deployBlock: 1 }));
});
after(async () => {
  await new Promise((r) => { servidor.closeAllConnections?.(); servidor.close(r); });
  fs.rmSync(dirTmp, { recursive: true, force: true });
});

const configCon = (urls) => cargarConfig({
  DB_PATH: ':memory:', INDEXER_ENABLED: 'false', RPC_URLS: urls.join(','), CHAIN_ID: '31337',
  DEPLOYMENT_FILE: path.join(dirTmp, 'deployment.json'), SESSION_SECRET: 'secreto-de-prueba',
});
const silencio = { warn() {}, error() {}, log() {} };

test('escenario 15: con la primera URL caída, las lecturas siguen funcionando por la segunda', async () => {
  const chain = crearServicioCadena(configCon([CAIDA, urlViva]), silencio);
  try {
    assert.equal(await chain.provider.getBlockNumber(), 42, 'getBlockNumber vía FallbackProvider');
    assert.equal(await chain.contrato.montoGarantia(), MONTO, 'lectura de contrato vía FallbackProvider');
    assert.ok(peticiones.length > 0, 'la segunda URL atendió las lecturas');
  } finally { chain.destruir(); }
});

test('escenario 15: estadoRpc marca la URL caída y la viva', async () => {
  const chain = crearServicioCadena(configCon([CAIDA, urlViva]), silencio);
  try {
    const estado = await chain.estadoRpc();
    assert.equal(estado.length, 2);
    assert.equal(estado[0].url, CAIDA);
    assert.equal(estado[0].ok, false);
    assert.equal(estado[0].blockNumber, null);
    assert.ok(estado[0].error, 'trae el motivo de la caída');
    assert.equal(estado[1].url, urlViva);
    assert.equal(estado[1].ok, true);
    assert.equal(estado[1].blockNumber, 42);
  } finally { chain.destruir(); }
});

test('escenario 15: /api/salud refleja la caída de la primera URL y la base sigue ok', async () => {
  const config = configCon([CAIDA, urlViva]);
  const chain = crearServicioCadena(config, silencio);
  const app = createApp({ db: abrirDb(':memory:'), chain, config });
  try {
    const r = await request(app).get('/api/salud').expect(200);
    assert.equal(r.body.db, 'ok');
    assert.deepEqual(r.body.rpc.map((x) => x.ok), [false, true]);
    assert.equal(r.body.rpc[1].blockNumber, 42);
  } finally { chain.destruir(); }
});

test('escenario 15: si todas las URLs están caídas, estadoRpc las marca y la lectura falla', async () => {
  const chain = crearServicioCadena(configCon([CAIDA, 'http://127.0.0.1:2']), silencio);
  try {
    assert.deepEqual((await chain.estadoRpc()).map((x) => x.ok), [false, false]);
    await assert.rejects(chain.provider.getBlockNumber());
  } finally { chain.destruir(); }
});
