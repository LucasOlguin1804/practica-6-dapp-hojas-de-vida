// Prueba de humo E2E: recorre el flujo real (IdP simulado + backend + nodo Hardhat) por HTTP y ethers.
// Requisitos: nodo (8545), deploy local, backend (4000) en marcha. Uso: node scripts/e2e-humo.mjs
// Es re-ejecutable: si las billeteras ya estan vinculadas, reutiliza la vinculacion.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(raiz, 'backend', 'package.json'));
const { ethers } = require('ethers');

const API = process.env.API_URL || 'http://localhost:4000';
const RPC = process.env.RPC_URL || 'http://127.0.0.1:8545';
const MNEMONICO = 'test test test test test test test test test test test junk';
const ESTADOS = ['Registrada', 'GarantiaDepositada', 'PendienteAvales', 'Certificada', 'Contratada',
  'EnEvaluacion', 'EnControversia', 'Aprobada', 'NoApta', 'Fraudulenta', 'Liquidada', 'Cancelada'];

const CORRIDA = Date.now().toString(36); // contenido unico por corrida (el indexador enlaza por hash)
let paso = 0;
const log = (m) => console.log(`[${String(++paso).padStart(2, '0')}] ${m}`);
const ok = (c, m) => { if (!c) throw new Error(`FALLO: ${m}`); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperar(fn, desc, timeoutMs = 90000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`Tiempo agotado esperando: ${desc}`);
    await dormir(1000);
  }
}

const provider = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1, staticNetwork: true });
const billetera = (i) => ethers.HDNodeWallet.fromPhrase(MNEMONICO, undefined, `m/44'/60'/0'/0/${i}`).connect(provider);

// ---- Cliente HTTP ----
async function http(metodo, ruta, { token, cuerpo, esperado, crudo } = {}) {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { ...(cuerpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const txt = await r.text();
  if (crudo) return txt;
  let json; try { json = JSON.parse(txt); } catch { json = txt; }
  if (esperado !== undefined ? r.status !== esperado : !r.ok) {
    throw new Error(`${metodo} ${ruta} -> ${r.status} ${txt.slice(0, 300)}`);
  }
  return json;
}

// ---- Login OIDC programatico (code + PKCE) ----
async function login(ci, password = 'demo123') {
  const cfg = await http('GET', '/api/config');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(8).toString('hex');
  const nonce = crypto.randomBytes(8).toString('hex');
  const p = {
    response_type: 'code', client_id: cfg.idp.clientId, redirect_uri: cfg.idp.redirectUri, scope: cfg.idp.scope,
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  };
  const pagina = await fetch(`${cfg.idp.authorizeUrl}?${new URLSearchParams(p)}`);
  ok(pagina.status === 200 && (await pagina.text()).includes('Ciudadanía Digital'), `IdP muestra el formulario (${ci})`);
  const post = await fetch(cfg.idp.authorizeUrl, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...p, ci, password }),
  });
  ok(post.status === 302, `IdP redirige tras login (${ci}), status ${post.status}`);
  const loc = new URL(post.headers.get('location'));
  ok(loc.searchParams.get('state') === state, 'state devuelto coincide');
  const code = loc.searchParams.get('code');
  ok(code, 'IdP devolvio code');
  const r = await http('POST', '/api/auth/callback', { cuerpo: { code, code_verifier: verifier, nonce } });
  return { token: r.token, usuario: r.usuario, ci };
}

// ---- Contrato ----
const dep = await (async () => {
  const cfg = await http('GET', '/api/config');
  ok(cfg.contractAddress, '/api/config trae contractAddress (hay deploy)');
  return cfg;
})();
const contratoDe = (w) => new ethers.Contract(dep.contractAddress, dep.abi, w);
const lector = contratoDe(provider);

async function tx(promesa, desc) {
  try {
    const t = await promesa;
    return await t.wait();
  } catch (e) {
    let motivo = e.shortMessage || e.message;
    try { const pe = lector.interface.parseError(e.data); if (pe) motivo = `${pe.name}(${pe.args.join(',')})`; } catch { /* ignorar */ }
    throw new Error(`Tx fallida (${desc}): ${motivo}`);
  }
}
const evento = (rec, nombre) => {
  for (const l of rec.logs) {
    if (l.address.toLowerCase() !== dep.contractAddress.toLowerCase()) continue;
    const p = lector.interface.parseLog(l);
    if (p?.name === nombre) return p.args;
  }
  return null;
};
const estadoDe = async (id) => ESTADOS[Number((await lector.obtenerHojaVida(id)).estado)];

// ---- Actores ----
const ACTORES = {
  postulante: { ci: '1000001', idx: 3, rol: 'postulante' },
  garante1: { ci: '1000002', idx: 4, rol: 'garante' },
  garante2: { ci: '1000003', idx: 5, rol: 'garante' },
  garante3: { ci: '1000004', idx: 6, rol: 'garante' },
  contratante: { ci: '1000005', idx: 7, rol: 'contratante' },
  arbitro: { ci: '1000006', idx: 1, rol: null },
};
const A = {};

async function prepararActor(nombre, def) {
  const s = await login(def.ci);
  const w = billetera(def.idx);
  let usuario = s.usuario;
  if (def.rol) usuario = await http('PATCH', '/api/me', { token: s.token, cuerpo: { rol: def.rol } });
  if (usuario.wallet) {
    ok(usuario.wallet === w.address.toLowerCase(), `${nombre}: wallet ya vinculada es la esperada`);
    log(`${nombre} (CI ${def.ci}): login OK, wallet ya vinculada ${w.address}`);
  } else {
    const { mensaje } = await http('POST', '/api/wallet/nonce', { token: s.token, cuerpo: { address: w.address } });
    const firma = await w.signMessage(mensaje);
    usuario = await http('POST', '/api/wallet/vincular', { token: s.token, cuerpo: { address: w.address, firma } });
    ok(usuario.wallet === w.address.toLowerCase(), `${nombre}: vinculacion devuelve la wallet`);
    log(`${nombre} (CI ${def.ci}): login OK, wallet vinculada por firma ${w.address}`);
  }
  const verificado = await lector.identidadDe(w.address);
  ok(verificado !== ethers.ZeroHash, `${nombre}: identidad registrada en cadena`);
  A[nombre] = { ...def, token: s.token, usuario, w, c: contratoDe(w) };
}

// Archivo PNG minimo valido (firma binaria correcta) y unico por corrida/sufijo.
const pngUnico = (sufijo) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`respaldo-${CORRIDA}-${sufijo}`)]);
const shaBytes = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function descargarDoc(token, sha, esperado) {
  const r = await fetch(`${API}/api/documentos/${sha}`, { headers: { authorization: `Bearer ${token}` } });
  ok(r.status === esperado, `GET /api/documentos/${sha.slice(0, 8)}... -> ${r.status} (se esperaba ${esperado})`);
  return r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null;
}

// Crea HV, la registra en cadena, invita a 3 garantes, certifican y avalan. Devuelve {hvId, oid}.
async function hvCertificada(sufijo) {
  const P = A.postulante;
  // Documento de respaldo: se sube primero y su SHA-256 queda dentro del hash de la HV.
  const archivo = pngUnico(sufijo);
  const doc = await http('POST', '/api/documentos', { token: P.token, cuerpo: { nombre: `titulo-${sufijo}.png`, tipo: 'png', contenidoBase64: archivo.toString('base64') }, esperado: 201 });
  ok(doc.sha256 === shaBytes(archivo), 'POST /api/documentos devuelve el SHA-256 del archivo');
  await http('POST', '/api/documentos', { token: P.token, cuerpo: { nombre: 'x.gif', tipo: 'gif', contenidoBase64: 'AAAA' }, esperado: 400 });
  const contenido = {
    nombres: `Ana Postulante ${sufijo}`, profesion: 'Ingeniera de Sistemas', resumen: `Desarrolladora full stack con experiencia en blockchain. Corrida ${CORRIDA}.`,
    experiencia: [{ cargo: 'Desarrolladora', empresa: 'ACME', desde: '2020-01', hasta: '2024-12', descripcion: 'Contratos inteligentes' }],
    educacion: [{ titulo: 'Ingenieria de Sistemas', institucion: 'UNIVALLE', anio: 2019 }],
    competencias: ['Solidity', 'Node.js', 'React'],
    especialidad: 'Blockchain',
    conocimientosTecnicos: ['Solidity', 'React', 'Node.js'],
    certificaciones: [{ nombre: 'Certified Ethereum Developer', institucion: 'Ethereum Foundation', anio: 2023 }],
    pretensionSalarial: { monto: 9000, moneda: 'BOB' },
    documentos: [{ nombre: doc.nombre, tipo: doc.tipo, sha256: doc.sha256 }],
  };
  const hv = await http('POST', '/api/hv', { token: P.token, cuerpo: { contenido } });
  ok(hv.contenido.especialidad === 'Blockchain' && hv.contenido.documentos[0].sha256 === doc.sha256, 'hvDetalle trae los campos nuevos');
  const bajado = await descargarDoc(P.token, doc.sha256, 200);
  ok(shaBytes(bajado) === doc.sha256, 'el documento descargado coincide con su SHA-256');
  const intruso = await login('1000008');
  await descargarDoc(intruso.token, doc.sha256, 403);
  await descargarDoc(A.garante1.token, doc.sha256, 403); // aun no invitado
  await descargarDoc(A.contratante.token, doc.sha256, 403); // HV aun sin publicar
  ok(hv.versionActual === 1 && /^0x[0-9a-f]{64}$/.test(hv.hashActual), 'HV creada con hash');
  const mias = await http('GET', '/api/hv/mias', { token: P.token });
  ok(mias.some((h) => h.id === hv.id), '/api/hv/mias lista la HV');
  const canonico = await http('GET', `/api/hv/${hv.id}/canonico`, { token: P.token, crudo: true });
  const hashLocal = '0x' + crypto.createHash('sha256').update(canonico, 'utf8').digest('hex');
  ok(hashLocal === hv.hashActual, 'hash recalculado del canonico coincide');
  log(`[${sufijo}] HV #${hv.id} creada (v1, hash ${hv.hashActual.slice(0, 12)}...) e integridad verificada`);

  const rec = await tx(P.c.registrarHojaVida(hv.hashActual), 'registrarHojaVida');
  const oid = evento(rec, 'HojaVidaRegistrada').id;
  await tx(P.c.depositarGarantia(oid, { value: BigInt(dep.montoGarantia) }), 'depositarGarantia');
  ok((await estadoDe(oid)) === 'GarantiaDepositada', 'estado GarantiaDepositada');
  log(`[${sufijo}] registrarHojaVida -> id en cadena ${oid}; garantia depositada (${ethers.formatEther(dep.montoGarantia)} ETH)`);

  ok((await lector.validarCertificacion(oid)) === false, 'validarCertificacion=false antes de certificar');

  for (const g of ['garante1', 'garante2', 'garante3']) {
    const inv = await http('POST', `/api/hv/${hv.id}/invitaciones`, { token: P.token, cuerpo: { ciGarante: A[g].ci } });
    ok(inv.garanteWallet === A[g].w.address.toLowerCase(), 'invitacion devuelve garanteWallet');
    await tx(P.c.invitarGarante(oid, A[g].w.address), `invitarGarante ${g}`);
  }
  const det = await http('GET', `/api/hv/${hv.id}`, { token: P.token });
  ok(det.invitaciones.length === 3 && det.invitaciones.every((i) => i.garante?.wallet), 'hvDetalle.invitaciones[].garante.wallet presente');
  log(`[${sufijo}] 3 garantes invitados (API + cadena)`);
  ok(shaBytes(await descargarDoc(A.garante1.token, doc.sha256, 200)) === doc.sha256, 'garante invitado descarga el documento');

  // Las declaraciones se hacen sobre la version publicada en cadena: esperar a que el indexador la enlace.
  const antesDecl = await http('POST', `/api/hv/${hv.id}/declaraciones/preparar`, { token: A.garante1.token, cuerpo: { competencias: ['Solidity'] }, esperado: undefined }).catch((e) => e);
  if (antesDecl instanceof Error) ok(/HV_NO_PUBLICADA/.test(antesDecl.message), 'antes del indexador, preparar responde 409 HV_NO_PUBLICADA');
  await esperar(async () => (await http('GET', `/api/hv/${hv.id}`, { token: P.token })).onchain?.hashDocumento === hv.hashActual,
    `indexador enlaza la HV ${hv.id} con la cadena`);
  log(`[${sufijo}] indexador enlazo la HV con su id en cadena`);
  ok(shaBytes(await descargarDoc(A.contratante.token, doc.sha256, 200)) === doc.sha256, 'contratante descarga el documento con la HV publicada');
  await descargarDoc(intruso.token, doc.sha256, 403);

  for (const g of ['garante1', 'garante2', 'garante3']) {
    const G = A[g];
    const invs = await http('GET', '/api/invitaciones', { token: G.token });
    const mia = invs.find((i) => i.hvId === hv.id);
    ok(mia && mia.hv && mia.hv.id === hv.id, `${g}: /api/invitaciones lista la HV`);
    const competencias = ['Solidity', 'Node.js'];
    const prep = await http('POST', `/api/hv/${hv.id}/declaraciones/preparar`, { token: G.token, cuerpo: { competencias } });
    ok(prep.hashDocumento === hv.hashActual, 'hashDocumento de la declaracion = hash de la HV');
    const firma = await G.w.signMessage(prep.mensaje);
    await http('POST', `/api/hv/${hv.id}/declaraciones`, { token: G.token, cuerpo: { competencias, firma } });
    await tx(G.c.certificarCompetencias(oid, prep.hashDocumento, prep.hashCompetencias), `certificarCompetencias ${g}`);
    await tx(G.c.depositarAval(oid, { value: BigInt(dep.montoAval) }), `depositarAval ${g}`);
    log(`[${sufijo}] ${g}: declaracion firmada, certifica y deposita aval (${ethers.formatEther(dep.montoAval)} ETH)`);
  }
  const est = await estadoDe(oid);
  ok(est === 'Certificada', `estado en cadena Certificada (es ${est})`);
  ok((await lector.validarCertificacion(oid)) === true, 'validarCertificacion=true');
  log(`[${sufijo}] estado en cadena: Certificada; validarCertificacion=true`);

  // Indexador -> API buscador
  const C = A.contratante;
  const fila = await esperar(async () => {
    const r = await http('GET', `/api/buscar?estado=Certificada&competencia=Solidity`, { token: C.token });
    return r.find((x) => x.onchainId === Number(oid));
  }, `indexador refleja HV ${oid} como Certificada en /api/buscar`);
  ok(fila.hvId === hv.id && fila.avalesValidos === 3 && fila.nombres.includes(sufijo), 'fila del buscador correcta');
  const det2 = await http('GET', `/api/hv/${hv.id}`, { token: P.token });
  ok(det2.onchainId === Number(oid) && det2.onchain.estadoNombre === 'Certificada', 'hvDetalle.onchain refleja Certificada');
  log(`[${sufijo}] indexador OK: /api/buscar devuelve la HV (avales=3), hvDetalle.onchain=Certificada`);

  // Filtros de 6.5 y datos nuevos en los resultados.
  const garantiaEsperada = BigInt(dep.montoGarantia) + 3n * BigInt(dep.montoAval);
  ok(fila.especialidad === 'Blockchain' && fila.conocimientosTecnicos.includes('React') && fila.numCertificaciones === 1, 'resultado trae especialidad, tecnologias y certificaciones');
  ok(fila.aniosExperiencia >= 4.9 && fila.aniosExperiencia <= 5, `aniosExperiencia ~4.9 (es ${fila.aniosExperiencia})`);
  ok(ethers.parseEther(fila.garantiaEth) === garantiaEsperada, `garantiaEth = deposito + 3 avales (${fila.garantiaEth})`);
  ok(fila.pretensionSalarial.monto === 9000 && fila.pretensionSalarial.moneda === 'BOB', 'resultado trae pretensionSalarial');
  ok(['Solidity', 'Node.js'].every((c) => fila.competenciasAvaladas.includes(c)), 'competenciasAvaladas incluye lo certificado por los garantes');
  const incluye = async (qs, esperado = true) => {
    const r = await http('GET', `/api/buscar?estado=Certificada&${qs}`, { token: C.token });
    ok(r.some((x) => x.onchainId === Number(oid)) === esperado, `/api/buscar?${qs} ${esperado ? 'incluye' : 'excluye'} la HV ${oid}`);
  };
  await incluye('profesion=blockchain&tecnologia=react&competenciaAvalada=solidity&experienciaMin=4&certificacionesMin=1');
  await incluye(`garantiaMinEth=${ethers.formatEther(garantiaEsperada)}`);
  await incluye(`garantiaMinEth=${ethers.formatEther(garantiaEsperada + 1n)}`, false);
  await incluye('experienciaMin=6', false);
  await incluye('certificacionesMin=2', false);
  await incluye('tecnologia=cobol', false);
  await incluye('competenciaAvalada=React', false); // nadie certifico React
  log(`[${sufijo}] buscador: filtros de profesion, tecnologia, competencia avalada, experiencia, certificaciones y garantia OK`);
  return { hvId: hv.id, oid };
}

async function retirarTodos(titulo, cuentas) {
  for (const n of cuentas) {
    const w = A[n].w;
    const saldo = await lector.saldos(w.address);
    if (saldo === 0n) { log(`${titulo}: ${n} sin saldo (nada que retirar)`); continue; }
    const antes = await provider.getBalance(w.address);
    await tx(A[n].c.retirarFondos(), `retirarFondos ${n}`);
    ok((await lector.saldos(w.address)) === 0n, `${n}: saldo interno en cero`);
    const despues = await provider.getBalance(w.address);
    ok(despues > antes, `${n}: balance ETH aumento tras retirar`);
    log(`${titulo}: ${n} retira ${ethers.formatEther(saldo)} ETH`);
  }
}

try {
  // ================= Preparacion =================
  const salud = await http('GET', '/api/salud');
  ok(salud.db === 'ok' && salud.rpc.some((r) => r.ok), '/api/salud: db ok y RPC ok');
  ok(dep.montoAval && dep.fianzaDenuncia && dep.montoGarantia, '/api/config trae montoGarantia/montoAval/fianzaDenuncia no nulos');
  log(`Backend y nodo OK. Contrato ${dep.contractAddress}; garantia ${ethers.formatEther(dep.montoGarantia)}, aval ${ethers.formatEther(dep.montoAval)}, fianza ${ethers.formatEther(dep.fianzaDenuncia)} ETH`);

  for (const [n, d] of Object.entries(ACTORES)) await prepararActor(n, d);
  const arb = A.arbitro;
  ok(arb.usuario.esArbitro === true, 'arbitro reconocido por ARBITRO_CIS');
  ok(await lector.hasRole(await lector.ARBITRO_ROLE(), arb.w.address), 'wallet del arbitro tiene ARBITRO_ROLE');

  // ================= Recorrido 1: Satisfactoria =================
  console.log('\n===== Recorrido 1: evaluacion Satisfactoria =====');
  const r1 = await hvCertificada('R1');
  const C = A.contratante;
  await tx(C.c.contratarProfesional(r1.oid, 60), 'contratarProfesional');
  ok((await estadoDe(r1.oid)) === 'Contratada', 'estado Contratada');
  log('[R1] contratante contrata (periodo 60 s); estado Contratada');
  await tx(C.c.evaluarProfesional(r1.oid, 1), 'evaluarProfesional Satisfactoria');
  ok((await estadoDe(r1.oid)) === 'Aprobada', 'estado Aprobada');
  log('[R1] evaluacion Satisfactoria; estado Aprobada');
  await tx(C.c.liberarGarantias(r1.oid), 'liberarGarantias');
  ok((await estadoDe(r1.oid)) === 'Liquidada', 'estado Liquidada');
  log('[R1] liberarGarantias; estado Liquidada');
  await retirarTodos('[R1]', ['postulante', 'garante1', 'garante2', 'garante3', 'contratante']);
  await esperar(async () => {
    const d = await http('GET', `/api/hv/${r1.hvId}`, { token: A.postulante.token });
    return d.onchain?.estadoNombre === 'Liquidada';
  }, 'indexador refleja Liquidada');
  log('[R1] indexador refleja Liquidada en la API');
  const contratadas = await http('GET', '/api/buscar?estado=Todos&contratacionesMin=1', { token: C.token });
  ok(contratadas.some((x) => x.onchainId === Number(r1.oid) && x.numContrataciones >= 1), 'buscador: contratacionesMin=1 incluye al postulante contratado');
  const nadie = await http('GET', '/api/buscar?estado=Todos&contratacionesMin=1000', { token: C.token });
  ok(nadie.length === 0, 'buscador: contratacionesMin=1000 no devuelve resultados');
  log('[R1] buscador: contratacionesMin refleja ProfesionalContratado indexado');

  // ================= Recorrido 2: Fraude -> impugnacion -> arbitro =================
  for (const confirmado of [true, false]) {
    const tag = confirmado ? 'R2' : 'R3';
    console.log(`\n===== Recorrido ${tag.slice(1)}: Fraude -> impugnacion -> arbitro (fraude ${confirmado ? 'CONFIRMADO' : 'NO confirmado / denuncia falsa'}) =====`);
    const r = await hvCertificada(tag);
    await tx(C.c.contratarProfesional(r.oid, 60), 'contratarProfesional');
    log(`[${tag}] contratado; estado Contratada`);
    await tx(C.c.evaluarProfesional(r.oid, 3, { value: BigInt(dep.fianzaDenuncia) }), 'evaluarProfesional Fraude');
    ok((await estadoDe(r.oid)) === 'EnEvaluacion', 'estado EnEvaluacion');
    log(`[${tag}] contratante denuncia Fraude con fianza ${ethers.formatEther(dep.fianzaDenuncia)} ETH; estado EnEvaluacion`);
    const evid = ethers.keccak256(ethers.toUtf8Bytes(`evidencia-${tag}-${Date.now()}`));
    await tx(A.postulante.c.impugnarEvaluacion(r.oid, evid), 'impugnarEvaluacion');
    ok((await estadoDe(r.oid)) === 'EnControversia', 'estado EnControversia');
    log(`[${tag}] postulante impugna con evidencia ${evid.slice(0, 12)}...; estado EnControversia`);

    const ctrv = await esperar(async () => {
      const l = await http('GET', '/api/controversias', { token: arb.token });
      return l.find((x) => x.onchainId === Number(r.oid));
    }, 'indexador refleja la controversia en /api/controversias');
    ok(ctrv.hvId === r.hvId && ctrv.evidencias.some((e) => e.hashEvidencia.toLowerCase() === evid), '/api/controversias trae la evidencia');
    await http('GET', '/api/controversias', { token: C.token, esperado: 403 });
    log(`[${tag}] indexador OK: /api/controversias (arbitro) lista la HV con evidencia; no-arbitro recibe 403`);

    await tx(arb.c.resolverControversia(r.oid, confirmado), 'resolverControversia');
    const esperadoEst = confirmado ? 'Fraudulenta' : 'Aprobada';
    ok((await estadoDe(r.oid)) === esperadoEst, `estado ${esperadoEst}`);
    log(`[${tag}] arbitro resuelve fraudeConfirmado=${confirmado}; estado ${esperadoEst}`);

    if (confirmado) {
      await tx(C.c.ejecutarPenalizacion(r.oid), 'ejecutarPenalizacion');
      ok((await estadoDe(r.oid)) === 'Liquidada', 'estado Liquidada tras penalizar');
      log(`[${tag}] ejecutarPenalizacion; estado Liquidada`);
      const fondo = billetera(2);
      const saldoFondo = await lector.saldos(fondo.address);
      ok(saldoFondo > 0n, 'fondo de compensacion recibio saldo');
      await tx(contratoDe(fondo).retirarFondos(), 'retirarFondos fondo');
      log(`[${tag}] fondo de compensacion retira ${ethers.formatEther(saldoFondo)} ETH`);
      await retirarTodos(`[${tag}]`, ['contratante']);
      for (const n of ['postulante', 'garante1']) ok((await lector.saldos(A[n].w.address)) === 0n, `${n} sin saldo (fue penalizado)`);
    } else {
      await tx(C.c.liberarGarantias(r.oid), 'liberarGarantias');
      ok((await estadoDe(r.oid)) === 'Liquidada', 'estado Liquidada');
      log(`[${tag}] liberarGarantias; estado Liquidada`);
      await retirarTodos(`[${tag}]`, ['postulante', 'garante1', 'garante2', 'garante3', 'contratante']);
    }
    await esperar(async () => {
      const d = await http('GET', `/api/hv/${r.hvId}`, { token: A.postulante.token });
      return d.onchain?.estadoNombre === 'Liquidada';
    }, 'indexador refleja Liquidada');
    const aud = await http('GET', `/api/auditoria/${r.oid}`, { token: A.postulante.token });
    ok(['HojaVidaRegistrada', 'EvaluacionImpugnada', 'ControversiaResuelta'].every((n) => aud.eventos.some((e) => e.nombre === n)), 'auditoria con eventos clave');
    log(`[${tag}] indexador refleja Liquidada; auditoria con ${aud.eventos.length} eventos`);
  }

  console.log(`\nE2E HUMO: TODO OK (${paso} pasos)`);
  process.exit(0);
} catch (e) {
  console.error(`\nE2E HUMO: ERROR tras el paso ${paso}: ${e.message}`);
  process.exit(1);
}
