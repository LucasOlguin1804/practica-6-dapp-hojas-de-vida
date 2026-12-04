import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { Alerta, EstadoBadge, Tarjeta } from '../components/ui.jsx'
import { acortar, fmtFecha } from '../util.js'

const resumirArgs = (args) => {
  if (!args) return ''
  const s = JSON.stringify(args)
  return s.length > 140 ? s.slice(0, 140) + '…' : s
}

export default function Historial() {
  const { onchainId } = useParams()
  const { lector } = useApp()
  const [hist, setHist] = useState(null)
  const [audit, setAudit] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const h = await lector.consultarHistorial(onchainId)
        if (vivo) setHist(h.map((r) => ({ estado: Number(r.estado), actor: r.actor, timestamp: Number(r.timestamp) })))
      } catch (e) {
        if (vivo) setError(`Historial en cadena: ${e?.shortMessage || e.message}`)
      }
      try {
        const a = await api.auditoria(onchainId)
        if (vivo) setAudit(a)
      } catch (e) {
        if (vivo) setError((prev) => `${prev ? prev + ' | ' : ''}Auditoría: ${mensajeError(e)}`)
      }
    })()
    return () => {
      vivo = false
    }
  }, [onchainId, lector])

  return (
    <>
      <h1>Historial de la hoja de vida #{onchainId}</h1>
      {error && <Alerta tipo="mal">{error}</Alerta>}

      <Tarjeta titulo="Transiciones de estado (en cadena)">
        {hist === null && <p className="muted">Cargando…</p>}
        {hist && (
          <table className="tabla">
            <thead><tr><th>#</th><th>Estado</th><th>Actor</th><th>Fecha</th></tr></thead>
            <tbody>
              {hist.map((r, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td><EstadoBadge estado={r.estado} /></td>
                  <td><code title={r.actor}>{acortar(r.actor)}</code></td>
                  <td>{fmtFecha(r.timestamp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>

      <Tarjeta titulo="Eventos indexados (auditoría)">
        {audit === null && <p className="muted">Cargando…</p>}
        {audit && audit.eventos?.length === 0 && <p className="muted">Sin eventos indexados todavía.</p>}
        {audit?.eventos?.length > 0 && (
          <table className="tabla">
            <thead><tr><th>Bloque</th><th>Evento</th><th>Argumentos</th><th>Tx</th><th>Confirmado</th></tr></thead>
            <tbody>
              {audit.eventos.map((e) => (
                <tr key={`${e.txHash}-${e.logIndex}`}>
                  <td>{e.bloque}</td>
                  <td><b>{e.nombre}</b></td>
                  <td className="args">{resumirArgs(e.args)}</td>
                  <td><code title={e.txHash}>{acortar(e.txHash, 8, 6)}</code></td>
                  <td>{e.confirmado ? <span className="badge badge-ok">sí</span> : <span className="badge badge-warn">pendiente</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>

      {audit?.acciones?.length > 0 && (
        <Tarjeta titulo="Acciones fuera de cadena">
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Acción</th><th>Usuario</th><th>Detalle</th></tr></thead>
            <tbody>
              {audit.acciones.map((a, i) => (
                <tr key={i}>
                  <td>{a.creadoEn ? new Date(a.creadoEn).toLocaleString() : ''}</td>
                  <td>{a.accion}</td>
                  <td>{typeof a.usuario === 'object' ? JSON.stringify(a.usuario) : a.usuario}</td>
                  <td className="args">{typeof a.detalle === 'object' ? resumirArgs(a.detalle) : a.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      )}
    </>
  )
}
