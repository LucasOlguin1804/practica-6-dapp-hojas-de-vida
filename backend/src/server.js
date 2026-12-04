import dotenv from 'dotenv';
import path from 'node:path';
import { RAIZ_BACKEND, cargarConfig } from './config.js';
import { abrirDb } from './db.js';
import { createApp } from './app.js';
import { crearServicioCadena } from './chain/servicio.js';
import { crearIndexador } from './chain/indexador.js';

dotenv.config({ path: path.join(RAIZ_BACKEND, '.env'), quiet: true });
const config = cargarConfig(process.env);

const db = abrirDb(config.dbPath);
const chain = crearServicioCadena(config);
const app = createApp({ db, chain, config });

const server = app.listen(config.port, () => {
  console.log(`[backend] API en http://localhost:${config.port}/api  |  IdP en ${config.idpIssuer}`);
  console.log(`[backend] RPC: ${config.rpcUrls.join(', ')} (chainId ${config.chainId})`);
});

let indexador = null;
if (config.indexerEnabled) {
  indexador = crearIndexador({ db, chain, config });
  indexador.iniciar();
} else {
  console.warn('[backend] Indexador deshabilitado (INDEXER_ENABLED=false)');
}

// Errores de red sueltos de ethers no deben tumbar el servidor.
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e?.shortMessage ?? e?.message ?? e));

const apagar = () => {
  indexador?.detener();
  chain.destruir?.();
  server.close(() => { try { db.close(); } catch { /* ignorar */ } process.exit(0); });
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);
