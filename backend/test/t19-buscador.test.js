import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { crearEntorno, contenidoCompleto } from './helpers.js';
import { aniosExperiencia } from '../src/hv/servicio.js';

let env; let ana; let bruno; let carla; let elena; let wBruno;
let A; let B; let C; // { hvId, oid }
const ETH = (n) => ethers.parseEther(String(n)).toString();

let tx = 0;
const evento = (oid, nombre, args) => env.db.prepare(
  'INSERT INTO eventos_chain (block_number, block_hash, tx_hash, log_index, nombre, hv_onchain_id, args_json) VALUES (?,?,?,?,?,?,?)',
).run(10 + tx, '0xb', `0xtx${tx++}`, 0, nombre, oid, JSON.stringify(args));

before(async () => {
  env = await crearEntorno();
  ana = await env.login('1000001');
  bruno = await env.login('1000002');
  carla = await env.login('1000003');
  elena = await env.login('1000005');
  wBruno = ethers.Wallet.createRandom();
  await env.vincularWallet(ana, ethers.Wallet.createRandom());
  await env.vincularWallet(bruno, wBruno);
  await env.vincularWallet(carla, ethers.Wallet.createRandom());

  const crear = async (u, extra) => {
    const hv = (await env.api().post('/api/hv').set(u.auth).send({ contenido: contenidoCompleto(extra) }).expect(201)).body;
    const oid = env.publicarSimulado(hv.id, 1);
    return { hvId: hv.id, oid, hash: hv.hashActual };
  };
  A = await crear(ana, {
    nombres: 'Ana Alfa', profesion: 'Ingeniera de Sistemas', especialidad: 'Blockchain',
    conocimientosTecnicos: ['Solidity', 'React'],
    certificaciones: [{ nombre: 'C1', institucion: 'I', anio: 2020 }, { nombre: 'C2', institucion: 'I', anio: 2021 }],
    experiencia: [{ cargo: 'Dev', empresa: 'X', desde: '2015', hasta: '2020', descripcion: '' }],
    pretensionSalarial: { monto: 9000, moneda: 'BOB' },
  });
  B = await crear(ana, {
    nombres: 'Ana Beta', profesion: 'Ingeniera Civil', especialidad: '', conocimientosTecnicos: ['AutoCAD'],
    certificaciones: [], experiencia: [], pretensionSalarial: { monto: 1500, moneda: 'USD' },
  });
  C = await crear(bruno, {
    nombres: 'Bruno Contador', profesion: 'Contador', especialidad: 'Auditoría',
    conocimientosTecnicos: ['Excel'], certificaciones: [{ nombre: 'CPA', institucion: 'I', anio: 2022 }],
    experiencia: [{ cargo: 'Aud', empresa: 'Y', desde: '2024-01', hasta: '2024-07', descripcion: '' }],
  });
  env.db.exec("UPDATE hv_onchain SET estado_nombre = 'Certificada', estado = 3, avales_validos = 3");
  env.db.prepare('UPDATE hv_onchain SET garantia_wei = ? WHERE onchain_id = ?').run(ETH(0.6), A.oid);
  env.db.prepare('UPDATE hv_onchain SET garantia_wei = ? WHERE onchain_id = ?').run(ETH(0.3), B.oid);

  // A: Bruno (garante) declara 'Solidity' y la certifica en cadena (evento). B: declaración SIN evento en cadena.
  await env.api().post(`/api/hv/${A.hvId}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  const prep = (await env.api().post(`/api/hv/${A.hvId}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['Solidity'] }).expect(200)).body;
  await env.api().post(`/api/hv/${A.hvId}/declaraciones`).set(bruno.auth)
    .send({ competencias: ['Solidity'], firma: await wBruno.signMessage(prep.mensaje) }).expect(201);
  evento(A.oid, 'CompetenciasCertificadas', { id: String(A.oid), garante: ethers.getAddress(wBruno.address), hashDocumento: prep.hashDocumento, hashCompetencias: prep.hashCompetencias });
  await env.api().post(`/api/hv/${B.hvId}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  const prepB = (await env.api().post(`/api/hv/${B.hvId}/declaraciones/preparar`).set(bruno.auth).send({ competencias: ['SQL'] }).expect(200)).body;
  await env.api().post(`/api/hv/${B.hvId}/declaraciones`).set(bruno.auth)
    .send({ competencias: ['SQL'], firma: await wBruno.signMessage(prepB.mensaje) }).expect(201);

  // Ana fue contratada una vez (por su HV A): cuenta también para su otra HV (B).
  evento(A.oid, 'ProfesionalContratado', { id: String(A.oid), contratante: '0x0', finEvaluacion: '1' });
});
after(async () => { await env.cerrar(); });

const buscar = async (query = '') => (await env.api().get(`/api/buscar?estado=Todos&${query}`).set(elena.auth).expect(200)).body;
const ids = (r) => r.map((x) => x.hvId).sort((a, b) => a - b);
const esperar = (...hvs) => hvs.map((h) => h.hvId).sort((a, b) => a - b);

test('sin filtros nuevos: devuelve todas y trae los datos nuevos en cada resultado', async () => {
  const r = await buscar();
  assert.deepEqual(ids(r), esperar(A, B, C));
  const a = r.find((x) => x.hvId === A.hvId);
  assert.equal(a.especialidad, 'Blockchain');
  assert.deepEqual(a.conocimientosTecnicos, ['Solidity', 'React']);
  assert.equal(a.aniosExperiencia, 5);
  assert.equal(a.numCertificaciones, 2);
  assert.deepEqual(a.competenciasAvaladas, ['Solidity']);
  assert.equal(a.numContrataciones, 1);
  assert.equal(a.garantiaEth, '0.6');
  assert.deepEqual(a.pretensionSalarial, { monto: 9000, moneda: 'BOB' });
  // Campos previos intactos.
  assert.equal(a.nombres, 'Ana Alfa'); assert.equal(a.avalesValidos, 3); assert.ok(a.postulanteWallet);
});

test('profesion coincide con profesión o especialidad (sin mayúsculas ni tildes)', async () => {
  assert.deepEqual(ids(await buscar('profesion=sistemas')), esperar(A));
  assert.deepEqual(ids(await buscar('profesion=BLOCKCHAIN')), esperar(A));
  assert.deepEqual(ids(await buscar('profesion=auditoria')), esperar(C));
  assert.deepEqual(ids(await buscar('profesion=civil')), esperar(B));
  assert.deepEqual(await buscar('profesion=medico'), []);
});

test('tecnologia busca en conocimientosTecnicos', async () => {
  assert.deepEqual(ids(await buscar('tecnologia=react')), esperar(A));
  assert.deepEqual(ids(await buscar('tecnologia=autocad')), esperar(B));
  assert.deepEqual(await buscar('tecnologia=cobol'), []);
});

test('competenciaAvalada solo cuenta declaraciones certificadas en cadena sobre el hash publicado', async () => {
  assert.deepEqual(ids(await buscar('competenciaAvalada=solidity')), esperar(A));
  assert.deepEqual(await buscar('competenciaAvalada=SQL'), [], 'B tiene declaración pero sin certificación en cadena');
  // Si el postulante publica otra versión (hash distinto en cadena), la declaración deja de ser vigente.
  env.db.prepare('UPDATE hv_onchain SET hash_documento = ? WHERE onchain_id = ?').run(`0x${'99'.repeat(32)}`, A.oid);
  assert.deepEqual(await buscar('competenciaAvalada=solidity'), []);
  env.db.prepare('UPDATE hv_onchain SET hash_documento = ? WHERE onchain_id = ?').run(A.hash, A.oid);
  assert.deepEqual(ids(await buscar('competenciaAvalada=solidity')), esperar(A));
});

test('experienciaMin, certificacionesMin, contratacionesMin y garantiaMinEth', async () => {
  assert.deepEqual(ids(await buscar('experienciaMin=5')), esperar(A));
  assert.deepEqual(ids(await buscar('experienciaMin=0.5')), esperar(A, C));
  assert.deepEqual(await buscar('experienciaMin=6'), []);
  assert.deepEqual(ids(await buscar('certificacionesMin=1')), esperar(A, C));
  assert.deepEqual(ids(await buscar('certificacionesMin=2')), esperar(A));
  assert.deepEqual(ids(await buscar('contratacionesMin=1')), esperar(A, B), 'cuenta las contrataciones del postulante en todas sus HV');
  assert.deepEqual(await buscar('contratacionesMin=2'), []);
  assert.deepEqual(ids(await buscar('garantiaMinEth=0.3')), esperar(A, B));
  assert.deepEqual(ids(await buscar('garantiaMinEth=0.5')), esperar(A));
  assert.deepEqual(await buscar('garantiaMinEth=1'), []);
});

test('los filtros se combinan entre sí y con los existentes', async () => {
  assert.deepEqual(ids(await buscar('profesion=ingeniera&certificacionesMin=1')), esperar(A));
  assert.deepEqual(ids(await buscar('tecnologia=solidity&experienciaMin=5&garantiaMinEth=0.6&contratacionesMin=1&competenciaAvalada=solidity')), esperar(A));
  assert.deepEqual(await buscar('tecnologia=solidity&certificacionesMin=3'), []);
  assert.deepEqual(ids(await buscar('q=Ana&competencia=Solidity&contratacionesMin=1')), esperar(A, B));
  const certificadas = (await env.api().get('/api/buscar?profesion=contador').set(elena.auth).expect(200)).body;
  assert.deepEqual(ids(certificadas), esperar(C), 'estado por defecto: Certificada');
});

test('parámetros numéricos inválidos dan 400', async () => {
  for (const q of ['experienciaMin=abc', 'certificacionesMin=-1', 'contratacionesMin=x', 'garantiaMinEth=mucho', 'garantiaMinEth=-1']) {
    const r = await env.api().get(`/api/buscar?${q}`).set(elena.auth);
    assert.equal(r.status, 400, q);
    assert.equal(r.body.error, 'PARAMETRO_INVALIDO');
  }
});

test('aniosExperiencia: une tramos solapados, ignora vacíos y trata "hasta" vacío como hoy', () => {
  const hoy = new Date(Date.UTC(2026, 0, 15));
  assert.equal(aniosExperiencia([], hoy), 0);
  assert.equal(aniosExperiencia(undefined, hoy), 0);
  assert.equal(aniosExperiencia([{ desde: '2020', hasta: '2022' }], hoy), 2);
  assert.equal(aniosExperiencia([{ desde: 2020, hasta: 2022 }, { desde: '2021', hasta: '2023' }], hoy), 3, 'sin doble conteo');
  assert.equal(aniosExperiencia([{ desde: '2020-01', hasta: '2020-07' }], hoy), 0.5);
  assert.equal(aniosExperiencia([{ desde: '2024', hasta: '' }], hoy), 2);
  assert.equal(aniosExperiencia([{ desde: '', hasta: '2020' }, { desde: 'abc', hasta: '2021' }, { desde: '2022', hasta: '2020' }], hoy), 0);
});

test('los filtros y columnas usan la versión publicada, no un borrador posterior', async () => {
  // Borrador v2 de A con 5 certificaciones, más tecnologías y otra especialidad; la publicada (v1) no cambia.
  const certs = Array.from({ length: 5 }, (_, i) => ({ nombre: `Borrador${i}`, institucion: 'I', anio: 2024 }));
  const r = await env.api().put(`/api/hv/${A.hvId}`).set(ana.auth)
    .send({ contenido: contenidoCompleto({
      nombres: 'Ana Alfa', profesion: 'Ingeniera de Sistemas', especialidad: 'Borrador', conocimientosTecnicos: ['Cobol'], certificaciones: certs,
      experiencia: [{ cargo: 'Dev', empresa: 'X', desde: '2015', hasta: '2020', descripcion: '' }],
    }) }).expect(200);
  assert.equal(r.body.versionActual, 2);
  assert.deepEqual(ids(await buscar('certificacionesMin=3')), [], 'el borrador con 5 certificaciones no cuenta');
  assert.deepEqual(ids(await buscar('tecnologia=cobol')), []);
  assert.deepEqual(ids(await buscar('profesion=borrador')), []);
  assert.deepEqual(ids(await buscar('certificacionesMin=2')), esperar(A));
  const a = (await buscar()).find((x) => x.hvId === A.hvId);
  assert.equal(a.numCertificaciones, 2);
  assert.equal(a.especialidad, 'Blockchain');
  // Si la cadena pasa a publicar v2, entonces sí cuenta.
  env.db.prepare('UPDATE hv_onchain SET hash_documento = ? WHERE onchain_id = ?').run(r.body.hashActual, A.oid);
  assert.deepEqual(ids(await buscar('certificacionesMin=5')), esperar(A));
  env.db.prepare('UPDATE hv_onchain SET hash_documento = ? WHERE onchain_id = ?').run(A.hash, A.oid);
});
