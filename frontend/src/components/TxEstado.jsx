import { useCallback, useRef, useState } from 'react'
import { useApp } from '../AppContext.jsx'
import { describirError } from '../wallet.js'
import { Check, Loader2, PenLine, XCircle } from 'lucide-react'
import Copiable from './Copiable.jsx'

// Estados: idle -> firmando -> pendiente (hash) -> confirmada (bloque) | fallida (motivo)
export function useTx(alTerminar) {
  const { contrato } = useApp()
  const [estado, setEstado] = useState({ fase: 'idle' })
  const cb = useRef(alTerminar)
  cb.current = alTerminar
  const iface = contrato?.interface

  // envio: () => Promise<TransactionResponse>. Devuelve el receipt o null si falló.
  const ejecutar = useCallback(
    async (envio, etiqueta = '') => {
      setEstado({ fase: 'firmando', etiqueta })
      try {
        const tx = await envio()
        setEstado({ fase: 'pendiente', hash: tx.hash, etiqueta })
        const rec = await tx.wait()
        if (!rec || rec.status === 0) throw new Error('Transacción revertida en cadena')
        setEstado({ fase: 'confirmada', hash: tx.hash, bloque: rec.blockNumber, etiqueta })
        try {
          await cb.current?.(rec)
        } catch {
          /* el refresco no debe romper el estado de la tx */
        }
        return rec
      } catch (e) {
        const d = describirError(e, iface)
        setEstado({ fase: 'fallida', etiqueta, ...d })
        return null
      }
    },
    [iface],
  )

  const reset = useCallback(() => setEstado({ fase: 'idle' }), [])
  const ocupado = estado.fase === 'firmando' || estado.fase === 'pendiente'
  return { estado, ejecutar, ocupado, reset }
}

export function TxEstado({ tx }) {
  const e = tx.estado
  if (e.fase === 'idle') return null
  const pref = e.etiqueta ? `${e.etiqueta}: ` : ''
  if (e.fase === 'firmando')
    return (
      <div className="tx tx-firmando" role="status">
        <PenLine size={16} /> <span>{pref}Esperando firma…</span>
      </div>
    )
  if (e.fase === 'pendiente')
    return (
      <div className="tx tx-pendiente" role="status">
        <Loader2 size={16} className="giro" /> <span>{pref}Pendiente: <Copiable valor={e.hash} a={8} b={6} /></span>
      </div>
    )
  if (e.fase === 'confirmada')
    return (
      <div className="tx tx-confirmada" role="status">
        <Check size={16} /> <span>{pref}Confirmada en bloque {e.bloque} <Copiable valor={e.hash} a={6} b={4} /></span>
      </div>
    )
  return (
    <div className="tx tx-fallida" role="alert">
      <XCircle size={16} />
      <span>
        {pref}{e.rechazada ? e.texto : `Fallida: ${e.texto}`}
        {e.explicacion && <span className="muted"> — {e.explicacion}</span>}
      </span>
    </div>
  )
}

// Botón que ejecuta una acción de transacción y muestra su estado debajo.
export function BotonTx({ tx, onClick, children, clase = '', disabled = false, sinEstado = false, requiereWallet = true }) {
  const { puedeTx } = useApp()
  const bloqueado = disabled || tx.ocupado || (requiereWallet && !puedeTx)
  return (
    <>
      <button
        type="button"
        className={`btn ${clase}`}
        disabled={bloqueado}
        title={requiereWallet && !puedeTx ? 'Conecta y vincula tu billetera en Perfil' : undefined}
        onClick={onClick}
      >
        {tx.ocupado ? <><Loader2 size={14} className="giro" /> Procesando…</> : children}
      </button>
      {!sinEstado && <TxEstado tx={tx} />}
    </>
  )
}
