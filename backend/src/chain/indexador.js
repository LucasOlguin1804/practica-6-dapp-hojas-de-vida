// Indexador de eventos on-chain -> SQLite.
// - Solo procesa bloques con >= CONFIRMATIONS confirmaciones.
// - Idempotente: eventos_chain UNIQUE(tx_hash, log_index) + INSERT OR IGNORE; los efectos
//   (notificaciones) solo se aplican si el evento se insertó por primera vez.
// - Reorg: si el hash guardado del bloque cursor ya no coincide con la cadena, se borran los eventos
//   con block_number > cursor - 2*CONFIRMATIONS, se retrocede el cursor y se reprocesa.
// - Si el RPC falla: se registra el error, el cursor NO avanza y se reintenta en la siguiente vuelta.
import { enTransaccion, ahora } from '../db.js';
import { notificar } from '../notificaciones/servicio.js';
import { ESTADOS } from './estados.js';

const MAX_RANGO = 500;
const CERO = '0x0000000000000000000000000000000000000000';

const plano = (v) => {
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v) || (v && typeof v === 'object' && typeof v.toArray === 'function')) return [...v].map(plano);
  return v;
};
export function argsComoObjeto(log) {
  const out = {};
  (log.fragment?.inputs ?? []).forEach((inp, i) => { out[inp.name || String(i)] = plano(log.args[i]); });
  return out;
}
const low = (a) => (typeof a === 'string' ? a.toLowerCase() : a);

export function crearIndexador({ db, chain, config, log = console }) {
  let timer = null;
  let detenido = true;
  let avisoDeploy = false;
  const confs = config.confirmations;

  const getE = (k) => db.prepare('SELECT valor FROM indexer_estado WHERE clave = ?').get(k)?.valor ?? null;
  const setE = (k, v) => db.prepare('INSERT INTO indexer_estado (clave, valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor').run(k, v === null ? null : String(v));
  const usuarioPorWallet = (w) => (w ? db.prepare('SELECT id FROM usuarios WHERE wallet = ?').get(low(w))?.id ?? null : null);

  function notificarEvento(nombre, args, hv) {
    const base = { onchainId: hv?.onchainId ?? (args.id !== undefined ? Number(args.id) : null) };
    const idStr = base.onchainId !== null ? ` #${base.onchainId}` : '';
    const post = usuarioPorWallet(hv?.postulante);
    const contr = usuarioPorWallet(hv?.contratante);
    const destinos = new Map(); // usuarioId -> mensaje
    const add = (uid, msg) => { if (uid && !destinos.has(uid)) destinos.set(uid, msg); };
    switch (nombre) {
      case 'AvalRegistrado': add(post, `Se registró un aval en su hoja de vida${idStr} (${args.avalesValidos} válidos)`); break;
      case 'ProfesionalContratado': add(post, `Fue contratado: su hoja de vida${idStr} entró en evaluación`); add(contr, `Contrató al profesional de la hoja de vida${idStr}`); break;
      case 'EvaluacionRegistrada': add(post, `Se registró una evaluación de su hoja de vida${idStr}`); add(contr, `Evaluación registrada para la hoja de vida${idStr}`); break;
      case 'GarantiaLiberada': add(usuarioPorWallet(args.beneficiario), `Se liberó una garantía (hoja de vida${idStr})`); break;
      case 'PenalizacionEjecutada': add(usuarioPorWallet(args.penalizado), `Se ejecutó una penalización (hoja de vida${idStr})`); add(post, `Penalización ejecutada en su hoja de vida${idStr}`); break;
      case 'EvaluacionImpugnada':
        for (const a of db.prepare('SELECT id FROM usuarios WHERE es_arbitro = 1').all()) add(a.id, `Nueva evaluación impugnada que requiere arbitraje (hoja de vida${idStr})`);
        break;
      default: return;
    }
    for (const [uid, msg] of destinos) notificar(db, uid, nombre.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase(), msg, base);
  }

  function aplicarProyeccion(hv, bloque) {
    db.prepare(`INSERT INTO hv_onchain (onchain_id, postulante, hash_documento, version, estado, estado_nombre, avales_validos, contratante, bloque, garantia_wei)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(onchain_id) DO UPDATE SET postulante=excluded.postulante, hash_documento=excluded.hash_documento,
        version=excluded.version, estado=excluded.estado, estado_nombre=excluded.estado_nombre,
        avales_validos=excluded.avales_validos, contratante=excluded.contratante, bloque=excluded.bloque,
        garantia_wei=excluded.garantia_wei`)
      .run(hv.onchainId, hv.postulante, hv.hashDocumento, hv.version, hv.estado, ESTADOS[hv.estado] ?? `Estado${hv.estado}`, hv.avalesValidos, hv.contratante, bloque, hv.garantiaWei ?? '0');
  }

  // HojaVidaRegistrada: vincula hojas_vida.onchain_id (hash de alguna versión + dueño con esa wallet).
  function vincularHv(onchainId, postulante, hashDocumento) {
    const fila = db.prepare(`
      SELECT h.id FROM hojas_vida h
      JOIN usuarios u ON u.id = h.usuario_id
      JOIN hv_versiones v ON v.hv_id = h.id
      WHERE u.wallet = ? AND v.hash = ? AND (h.onchain_id IS NULL OR h.onchain_id = ?)
      ORDER BY h.id LIMIT 1`).get(low(postulante), String(hashDocumento).toLowerCase(), onchainId);
    if (fila) db.prepare('UPDATE hojas_vida SET onchain_id = ? WHERE id = ?').run(onchainId, fila.id);
  }

  // Garantía en custodia = depósito del postulante + avales depositados (el contrato los pone en 0 al liberarlos).
  async function leerGarantia(contrato, id, blockTag, h) {
    let total = BigInt(h.deposito ?? 0);
    if (typeof contrato.obtenerAvales === 'function') {
      for (const a of await contrato.obtenerAvales(id, { blockTag })) total += BigInt(a.monto ?? 0);
    }
    return total.toString();
  }

  async function leerHv(contrato, id, blockTag) {
    const h = await contrato.obtenerHojaVida(id, { blockTag });
    return {
      garantiaWei: await leerGarantia(contrato, id, blockTag, h),
      onchainId: Number(h.id), postulante: low(h.postulante), hashDocumento: String(h.hashDocumento).toLowerCase(),
      version: Number(h.version), estado: Number(h.estado), avalesValidos: Number(h.avalesValidos),
      contratante: low(h.contratante) === CERO ? null : low(h.contratante),
    };
  }

  // Una vuelta del bucle. Devuelve { avanzo, mas }. Lanza si el RPC falla.
  async function vuelta() {
    if (!chain.contrato) {
      if (!avisoDeploy) { log.warn?.('[indexador] Contrato no desplegado (falta deployments); esperando...'); avisoDeploy = true; }
      return { avanzo: false, mas: false };
    }
    avisoDeploy = false;
    const contrato = chain.contrato;
    const provider = chain.provider;
    const deployBlock = Number(chain.deployment?.deployBlock ?? 0);

    const reiniciar = (dir, aviso) => enTransaccion(db, () => {
      db.exec('DELETE FROM eventos_chain; DELETE FROM hv_onchain; UPDATE hojas_vida SET onchain_id = NULL;');
      if (dir) setE('contract_address', dir);
      setE('cursor', deployBlock - 1); setE('cursor_hash', '');
      setE('aviso', aviso ?? '');
    });

    // Si cambió el contrato (redeploy local), se reinicia la proyección.
    const dir = chain.deployment?.address?.toLowerCase() ?? null;
    if (dir && getE('contract_address') !== dir) reiniciar(dir, 'Contrato redesplegado: proyección reiniciada.');
    let cursor = getE('cursor') === null ? deployBlock - 1 : Number(getE('cursor'));

    // Nodo reiniciado con la misma dirección: la cadena es más corta que el cursor.
    const head = await provider.getBlockNumber();
    if (head < cursor) {
      const aviso = `La cadena (bloque ${head}) está por detrás del cursor (${cursor}): nodo reiniciado; proyección reiniciada.`;
      log.warn?.(`[indexador] ${aviso}`);
      reiniciar(null, aviso);
      cursor = deployBlock - 1;
    }

    // Detección de reorg.
    const hashGuardado = getE('cursor_hash');
    if (cursor >= 0 && hashGuardado) {
      const b = await provider.getBlock(cursor);
      if (!b || b.hash !== hashGuardado) {
        const nuevo = Math.max(cursor - 2 * confs, deployBlock - 1);
        const bn = nuevo >= 0 ? await provider.getBlock(nuevo) : null;
        log.warn?.(`[indexador] Reorg detectado en bloque ${cursor}; retrocediendo a ${nuevo}`);
        enTransaccion(db, () => {
          db.prepare('DELETE FROM eventos_chain WHERE block_number > ?').run(nuevo);
          setE('cursor', nuevo); setE('cursor_hash', bn?.hash ?? '');
        });
        cursor = nuevo;
      }
    }

    const seguro = head - confs;
    const desde = cursor + 1;
    const hasta = Math.min(seguro, desde + MAX_RANGO - 1);
    if (desde > hasta) return { avanzo: false, mas: false };

    const logs = (await contrato.queryFilter('*', desde, hasta)).filter((l) => l.fragment || l.eventName);
    const bloqueHasta = await provider.getBlock(hasta);
    const ids = [...new Set(logs.map((l) => argsComoObjeto(l).id).filter((x) => x !== undefined))];
    const proyecciones = new Map();
    for (const id of ids) proyecciones.set(String(id), await leerHv(contrato, BigInt(id), hasta));

    enTransaccion(db, () => {
      for (const l of logs) {
        const nombre = l.eventName ?? l.fragment.name;
        const args = argsComoObjeto(l);
        const hvId = args.id !== undefined ? Number(args.id) : null;
        const info = db.prepare(`INSERT OR IGNORE INTO eventos_chain (block_number, block_hash, tx_hash, log_index, nombre, hv_onchain_id, args_json)
          VALUES (?,?,?,?,?,?,?)`).run(l.blockNumber, l.blockHash, l.transactionHash, l.index, nombre, hvId, JSON.stringify(args));
        if (nombre === 'HojaVidaRegistrada') vincularHv(hvId, args.postulante, args.hashDocumento);
        if (info.changes > 0) notificarEvento(nombre, args, hvId !== null ? proyecciones.get(String(args.id)) : null);
      }
      for (const hv of proyecciones.values()) aplicarProyeccion(hv, hasta);
      setE('cursor', hasta); setE('cursor_hash', bloqueHasta?.hash ?? '');
      setE('ultimo_error', ''); setE('actualizado_en', ahora());
    });
    return { avanzo: true, mas: hasta < seguro, eventos: logs.length };
  }

  async function ciclo() {
    if (detenido) return;
    try {
      let r;
      do { r = await vuelta(); } while (r.mas && !detenido);
    } catch (e) {
      const msg = e?.shortMessage ?? e?.message ?? String(e);
      log.error?.(`[indexador] Error (se reintentará): ${msg}`);
      try { setE('ultimo_error', msg); } catch { /* ignorar */ }
    }
    if (!detenido) timer = setTimeout(ciclo, config.indexerPollMs);
  }

  return {
    vuelta,
    iniciar() { if (!detenido) return; detenido = false; ciclo(); },
    detener() { detenido = true; if (timer) clearTimeout(timer); timer = null; },
  };
}
