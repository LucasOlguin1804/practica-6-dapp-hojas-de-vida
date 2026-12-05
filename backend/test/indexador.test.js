import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirDb } from '../src/db.js';
import { crearIndexador } from '../src/chain/indexador.js';

const A = '0x90f79bf6eb2c4f870365e785982e1f101e93b906';
const frag = (inputs) => ({ inputs: inputs.map((name) => ({ name })) });
const logDe = (n, tx, idx, eventName, inputs, args) =>
  ({ blockNumber: n, blockHash: `0xb${n}`, transactionHash: tx, index: idx, eventName, fragment: frag(inputs), args });

function montar(head) {
  const db = abrirDb(':memory:');
  const logs = [logDe(3, '0xaa', 0, 'HojaVidaRegistrada', ['id', 'postulante', 'hashDocumento'], [1n, A, '0xhash'])];
  const chain = {
    deployment: { address: '0xC0FFEE', deployBlock: 1 },
    contrato: {
      async queryFilter(_f, desde, hasta) { return logs.filter((l) => l.blockNumber >= desde && l.blockNumber <= hasta); },
      async obtenerHojaVida(id) {
        return { id, postulante: A, hashDocumento: '0xhash', version: 1n, estado: 0n, avalesValidos: 0n, contratante: '0x0000000000000000000000000000000000000000' };
      },
    },
    provider: {
      async getBlockNumber() { return head.n; },
      async getBlock(n) { return { hash: `0xb${n}` }; },
    },
  };
  return { db, chain, config: { confirmations: 2, indexerPollMs: 10 }, log: { warn() {}, error() {} } };
}
const q = (m, sql) => m.db.prepare(sql).get();

test('indexador: solo procesa con CONFIRMATIONS, es idempotente y vincula la HV', async () => {
  const head = { n: 4 }; // seguro = 2 -> el bloque 3 aún no está confirmado
  const m = montar(head);
  const u = m.db.prepare("INSERT INTO usuarios (sub, ci, nombres, wallet, creado_en) VALUES ('s','1','A',?, 'x')").run(A).lastInsertRowid;
  const hv = m.db.prepare("INSERT INTO hojas_vida (usuario_id, version_actual, creado_en, actualizado_en) VALUES (?,1,'x','x')").run(u).lastInsertRowid;
  m.db.prepare("INSERT INTO hv_versiones VALUES (?,1,'{}','0xhash','x')").run(hv);
  const idx = crearIndexador(m);

  await idx.vuelta();
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 0, 'sin confirmaciones suficientes no se indexa');

  head.n = 5; // seguro = 3
  await idx.vuelta();
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 1);
  assert.equal(q(m, `SELECT onchain_id FROM hojas_vida WHERE id = ${hv}`).onchain_id, 1);
  assert.equal(q(m, 'SELECT estado_nombre FROM hv_onchain WHERE onchain_id = 1').estado_nombre, 'Registrada');
  assert.equal(q(m, "SELECT valor FROM indexer_estado WHERE clave='cursor'").valor, '3');

  // Reprocesar el mismo rango (p. ej. tras reinicio con cursor atrasado): no duplica.
  m.db.exec("UPDATE indexer_estado SET valor='0' WHERE clave='cursor'; UPDATE indexer_estado SET valor='' WHERE clave='cursor_hash'");
  await idx.vuelta();
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 1, 'idempotente');
});

test('indexador: si el RPC falla lanza y no avanza el cursor', async () => {
  const m = montar({ n: 10 });
  const idx = crearIndexador(m);
  m.chain.contrato.queryFilter = async () => { throw new Error('rpc caído'); };
  await assert.rejects(idx.vuelta(), /rpc caído/);
  assert.equal(q(m, "SELECT valor FROM indexer_estado WHERE clave='cursor'").valor, '0', 'queda en deployBlock-1');
});

test('indexador: reorg detectado retrocede el cursor y reprocesa', async () => {
  const head = { n: 20 };
  const m = montar(head);
  const idx = crearIndexador(m);
  await idx.vuelta();
  assert.equal(q(m, "SELECT valor FROM indexer_estado WHERE clave='cursor'").valor, '18');
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 1);
  // Cambia el hash del bloque cursor (reorg): se rebobina 2*CONFIRMATIONS=4 bloques (a 14) y se reprocesa 15..18.
  m.chain.provider.getBlock = async (n) => ({ hash: n === 18 ? '0xotro' : `0xb${n}` });
  await idx.vuelta();
  assert.equal(q(m, "SELECT valor FROM indexer_estado WHERE clave='cursor'").valor, '18');
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 1);
});

test('indexador: nodo reiniciado (head < cursor) reinicia la proyeccion y deja aviso', async () => {
  const head = { n: 20 };
  const m = montar(head);
  const idx = crearIndexador(m);
  await idx.vuelta();
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 1);
  head.n = 2; // la cadena nueva es mas corta que el cursor (18)
  await idx.vuelta();
  assert.equal(q(m, 'SELECT COUNT(*) n FROM eventos_chain').n, 0);
  assert.equal(q(m, 'SELECT COUNT(*) n FROM hv_onchain').n, 0);
  assert.match(q(m, "SELECT valor FROM indexer_estado WHERE clave='aviso'").valor, /nodo reiniciado/);
});

test('indexador: guarda la garantía en custodia (depósito + avales) leída del contrato', async () => {
  const m = montar({ n: 10 });
  m.chain.contrato.obtenerHojaVida = async (id) => ({
    id, postulante: A, hashDocumento: '0xhash', version: 1n, estado: 3n, avalesValidos: 2n, deposito: 300000000000000000n,
    contratante: '0x0000000000000000000000000000000000000000',
  });
  m.chain.contrato.obtenerAvales = async () => [{ monto: 100000000000000000n }, { monto: 100000000000000000n }, { monto: 0n }];
  await crearIndexador(m).vuelta();
  assert.equal(q(m, 'SELECT garantia_wei g FROM hv_onchain WHERE onchain_id = 1').g, '500000000000000000');
});

test('db: la migración de garantia_wei es idempotente sobre una BD antigua', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  const ruta = path.join(dir, 'viejo.db');
  const viejo = new DatabaseSync(ruta);
  viejo.exec("CREATE TABLE hv_onchain (onchain_id INTEGER PRIMARY KEY, postulante TEXT NOT NULL, hash_documento TEXT NOT NULL, version INTEGER NOT NULL, estado INTEGER NOT NULL, estado_nombre TEXT NOT NULL, avales_validos INTEGER NOT NULL, contratante TEXT, bloque INTEGER NOT NULL); INSERT INTO hv_onchain VALUES (1,'0xa','0xh',1,3,'Certificada',0,NULL,1);");
  viejo.close();
  for (let i = 0; i < 2; i++) {
    const db = abrirDb(ruta);
    assert.equal(db.prepare('SELECT garantia_wei g FROM hv_onchain WHERE onchain_id = 1').get().g, '0');
    db.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
