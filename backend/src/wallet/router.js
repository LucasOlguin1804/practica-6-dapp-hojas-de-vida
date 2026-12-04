import express from 'express';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import { ApiError, asyncH } from '../errors.js';
import { ahora, enTransaccion } from '../db.js';
import { auditar } from '../auditoria/servicio.js';
import { toUsuario } from '../auth/usuario.js';

const TTL_NONCE_MS = 5 * 60 * 1000;

export const mensajeVinculacion = ({ usuarioId, address, nonce, emitido }) =>
  `Vincular billetera a DApp Hojas de Vida\nUsuario: ${usuarioId}\nBilletera: ${address}\nNonce: ${nonce}\nEmitido: ${emitido}`;

// HMAC-SHA256(sal, CI): no se puede revertir por fuerza bruta sin conocer la sal. Cabe en bytes32.
export const calcularIdentidadHash = (salt, ci) => `0x${crypto.createHmac('sha256', String(salt)).update(String(ci)).digest('hex')}`;

// Traduce un error de la cadena a la respuesta HTTP correspondiente.
function errorDeCadena(e) {
  const txt = `${e?.revert?.name ?? ''} ${e?.errorName ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? ''} ${e?.data ?? ''}`;
  if (/WalletYaRegistrada|IdentidadYaRegistrada/.test(txt)) {
    return { status: 409, error: 'WALLET_YA_VINCULADA', mensaje: 'La billetera o la identidad ya están registradas en la cadena', motivo: 'YA_REGISTRADA_EN_CADENA' };
  }
  return { status: 503, error: 'CHAIN_NO_DISPONIBLE', mensaje: 'No se pudo registrar la identidad en la cadena; intente de nuevo', motivo: 'CHAIN_NO_DISPONIBLE' };
}

export function crearWalletRouter({ db, chain, config, requiereSesion }) {
  const r = express.Router();
  r.use(requiereSesion);

  r.post('/nonce', asyncH(async (req, res) => {
    const addr = req.body?.address;
    if (typeof addr !== 'string' || !ethers.isAddress(addr)) throw new ApiError(400, 'DIRECCION_INVALIDA', 'Dirección de billetera inválida');
    const address = addr.toLowerCase();
    const nonce = crypto.randomBytes(16).toString('hex');
    const emitido = ahora();
    const mensaje = mensajeVinculacion({ usuarioId: req.usuario.id, address, nonce, emitido });
    const expira = Date.now() + TTL_NONCE_MS;
    db.prepare('INSERT INTO nonces_wallet (nonce, usuario_id, address, mensaje, expira, usado, creado_en) VALUES (?,?,?,?,?,0,?)')
      .run(nonce, req.usuario.id, address, mensaje, expira, emitido);
    res.json({ nonce, mensaje, expiraEn: new Date(expira).toISOString() });
  }));

  r.post('/vincular', asyncH(async (req, res) => {
    const { address: addr, firma } = req.body ?? {};
    if (typeof addr !== 'string' || !ethers.isAddress(addr)) throw new ApiError(400, 'DIRECCION_INVALIDA', 'Dirección de billetera inválida');
    if (typeof firma !== 'string' || !firma) throw new ApiError(400, 'FIRMA_INVALIDA', 'Falta la firma');
    const address = addr.toLowerCase();
    const u = req.usuario;

    const rechazar = (status, error, mensaje, motivo = error) => {
      auditar(db, { usuarioId: u.id, accion: 'WALLET_RECHAZADA', entidad: 'usuario', entidadId: u.id, detalle: { address, motivo } });
      throw new ApiError(status, error, mensaje);
    };

    const n = db.prepare(
      'SELECT * FROM nonces_wallet WHERE usuario_id = ? AND address = ? AND usado = 0 AND expira > ? ORDER BY id DESC LIMIT 1',
    ).get(u.id, address, Date.now());
    if (!n) rechazar(400, 'NONCE_INVALIDO', 'Nonce inexistente, usado o expirado: solicite uno nuevo');

    let firmante;
    try { firmante = ethers.verifyMessage(n.mensaje, firma).toLowerCase(); } catch { firmante = null; }
    if (firmante !== address) rechazar(400, 'FIRMA_INVALIDA', 'La firma no corresponde a la billetera indicada');

    const actual = db.prepare('SELECT wallet FROM usuarios WHERE id = ?').get(u.id);
    if (actual.wallet) rechazar(409, 'USUARIO_YA_TIENE_WALLET', 'El usuario ya tiene una billetera vinculada');
    const dueno = db.prepare('SELECT id FROM usuarios WHERE wallet = ?').get(address);
    if (dueno) rechazar(409, 'WALLET_YA_VINCULADA', 'La billetera ya está vinculada a otro usuario');

    const identidadHash = calcularIdentidadHash(config.identitySalt, u.ci);
    const vinculadaEn = ahora();
    // Reserva atómica y síncrona (evita carreras); si la cadena falla se revierte abajo.
    try {
      enTransaccion(db, () => {
        const info = db.prepare('UPDATE usuarios SET wallet = ?, identidad_hash = ?, wallet_vinculada_en = ? WHERE id = ? AND wallet IS NULL')
          .run(address, identidadHash, vinculadaEn, u.id);
        if (!info.changes) throw new ApiError(409, 'USUARIO_YA_TIENE_WALLET', 'El usuario ya tiene una billetera vinculada');
        db.prepare('UPDATE nonces_wallet SET usado = 1 WHERE id = ?').run(n.id);
      });
    } catch (e) {
      if (e instanceof ApiError) rechazar(e.status, e.error, e.message);
      if (/UNIQUE/i.test(String(e?.message))) rechazar(409, 'WALLET_YA_VINCULADA', 'La billetera ya está vinculada a otro usuario');
      throw e;
    }

    let resultado;
    try {
      resultado = await chain.registrarIdentidad(address, identidadHash);
    } catch (e) {
      // Idempotencia: si la cadena ya tiene exactamente esta identidad para esta wallet, es un éxito.
      if (/WalletYaRegistrada|IdentidadYaRegistrada/.test(`${e?.revert?.name ?? ''} ${e?.errorName ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? ''} ${e?.data ?? ''}`)) {
        let actual = null;
        try { actual = await chain.identidadDe?.(address); } catch { /* sin lectura: se trata como conflicto */ }
        if (actual && String(actual).toLowerCase() === identidadHash.toLowerCase()) {
          resultado = { txHash: null, yaRegistrada: true };
        }
      }
      if (resultado) {
        auditar(db, { usuarioId: u.id, accion: 'WALLET_VINCULADA', entidad: 'usuario', entidadId: u.id, detalle: { address, identidadHash, txHash: null, idempotente: true } });
        return res.json(toUsuario(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(u.id)));
      }
      enTransaccion(db, () => {
        db.prepare('UPDATE usuarios SET wallet = NULL, identidad_hash = NULL, wallet_vinculada_en = NULL WHERE id = ? AND wallet = ?').run(u.id, address);
        db.prepare('UPDATE nonces_wallet SET usado = 0 WHERE id = ?').run(n.id);
      });
      const m = errorDeCadena(e);
      console.error('[wallet] registrarIdentidad falló:', e?.shortMessage ?? e?.message ?? e);
      auditar(db, { usuarioId: u.id, accion: 'WALLET_RECHAZADA', entidad: 'usuario', entidadId: u.id, detalle: { address, motivo: m.motivo } });
      throw new ApiError(m.status, m.error, m.mensaje);
    }

    auditar(db, { usuarioId: u.id, accion: 'WALLET_VINCULADA', entidad: 'usuario', entidadId: u.id, detalle: { address, identidadHash, txHash: resultado?.txHash ?? null } });
    res.json(toUsuario(db.prepare('SELECT * FROM usuarios WHERE id = ?').get(u.id)));
  }));

  return r;
}
