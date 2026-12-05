import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import { crearEntorno, contenidoEjemplo, contenidoCompleto, PNG, PDF, JPG } from './helpers.js';

let env; let ana; let bruno; let elena; let hugo;
before(async () => {
  env = await crearEntorno();
  ana = await env.login('1000001');
  bruno = await env.login('1000002');
  elena = await env.login('1000005');
  hugo = await env.login('1000008');
  await env.vincularWallet(ana, ethers.Wallet.createRandom());
  await env.vincularWallet(bruno, ethers.Wallet.createRandom());
  await env.vincularWallet(elena, ethers.Wallet.createRandom());
  await env.vincularWallet(hugo, ethers.Wallet.createRandom());
  await env.api().patch('/api/me').set(elena.auth).send({ rol: 'contratante' }).expect(200);
});
after(async () => { await env.cerrar(); });

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const subir = (u, { nombre = 'titulo', tipo = 'png', buf = PNG, contenidoBase64 } = {}) =>
  env.api().post('/api/documentos').set(u.auth).send({ nombre, tipo, contenidoBase64: contenidoBase64 ?? buf.toString('base64') });
const descargar = (u, hash) => env.api().get(`/api/documentos/${hash}`).set(u.auth).buffer(true).parse((res, cb) => {
  const partes = []; res.on('data', (d) => partes.push(d)); res.on('end', () => cb(null, Buffer.concat(partes)));
});

test('subida: pdf, png y jpg válidos devuelven {sha256, nombre, tipo}', async () => {
  for (const [tipo, buf] of [['png', PNG], ['pdf', PDF], ['jpg', JPG]]) {
    const r = await subir(ana, { nombre: `doc.${tipo}`, tipo, buf }).expect(201);
    assert.deepEqual(r.body, { sha256: sha(buf), nombre: `doc.${tipo}`, tipo });
  }
});

test('subida: sin sesión 401; tipo, tamaño, base64 y firma inválidos dan 400', async () => {
  await env.api().post('/api/documentos').send({ nombre: 'a', tipo: 'png', contenidoBase64: PNG.toString('base64') }).expect(401);
  assert.equal((await subir(ana, { tipo: 'gif' })).status, 400);
  assert.equal((await subir(ana, { tipo: 'exe' })).body.error, 'TIPO_INVALIDO');
  assert.equal((await subir(ana, { nombre: '' })).status, 400);
  assert.equal((await subir(ana, { contenidoBase64: '' })).status, 400);
  assert.equal((await subir(ana, { contenidoBase64: '@@@no-es-base64@@@' })).status, 400);
  const noCoincide = await subir(ana, { tipo: 'pdf', buf: PNG });
  assert.equal(noCoincide.status, 400);
  assert.equal(noCoincide.body.error, 'TIPO_NO_COINCIDE');
  // Exactamente 2 MB se acepta; 2 MB + 1 byte no.
  const base = Buffer.from('%PDF-1.4\n');
  const justo = Buffer.concat([base, Buffer.alloc(2 * 1024 * 1024 - base.length, 0x61)]);
  assert.equal((await subir(ana, { tipo: 'pdf', buf: justo })).status, 201);
  const grande = Buffer.concat([justo, Buffer.from('a')]);
  const g = await subir(ana, { tipo: 'pdf', buf: grande });
  assert.equal(g.status, 400);
  assert.equal(g.body.error, 'ARCHIVO_DEMASIADO_GRANDE');
  // Un cuerpo muy por encima del límite del parser también es 400 (no 413).
  const enorme = await subir(ana, { tipo: 'pdf', buf: Buffer.concat([base, Buffer.alloc(5 * 1024 * 1024, 0x61)]) });
  assert.equal(enorme.status, 400);
});

test('descarga: el dueño recupera los mismos bytes; sha inválido 400; intruso 403', async () => {
  const { body } = await subir(ana, { nombre: 'mio', buf: PNG }).expect(201);
  const r = await descargar(ana, body.sha256).expect(200);
  assert.equal(r.headers['content-type'], 'image/png');
  assert.equal(sha(r.body), body.sha256, 'la integridad se verifica recalculando el SHA-256');
  await env.api().get('/api/documentos/xyz').set(ana.auth).expect(400);
  await env.api().get(`/api/documentos/${body.sha256}`).expect(401);
  assert.equal((await descargar(hugo, body.sha256)).status, 403);
  assert.equal((await descargar(bruno, body.sha256)).status, 403);
  // Un hash válido que nadie subió: 403 (no revela si existe).
  assert.equal((await descargar(ana, 'a'.repeat(64))).status, 403);
});

test('HV con documentos: se exige haberlos subido y el hash cambia con cualquier campo o documento', async () => {
  const d1 = (await subir(ana, { nombre: 'titulo.pdf', tipo: 'pdf', buf: PDF }).expect(201)).body;
  const d2 = (await subir(ana, { nombre: 'foto.jpg', tipo: 'jpg', buf: JPG }).expect(201)).body;

  const sinSubir = await env.api().post('/api/hv').set(ana.auth)
    .send({ contenido: contenidoCompleto({ documentos: [{ nombre: 'x', tipo: 'pdf', sha256: 'b'.repeat(64) }] }) });
  assert.equal(sinSubir.status, 400);
  assert.equal(sinSubir.body.error, 'DOCUMENTO_INEXISTENTE');
  // Un documento subido por otro usuario tampoco vale.
  const ajeno = (await subir(bruno, { nombre: 'aj', buf: Buffer.concat([PNG, Buffer.from('ajeno')]) }).expect(201)).body;
  assert.equal((await env.api().post('/api/hv').set(ana.auth).send({ contenido: contenidoCompleto({ documentos: [ajeno] }) })).status, 400);

  const hv = (await env.api().post('/api/hv').set(ana.auth).send({ contenido: contenidoCompleto({ documentos: [d1] }) }).expect(201)).body;
  assert.deepEqual(hv.contenido.documentos, [d1]);
  const canonico = (await env.api().get(`/api/hv/${hv.id}/canonico`).set(ana.auth).expect(200)).text;
  assert.ok(canonico.includes(d1.sha256), 'el sha256 del archivo está dentro del JSON canónico (y del hash)');
  assert.equal('0x' + crypto.createHash('sha256').update(canonico, 'utf8').digest('hex'), hv.hashActual);

  const variantes = {
    documento: { documentos: [d1, d2] },
    especialidad: { documentos: [d1], especialidad: 'Otra' },
    tecnologias: { documentos: [d1], conocimientosTecnicos: ['Solidity'] },
    certificaciones: { documentos: [d1], certificaciones: [] },
    pretension: { documentos: [d1], pretensionSalarial: { monto: 9000, moneda: 'USD' } },
  };
  const hashes = new Set([hv.hashActual]);
  let version = 1;
  for (const [campo, extra] of Object.entries(variantes)) {
    const r = await env.api().put(`/api/hv/${hv.id}`).set(ana.auth).send({ contenido: contenidoCompleto(extra) }).expect(200);
    assert.equal(r.body.versionActual, ++version, `${campo}: nueva versión`);
    assert.ok(!hashes.has(r.body.hashActual), `${campo}: el hash cambia`);
    hashes.add(r.body.hashActual);
  }
});

test('validación de los campos nuevos: 400 CONTENIDO_INVALIDO', async () => {
  const malos = [
    { especialidad: 5 },
    { conocimientosTecnicos: 'Solidity' },
    { conocimientosTecnicos: [''] },
    { certificaciones: [{ nombre: '', institucion: 'x', anio: 2020 }] },
    { certificaciones: 'x' },
    { pretensionSalarial: { monto: -1, moneda: 'BOB' } },
    { pretensionSalarial: { monto: '100', moneda: 'BOB' } },
    { pretensionSalarial: { monto: 100, moneda: 'EUR' } },
    { documentos: [{ nombre: 'x', tipo: 'gif', sha256: 'a'.repeat(64) }] },
    { documentos: [{ nombre: 'x', tipo: 'pdf', sha256: 'ABC' }] },
  ];
  for (const extra of malos) {
    const r = await env.api().post('/api/hv').set(ana.auth).send({ contenido: contenidoCompleto(extra) });
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.equal(r.body.error, 'CONTENIDO_INVALIDO');
  }
});

test('acceso a documentos de una HV: garante invitado y contratante con HV publicada; el resto 403', async () => {
  const doc = (await subir(ana, { nombre: 'respaldo.pdf', tipo: 'pdf', buf: Buffer.concat([PDF, Buffer.from('acceso')]) }).expect(201)).body;
  const hv = (await env.api().post('/api/hv').set(ana.auth).send({ contenido: contenidoCompleto({ documentos: [doc] }) }).expect(201)).body;

  assert.equal((await descargar(bruno, doc.sha256)).status, 403, 'garante aún no invitado');
  assert.equal((await descargar(elena, doc.sha256)).status, 403, 'contratante con HV sin publicar');
  await env.api().post(`/api/hv/${hv.id}/invitaciones`).set(ana.auth).send({ ciGarante: '1000002' }).expect(201);
  assert.equal((await descargar(bruno, doc.sha256)).status, 200, 'garante invitado');
  assert.equal((await descargar(elena, doc.sha256)).status, 403, 'contratante con HV sin publicar');
  env.publicarSimulado(hv.id, 1);
  const r = await descargar(elena, doc.sha256).expect(200);
  assert.equal(sha(r.body), doc.sha256);
  assert.equal((await descargar(hugo, doc.sha256)).status, 403, 'usuario con billetera pero sin rol de contratante ni relación con la HV');
});

test('HV anterior sin los campos nuevos se lee con valores vacíos', async () => {
  const antiguo = { nombres: 'Vieja HV', profesion: 'Contador', resumen: '', experiencia: [], educacion: [], competencias: ['SQL'] };
  const canon = JSON.stringify(antiguo);
  const u = env.db.prepare('SELECT id FROM usuarios WHERE ci = ?').get('1000001').id;
  const hvId = env.db.prepare("INSERT INTO hojas_vida (usuario_id, version_actual, creado_en, actualizado_en) VALUES (?,1,'x','x')").run(u).lastInsertRowid;
  env.db.prepare("INSERT INTO hv_versiones VALUES (?,1,?,?,'x')").run(hvId, canon, '0x' + 'cd'.repeat(32));
  const d = (await env.api().get(`/api/hv/${hvId}`).set(ana.auth).expect(200)).body;
  assert.equal(d.contenido.especialidad, '');
  assert.deepEqual(d.contenido.conocimientosTecnicos, []);
  assert.deepEqual(d.contenido.certificaciones, []);
  assert.deepEqual(d.contenido.documentos, []);
  assert.deepEqual(d.contenido.pretensionSalarial, { monto: 0, moneda: 'BOB' });
  const mias = (await env.api().get('/api/hv/mias').set(ana.auth).expect(200)).body;
  assert.ok(mias.some((h) => h.id === Number(hvId)));
  // El canónico guardado no se altera (el hash antiguo sigue verificable).
  assert.equal((await env.api().get(`/api/hv/${hvId}/canonico`).set(ana.auth)).text, canon);
  // Re-guardarla con el editor nuevo no rompe.
  await env.api().put(`/api/hv/${hvId}`).set(ana.auth).send({ contenido: contenidoEjemplo({ nombres: 'Vieja HV' }) }).expect(200);
});

test('cuota: máximo 20 documentos por usuario (400 CUOTA_EXCEDIDA); repetir uno propio no cuenta', async () => {
  const u = await env.login('1000004');
  for (let i = 0; i < 20; i++) {
    await subir(u, { nombre: `d${i}`, buf: Buffer.concat([PNG, Buffer.from(`cuota-${i}`)]) }).expect(201);
  }
  await subir(u, { nombre: 'repetido', buf: Buffer.concat([PNG, Buffer.from('cuota-3')]) }).expect(201);
  const r = await subir(u, { nombre: 'd21', buf: Buffer.concat([PNG, Buffer.from('cuota-21')]) });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'CUOTA_EXCEDIDA');
});
