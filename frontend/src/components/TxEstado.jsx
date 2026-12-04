import { useCallback, useRef, useState } from 'react'
import { useApp } from '../AppContext.jsx'
import { describirError } from '../wallet.js'
import { acortar } from '../util.js'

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
  if (e.fase === 'firmando') return <div className="tx tx-firmando">{pref}Esperando firma…</div>
  if (e.fase === 'pendiente')
    return (
      <div className="tx tx-pendiente">
        {pref}Pendiente: <code title={e.hash}>{acortar(e.hash, 8, 6)}</code>
      </div>
    )
  if (e.fase === 'confirmada')
    return (
      <div className="tx tx-confirmada">
        {pref}Confirmada en bloque {e.bloque} <code title={e.hash}>{acortar(e.hash, 6, 4)}</code>
      </div>
    )
  return (
    <div className="tx tx-fallida">
      {pref}{e.rechazada ? e.texto : `Fallida: ${e.texto}`}
      {e.explicacion && <span className="muted"> — {e.explicacion}</span>}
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
        {tx.ocupado ? 'Procesando…' : children}
      </button>
      {!sinEstado && <TxEstado tx={tx} />}
    </>
  )
}
