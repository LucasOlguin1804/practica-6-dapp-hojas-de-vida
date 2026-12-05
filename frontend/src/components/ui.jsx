import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useTx, BotonTx } from './TxEstado.jsx'
import { useApp } from '../AppContext.jsx'
import { estadoNombre } from '../wallet.js'
import { keccak256, toUtf8Bytes } from 'ethers'

export function Tarjeta({ titulo, children, acciones, clase = '' }) {
  return (
    <section className={`card ${clase}`}>
      {(titulo || acciones) && (
        <header className="card-head">
          {titulo && <h2>{titulo}</h2>}
          {acciones && <div className="card-acciones">{acciones}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export const Alerta = ({ tipo = 'info', children }) => <div className={`alerta alerta-${tipo}`}>{children}</div>

const COLOR_ESTADO = {
  Certificada: 'ok', Aprobada: 'ok', Liquidada: 'gris', Cancelada: 'gris',
  NoApta: 'mal', Fraudulenta: 'mal', EnControversia: 'warn', PendienteAvales: 'warn',
  GarantiaDepositada: 'info', Registrada: 'info', Contratada: 'info', EnEvaluacion: 'info',
}
export function EstadoBadge({ estado }) {
  const n = typeof estado === 'string' ? estado : estadoNombre(estado)
  return <span className={`badge badge-${COLOR_ESTADO[n] || 'gris'}`}><span className="badge-punto" />{n}</span>
}

export function Campo({ etiqueta, children }) {
  return (
    <label className="campo">
      <span>{etiqueta}</span>
      {children}
    </label>
  )
}

export const Cargando = ({ texto = 'Cargando…' }) => <p className="muted">{texto}</p>

export const Vacio = ({ children }) => <div className="vacio">{children}</div>

// Acciones de liquidación comunes: liberar garantías / ejecutar penalización.
export function Liquidacion({ onchainId, alTerminar }) {
  const { contrato } = useApp()
  const txLib = useTx(alTerminar)
  const txPen = useTx(alTerminar)
  return (
    <div className="fila-acciones">
      <div>
        <BotonTx tx={txLib} clase="btn-sec" onClick={() => txLib.ejecutar(() => contrato.liberarGarantias(onchainId), 'Liberar garantías')}>
          Liberar garantías
        </BotonTx>
      </div>
      <div>
        <BotonTx tx={txPen} clase="btn-peligro" onClick={() => txPen.ejecutar(() => contrato.ejecutarPenalizacion(onchainId), 'Ejecutar penalización')}>
          Ejecutar penalización
        </BotonTx>
      </div>
    </div>
  )
}

// Impugnar una evaluación con hash de la evidencia (keccak256 del texto).
export function Impugnar({ onchainId, alTerminar }) {
  const { contrato } = useApp()
  const [texto, setTexto] = useState('')
  const tx = useTx(alTerminar)
  const hash = texto.trim() ? keccak256(toUtf8Bytes(texto.trim())) : ''
  return (
    <div>
      <Campo etiqueta="Evidencia (texto; en cadena solo se guarda su hash keccak256)">
        <textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Describe la evidencia de la impugnación" />
      </Campo>
      {hash && <p className="muted">hashEvidencia: <code>{hash}</code></p>}
      <BotonTx tx={tx} clase="btn-peligro" disabled={!hash} onClick={() => tx.ejecutar(() => contrato.impugnarEvaluacion(onchainId, hash), 'Impugnar evaluación')}>
        Impugnar evaluación
      </BotonTx>
    </div>
  )
}

export const EnlaceHistorial = ({ onchainId }) =>
  onchainId === null || onchainId === undefined ? null : (
    <Link className="btn btn-sec" to={`/hv/${onchainId}/historial`}>Ver historial / auditoría</Link>
  )

export function Dato({ k, children }) {
  return (
    <div className="dato">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  )
}
