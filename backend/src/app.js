import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import { manejadorErrores, ApiError, asyncH } from './errors.js';
import { crearIdpRouter } from './idp/router.js';
import { crearMiddlewares } from './auth/sesion.js';
import { crearAuthRouter } from './auth/router.js';
import { crearWalletRouter } from './wallet/router.js';
import { crearDocumentosRouter } from './documentos/router.js';
import { crearHvRouter } from './hv/router.js';
import { crearNotificacionesRouter } from './notificaciones/router.js';
import { crearBuscarRouter } from './buscar/router.js';
import { crearAuditoriaRouter } from './auditoria/router.js';

// createApp: solo ensambla Express con dependencias inyectadas. No lee env ni abre sockets.
export function createApp({ db, chain, config }) {
  const app = express();
  app.disable('x-powered-by');

  // IdP simulado: router aislado (sin acceso a `db`).
  app.use('/idp', crearIdpRouter(config));

  const api = express.Router();
  api.use(cors({ origin: config.frontendOrigin }));
  // /documentos trae su propio parser (hasta ~4 MB de base64); el resto se limita a 256 kb.
  const jsonGeneral = express.json({ limit: '256kb' });
  api.use((req, res, next) => (req.path.startsWith('/documentos') ? next() : jsonGeneral(req, res, next)));
  const { requiereSesion, requiereArbitro } = crearMiddlewares({ db, config });

  // Montos leídos del contrato (si no vienen en el deployment), con caché de los valores obtenidos.
  const montos = {};
  async function monto(nombre, deployment) {
    if (deployment?.params?.[nombre] !== undefined) return String(deployment.params[nombre]);
    if (montos[nombre] !== undefined) return montos[nombre];
    try {
      const c = chain?.contrato;
      if (!c) return null;
      const v = await Promise.race([c[nombre](), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000))]);
      montos[nombre] = v.toString();
      return montos[nombre];
    } catch {
      return null;
    }
  }

  api.get('/config', asyncH(async (_req, res) => {
    let deployment = null;
    try { deployment = JSON.parse(fs.readFileSync(config.deploymentFile, 'utf8')); } catch { /* no desplegado */ }
    const desplegado = !!(deployment && deployment.address);
    res.json({
      chainId: config.chainId,
      contractAddress: desplegado ? deployment.address : null,
      abi: desplegado && Array.isArray(deployment.abi) ? deployment.abi : [],
      montoGarantia: desplegado ? await monto('montoGarantia', deployment) : null,
      montoAval: desplegado ? await monto('montoAval', deployment) : null,
      fianzaDenuncia: desplegado ? await monto('fianzaDenuncia', deployment) : null,
      idp: {
        authorizeUrl: `${config.idpIssuer}/authorize`, clientId: config.idpClientId,
        redirectUri: config.idpRedirectUri, scope: config.idpScope,
      },
      devWallet: config.devWallet === true && Number(config.chainId) === 31337,
    });
  }));

  api.get('/salud', asyncH(async (_req, res) => {
    db.prepare('SELECT 1').get();
    let rpc = [];
    try { rpc = (await chain?.estadoRpc?.()) ?? []; } catch { rpc = []; }
    const cursor = db.prepare("SELECT valor FROM indexer_estado WHERE clave = 'cursor'").get();
    const err = db.prepare("SELECT valor FROM indexer_estado WHERE clave = 'ultimo_error'").get();
    res.json({
      db: 'ok',
      rpc,
      indexer: {
        ultimoBloque: cursor ? Number(cursor.valor) : null,
        confirmaciones: config.confirmations,
        habilitado: config.indexerEnabled,
        aviso: db.prepare("SELECT valor FROM indexer_estado WHERE clave = 'aviso'").get()?.valor || null,
        ultimoError: err?.valor || null,
      },
    });
  }));

  api.use(crearAuthRouter({ db, config, requiereSesion }));
  api.use('/wallet', crearWalletRouter({ db, chain, config, requiereSesion }));
  api.use(crearDocumentosRouter({ db, config, requiereSesion }));
  api.use(crearHvRouter({ db, requiereSesion }));
  api.use('/notificaciones', crearNotificacionesRouter({ db, requiereSesion }));
  api.use(crearBuscarRouter({ db, requiereSesion }));
  api.use(crearAuditoriaRouter({ db, requiereSesion, requiereArbitro }));
  api.use((_req, _res, next) => next(new ApiError(404, 'RUTA_NO_ENCONTRADA', 'Ruta no encontrada')));

  app.use('/api', api);
  app.use(manejadorErrores);
  return app;
}
