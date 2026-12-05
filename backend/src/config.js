import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ_BACKEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const resolver = (p) => (p === ':memory:' || path.isAbsolute(p) ? p : path.resolve(RAIZ_BACKEND, p));

// Sal de identidad (anti-sybil). Con CHAIN_ID 31337 y sin IDENTITY_SALT se genera una aleatoria y se
// persiste en backend/data/identity-salt.txt (gitignored). En cualquier otra red es obligatoria.
function resolverSal(valor, chainId, dbPath) {
  if (valor) return valor;
  if (Number(chainId) !== 31337) {
    throw new Error('Falta IDENTITY_SALT: es obligatoria cuando CHAIN_ID no es 31337 (red local).');
  }
  if (dbPath === ':memory:') return crypto.randomBytes(32).toString('hex');
  const archivo = path.join(RAIZ_BACKEND, 'data', 'identity-salt.txt');
  try {
    const previa = fs.readFileSync(archivo, 'utf8').trim();
    if (previa) return previa;
  } catch { /* se genera abajo */ }
  const sal = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, sal, { mode: 0o600 });
  console.warn(`[config] IDENTITY_SALT no definida: se generó una sal aleatoria local en ${archivo} (solo desarrollo).`);
  return sal;
}

// Construye la configuración a partir de un objeto tipo process.env (inyectable en pruebas).
export function cargarConfig(env = process.env) {
  const e = (k, d) => (env[k] !== undefined && env[k] !== '' ? env[k] : d);
  const chainId = Number(e('CHAIN_ID', '31337'));
  const dbPath = resolver(e('DB_PATH', './data/app.db'));
  const issuer = e('IDP_ISSUER', 'http://localhost:4000/idp');
  return {
    port: Number(e('PORT', '4000')),
    dbPath,
    rpcUrls: e('RPC_URLS', 'http://127.0.0.1:8545,http://localhost:8545')
      .split(',').map((s) => s.trim()).filter(Boolean),
    chainId,
    // Archivos de respaldo (off-chain). Con BD en memoria (pruebas) se usa un directorio temporal propio.
    documentosDir: e('DOCUMENTOS_DIR') ? resolver(e('DOCUMENTOS_DIR'))
      : dbPath === ':memory:' ? path.join(os.tmpdir(), `hv-documentos-${crypto.randomBytes(6).toString('hex')}`)
        : path.resolve(RAIZ_BACKEND, 'data', 'documentos'),
    deploymentFile: resolver(e('DEPLOYMENT_FILE', '../deployments/localhost.json')),
    verifierPrivateKey: e('VERIFIER_PRIVATE_KEY', '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'),
    confirmations: Number(e('CONFIRMATIONS', '2')),
    indexerEnabled: e('INDEXER_ENABLED', 'true') !== 'false',
    indexerPollMs: Number(e('INDEXER_POLL_MS', '2000')),
    sessionSecret: e('SESSION_SECRET', 'cambiar-en-local'),
    identitySalt: resolverSal(e('IDENTITY_SALT', ''), chainId, dbPath),
    idpIssuer: issuer, // se lee de forma perezosa; las pruebas lo reasignan al puerto efímero
    idpClientId: e('IDP_CLIENT_ID', 'dapp-hojas-vida'),
    idpClientSecret: e('IDP_CLIENT_SECRET', 'secreto-demo'),
    idpRedirectUri: e('IDP_REDIRECT_URI', 'http://localhost:5173/callback'),
    idpScope: 'openid profile',
    arbitroCis: e('ARBITRO_CIS', '1000006').split(',').map((s) => s.trim()).filter(Boolean),
    frontendOrigin: e('FRONTEND_ORIGIN', 'http://localhost:5173'),
    devWallet: e('DEV_WALLET', 'true') === 'true',
  };
}
