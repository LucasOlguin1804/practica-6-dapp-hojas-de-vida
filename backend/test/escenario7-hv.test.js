import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import { crearEntorno, contenidoEjemplo } from './helpers.js';

let env;
let ana; let bruno; let hugo; let wBruno; let wAna;
before(async () => {
  env = await crearEntorno();
  ana = await env.login('1000001');
  bruno = await env.login('1000002');
  hugo = await env.login('1000008');
  wAna = ethers.Wallet.createRandom();
  wBruno = ethers.Wallet.createRandom();
  assert.equal((await env.vincularWallet(ana, wAna)).status, 200);
  assert.equal((await env.vincularWallet(bruno, wBruno)).status, 200);
});
after(async () => { await env.cerrar(); });

const sha = (t) => '0x' + crypto.createHash('sha256').update(t, 'utf8').digest('hex');
const crearHv = async (extra) => (await env.api().post('/api/hv').set(ana.auth).send({ contenido: contenidoEjemplo(extra) }).expect(201)).body;

test('contenido inválido -> 400 CONTENIDO_INVALIDO', async () => {
  await env.api().post('/api/hv').set(ana.auth).send({ contenido: { nombres: '', profesion: 'x', experiencia: [], educacion: [], competencias: [] } }).expect(400);
  const r = await env.api().post('/api/hv').set(ana.auth).send({ contenido: { nombres: 'A', profesion: 'B' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'CONTENIDO_INVALIDO');
});

test('escenario 7: versionado, declaración vigente/no vigente y canónico', async () => {
  const c1 = await crearHv();
  const id = c1.id;
  assert.equal(c1.versionActual, 1);
  assert.match(c1.hashActual, /^0x[0-9a-f]{64}$/);
  assert.equal(c1.versiones.length, 1);
  const hash1 = c1.hashActual;

  const inv = await env.api().post(`/api/hv/${id}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  assert.equal(inv.body.garanteWallet, wBruno.address.toLowerCase());
  const antes = await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['SQL'] });
  assert.equal(antes.status, 409);
  assert.equal(antes.body.error, 'HV_NO_PUBLICADA');
  env.publicarSimulado(id, 1);
  const prep = await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['SQL', 'Node.js'] }).expect(200);
  assert.equal(prep.body.hashDocumento, hash1);
  assert.match(prep.body.mensaje, new RegExp(`^Declaro que avalo las competencias Node\\.js, SQL de la hoja de vida ${id} con hash ${hash1}\\. hashCompetencias: ${prep.body.hashCompetencias}$`));
  const dec = await env.api().post(`/api/hv/${id}/declaraciones`).set(bruno.auth)
    .send({ competencias: ['SQL', 'Node.js'], firma: await wBruno.signMessage(prep.body.mensaje) }).expect(201);
  assert.equal(dec.body.version, 1);

  let det = await env.api().get(`/api/hv/${id}`).set(ana.auth).expect(200);
  assert.equal(det.body.declaraciones.length, 1);
  assert.equal(det.body.declaraciones[0].vigente, true);
  assert.equal(det.body.declaraciones[0].garante, wBruno.address.toLowerCase());

  const igual = await env.api().put(`/api/hv/${id}`).set(ana.auth).send({ contenido: contenidoEjemplo() }).expect(200);
  assert.equal(igual.body.versionActual, 1, 'contenido idéntico no crea versión');

  const c2 = await env.api().put(`/api/hv/${id}`).set(ana.auth).send({ contenido: contenidoEjemplo({ resumen: 'Resumen modificado' }) }).expect(200);
  assert.equal(c2.body.versionActual, 2);
  assert.notEqual(c2.body.hashActual, hash1);
  assert.deepEqual(c2.body.versiones.map((v) => v.version), [1, 2]);
  assert.equal(c2.body.versiones[0].hash, hash1);

  det = await env.api().get(`/api/hv/${id}`).set(ana.auth).expect(200);
  assert.equal(det.body.declaraciones[0].version, 1);
  assert.equal(det.body.declaraciones[0].vigente, false);
  // Aunque hay v2 como borrador, preparar sigue usando la versión publicada en cadena (v1).
  const prep2 = await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['SQL'] }).expect(200);
  assert.equal(prep2.body.hashDocumento, hash1);

  const k1 = await env.api().get(`/api/hv/${id}/canonico?version=1`).set(ana.auth).expect(200);
  assert.match(k1.headers['content-type'], /text\/plain/);
  assert.equal(sha(k1.text), hash1);
  const k2 = await env.api().get(`/api/hv/${id}/canonico`).set(ana.auth).expect(200);
  assert.equal(sha(k2.text), c2.body.hashActual);
  await env.api().get(`/api/hv/${id}/canonico?version=9`).set(ana.auth).expect(404);

  const mala = await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['Cocina'] });
  assert.equal(mala.status, 400);
  assert.equal(mala.body.error, 'COMPETENCIA_INVALIDA');

  const acc = env.db.prepare("SELECT accion FROM auditoria WHERE entidad='hv' AND entidad_id=? ORDER BY id").all(String(id)).map((a) => a.accion);
  assert.deepEqual(acc, ['HV_CREADA', 'INVITACION', 'DECLARACION', 'HV_VERSION']);
});

test('control de acceso, notificaciones y sin CI expuesto', async () => {
  const id = (await crearHv()).id;
  await env.api().get(`/api/hv/${id}`).set(hugo.auth).expect(403);
  await env.api().get(`/api/hv/${id}`).expect(401);
  await env.api().put(`/api/hv/${id}`).set(bruno.auth).send({ contenido: contenidoEjemplo() }).expect(403);
  await env.api().get('/api/hv/9999').set(ana.auth).expect(404);
  await env.api().post(`/api/hv/${id}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  const det = await env.api().get(`/api/hv/${id}`).set(bruno.auth).expect(200);
  assert.ok(!JSON.stringify(det.body).includes('1000001'), 'no debe exponer el CI del postulante');
  const lista = await env.api().get('/api/invitaciones').set(bruno.auth).expect(200);
  assert.ok(lista.body.some((i) => i.hvId === id));
  assert.ok(!JSON.stringify(lista.body).includes('1000001'));
  const noti = await env.api().get('/api/notificaciones').set(bruno.auth).expect(200);
  const n = noti.body.find((x) => x.tipo === 'INVITACION' && x.datos.hvId === id);
  assert.ok(n);
  assert.equal(n.leida, false);
  await env.api().post(`/api/notificaciones/${n.id}/leida`).set(bruno.auth).expect(200);
  await env.api().post(`/api/notificaciones/${n.id}/leida`).set(ana.auth).expect(404);
  const mias = await env.api().get('/api/hv/mias').set(ana.auth).expect(200);
  assert.ok(mias.body.length >= 1);
});

test('invitaciones: GARANTE_INVALIDO, GARANTE_SIN_WALLET, YA_INVITADO, MAX_INVITADOS', async () => {
  const id = (await crearHv()).id;
  const inv = (ci) => env.api().post(`/api/hv/${id}/invitaciones`).set(ana.auth).send({ ciGarante: ci });
  assert.equal((await inv('1000001')).body.error, 'GARANTE_INVALIDO');
  assert.equal((await inv('1000008')).body.error, 'GARANTE_SIN_WALLET'); // Hugo sin wallet
  assert.equal((await inv('5555555')).body.error, 'GARANTE_SIN_WALLET'); // inexistente
  assert.equal((await inv('1000002')).status, 201);
  assert.equal((await inv('1000002')).body.error, 'YA_INVITADO');
  for (const ci of ['1000003', '1000004', '1000005', '1000007', '1000006']) {
    const u = await env.login(ci);
    assert.equal((await env.vincularWallet(u, ethers.Wallet.createRandom())).status, 200);
  }
  for (const ci of ['1000003', '1000004', '1000005', '1000007']) assert.equal((await inv(ci)).status, 201);
  const r = await inv('1000006'); // sexta invitación
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'MAX_INVITADOS');
});

test('declaración con firma de otra billetera -> FIRMA_INVALIDA; no invitado -> 403', async () => {
  const id = (await crearHv()).id;
  await env.api().post(`/api/hv/${id}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  env.publicarSimulado(id, 1);
  const prep = (await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['SQL'] })).body;
  const otra = ethers.Wallet.createRandom();
  const r = await env.api().post(`/api/hv/${id}/declaraciones`).set(bruno.auth).send({ competencias: ['SQL'], firma: await otra.signMessage(prep.mensaje) });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'FIRMA_INVALIDA');
  await env.api().post(`/api/hv/${id}/declaraciones/preparar`).set(hugo.auth).send({ competencias: ['SQL'] }).expect(403);
});

test('buscador solo lista HV en cadena y filtra; usuarios con wallet ven HV en cadena', async () => {
  const hvB = await crearHv();
  const id = hvB.id;
  let r = await env.api().get('/api/buscar').set(bruno.auth).expect(200);
  assert.ok(!r.body.some((h) => h.hvId === id), 'sin onchain_id no aparece');
  // Simula lo que haría el indexador
  env.db.prepare('UPDATE hojas_vida SET onchain_id = 77 WHERE id = ?').run(id);
  env.db.prepare("INSERT INTO hv_onchain (onchain_id, postulante, hash_documento, version, estado, estado_nombre, avales_validos, contratante, bloque) VALUES (77, ?, ?, 1, 3, 'Certificada', 2, NULL, 10)").run(wAna.address.toLowerCase(), hvB.hashActual);
  r = await env.api().get('/api/buscar').set(bruno.auth).expect(200);
  const h = r.body.find((x) => x.hvId === id);
  assert.ok(h);
  assert.equal(h.estado, 'Certificada');
  assert.equal(h.onchainId, 77);
  assert.equal(h.postulanteWallet, wAna.address.toLowerCase());
  const esta = async (qs) => (await env.api().get(`/api/buscar?${qs}`).set(bruno.auth).expect(200)).body.some((x) => x.hvId === id);
  assert.equal(await esta('competencia=solid'), true);
  assert.equal(await esta('competencia=cocina'), false);
  assert.equal(await esta('q=ingeniera'), true);
  assert.equal(await esta('estado=Contratada'), false);
  await env.api().get('/api/buscar?estado=Inventado').set(bruno.auth).expect(400);
  await env.api().get(`/api/hv/${id}`).set(bruno.auth).expect(200); // Bruno tiene wallet
  await env.api().get(`/api/hv/${id}`).set(hugo.auth).expect(403); // Hugo no
  const aud = await env.api().get('/api/auditoria/77').set(bruno.auth).expect(200);
  assert.ok(Array.isArray(aud.body.eventos) && aud.body.acciones.some((a) => a.accion === 'HV_CREADA'));
  assert.ok(!JSON.stringify(aud.body).includes('1000001'));
  await env.api().get('/api/controversias').set(bruno.auth).expect(403);
  const arb = await env.login('1000006');
  await env.api().get('/api/controversias').set(arb.auth).expect(200);
});

test('GET /api/config sin deployment -> 200 con contractAddress null y abi []; GET /api/salud', async () => {
  const c = await env.api().get('/api/config').expect(200);
  assert.equal(c.body.contractAddress, null);
  assert.deepEqual(c.body.abi, []);
  assert.equal(c.body.chainId, 31337);
  assert.equal(c.body.devWallet, true);
  assert.equal(c.body.idp.clientId, 'dapp-hojas-vida');
  const s = await env.api().get('/api/salud').expect(200);
  assert.equal(s.body.db, 'ok');
  assert.equal(s.body.indexer.confirmaciones, 2);
});
