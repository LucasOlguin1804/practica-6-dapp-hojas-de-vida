import fs from 'node:fs';
import { ethers } from 'ethers';

const TIMEOUT_SALUD_MS = 1500;

// Servicio de cadena: FallbackProvider sobre RPC_URLS, contrato (si hay deployment) y firmante verificador.
export function crearServicioCadena(config, log = console) {
  const { rpcUrls, chainId } = config;
  const crearProveedor = (u) => new ethers.JsonRpcProvider(u, chainId, { staticNetwork: true });

  const provider = new ethers.FallbackProvider(
    rpcUrls.map((u, i) => ({ provider: crearProveedor(u), priority: i + 1, stallTimeout: 1500, weight: 1 })),
    chainId,
    { quorum: 1 },
  );
  const signer = new ethers.Wallet(config.verifierPrivateKey, provider);

  // Proveedores individuales para /api/salud (estado por URL).
  const individuales = rpcUrls.map((u) => ({ url: u, provider: crearProveedor(u) }));

  let deployment = null;
  let contrato = null;
  let contratoFirmante = null;

  // Intenta cargar deployments/*.json; si no existe devuelve false sin lanzar.
  function cargarDeployment() {
    if (contrato) return true;
    try {
      const d = JSON.parse(fs.readFileSync(config.deploymentFile, 'utf8'));
      if (!d.address || !Array.isArray(d.abi)) return false;
      deployment = d;
      contrato = new ethers.Contract(d.address, d.abi, provider);
      contratoFirmante = contrato.connect(signer);
      return true;
    } catch {
      return false;
    }
  }
  cargarDeployment();

  async function estadoRpc() {
    return Promise.all(individuales.map(async ({ url, provider: p }) => {
      try {
        const blockNumber = await Promise.race([
          p.getBlockNumber(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_SALUD_MS)),
        ]);
        return { url, ok: true, blockNumber };
      } catch (e) {
        return { url, ok: false, blockNumber: null, error: e?.shortMessage ?? e?.message ?? String(e) };
      }
    }));
  }

  // Las escrituras NO pasan por el FallbackProvider: este difunde la tx a todos los RPC y, si varias
  // URLs apuntan al mismo nodo (127.0.0.1 y localhost), la segunda falla con "nonce has already been used".
  // Se prueba cada URL en orden y solo se pasa a la siguiente si el fallo no es una reversión del contrato.
  async function registrarIdentidad(wallet, identidadHash) {
    if (!cargarDeployment()) throw new Error('Contrato no desplegado (falta el archivo de deployment)');
    let ultimo;
    for (const { provider: p } of individuales) {
      let tx = null;
      try {
        const c = contrato.connect(new ethers.Wallet(config.verifierPrivateKey, p));
        tx = await c.registrarIdentidad(wallet, identidadHash);
      } catch (e) {
        ultimo = e;
        if (e?.code === 'CALL_EXCEPTION' || e?.revert || e?.errorName) throw e;
        continue; // no se obtuvo hash: es seguro probar con la siguiente URL
      }
      // Ya hay tx.hash: no se reenvía a otra URL, solo se espera el recibo (máx. 30 s).
      const receipt = await tx.wait(1, 30000);
      return { txHash: tx.hash, blockNumber: receipt?.blockNumber ?? null };
    }
    throw ultimo;
  }

  async function identidadDe(wallet) {
    if (!cargarDeployment()) throw new Error('Contrato no desplegado');
    return contrato.identidadDe(wallet);
  }

  function destruir() {
    try { provider.destroy(); } catch { /* ignorar */ }
    for (const { provider: p } of individuales) { try { p.destroy(); } catch { /* ignorar */ } }
  }

  if (!contrato) log.warn?.(`[chain] Archivo de deployment no encontrado (${config.deploymentFile}); contrato no disponible aún.`);

  return {
    provider, signer, estadoRpc, registrarIdentidad, identidadDe, cargarDeployment, destruir,
    get contrato() { cargarDeployment(); return contrato; },
    get deployment() { cargarDeployment(); return deployment; },
  };
}
