import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { abrirDb } from '../src/db.js';
import { cargarConfig } from '../src/config.js';

export const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

// Entorno: app Express con BD :memory:, cadena simulada y servidor en puerto efímero (el IdP incluido).
export async function crearEntorno(overrides = {}) {
  const config = cargarConfig({
    DB_PATH: ':memory:', INDEXER_ENABLED: 'false', SESSION_SECRET: 'secreto-de-prueba',
    DEPLOYMENT_FILE: './no-existe.json', ARBITRO_CIS: '1000006', ...overrides,
  });
  const db = abrirDb(':memory:');
  const chain = {
    llamadas: [],
    fallar: null,
    async registrarIdentidad(wallet, identidadHash) {
      this.llamadas.push({ wallet, identidadHash });
      if (this.fallar) throw this.fallar;
      return { txHash: `0x${'ab'.repeat(32)}` };
    },
    identidades: {},
    async identidadDe(wallet) { return this.identidades[wallet] ?? `0x${'00'.repeat(32)}`; },
    async estadoRpc() { return [{ url: 'stub', ok: true, blockNumber: 1 }]; },
  };
  const app = createApp({ db, chain, config });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.idpIssuer = `${base}/idp`;

  const params = (p, extra = {}) => ({
    response_type: 'code', client_id: config.idpClientId, redirect_uri: config.idpRedirectUri, scope: 'openid profile',
    state: 'st123', nonce: p.nonce, code_challenge: p.challenge, code_challenge_method: 'S256', ...extra,
  });

  // Flujo completo OIDC + callback. Devuelve { token, usuario, auth }.
  async function login(ci, password = 'demo123') {
    const p = { ...pkce(), nonce: crypto.randomBytes(8).toString('hex') };
    const r = await request(base).post('/idp/authorize').type('form').send({ ...params(p), ci, password });
    if (r.status !== 302) throw new Error(`login falló: ${r.status}`);
    const code = new URL(r.headers.location).searchParams.get('code');
    const cb = await request(base).post('/api/auth/callback').send({ code, code_verifier: p.verifier, nonce: p.nonce });
    if (cb.status !== 200) throw new Error(`callback falló: ${cb.status} ${JSON.stringify(cb.body)}`);
    return { ...cb.body, auth: { Authorization: `Bearer ${cb.body.token}` } };
  }

  // Vincula una wallet aleatoria al usuario (usa el stub de cadena).
  async function vincularWallet(u, wallet) {
    const n = (await request(base).post('/api/wallet/nonce').set(u.auth).send({ address: wallet.address })).body;
    const firma = await wallet.signMessage(n.mensaje);
    return request(base).post('/api/wallet/vincular').set(u.auth).send({ address: wallet.address, firma });
  }

  // Simula lo que haría el indexador: HV publicada en cadena con el hash de una versión dada.
  let siguienteOid = 1000;
  function publicarSimulado(hvId, version = 1) {
    const oid = siguienteOid++;
    const v = db.prepare('SELECT v.hash, u.wallet FROM hv_versiones v JOIN hojas_vida h ON h.id = v.hv_id JOIN usuarios u ON u.id = h.usuario_id WHERE v.hv_id = ? AND v.version = ?').get(hvId, version);
    db.prepare("INSERT INTO hv_onchain (onchain_id, postulante, hash_documento, version, estado, estado_nombre, avales_validos, contratante, bloque) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(oid, v.wallet, v.hash, version, 2, 'PendienteAvales', 0, null, 1);
    db.prepare('UPDATE hojas_vida SET onchain_id = ? WHERE id = ?').run(oid, hvId);
    return oid;
  }

  return {
    publicarSimulado, config, db, chain, app, server, base, params, login, vincularWallet,
    api: () => request(base),
    cerrar: () => new Promise((res) => server.close(res)),
  };
}

export const contenidoEjemplo = (extra = {}) => ({
  nombres: 'Ana Postulante', profesion: 'Ingeniera de Sistemas', resumen: 'Resumen de prueba',
  experiencia: [{ cargo: 'Dev', empresa: 'ACME', desde: '2020-01', hasta: '2022-01', descripcion: 'Backend' }],
  educacion: [{ titulo: 'Lic. Ing. de Sistemas', institucion: 'UNIVALLE', anio: 2019 }],
  competencias: ['Node.js', 'Solidity', 'SQL'],
  ...extra,
});

// Contenido con todos los campos de 6.2 (T-19).
export const contenidoCompleto = (extra = {}) => contenidoEjemplo({
  especialidad: 'Blockchain',
  conocimientosTecnicos: ['Solidity', 'React'],
  certificaciones: [{ nombre: 'Certified Ethereum Developer', institucion: 'Ethereum Foundation', anio: 2023 }],
  pretensionSalarial: { monto: 9000, moneda: 'BOB' },
  documentos: [],
  ...extra,
});

// Archivos mínimos válidos por tipo (firma binaria correcta).
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('contenido-png')]);
export const PDF = Buffer.from('%PDF-1.4\n%contenido de prueba\n%%EOF');
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('contenido-jpg')]);
