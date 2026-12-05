import { useCallback, useEffect, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx } from '../components/TxEstado.jsx'
import { Alerta, Dato, EnlaceHistorial, EstadoBadge, Tarjeta } from '../components/ui.jsx'
import { useOnchain } from '../hooks.js'
import { acortar, fmtEth } from '../util.js'

function Controversia({ item, alTerminar }) {
  const { contrato } = useApp()
  const oid = item.onchainId ?? item.hvOnchainId ?? item.id
  const { hoja, avales, recargar } = useOnchain(oid)
  const [evidencias, setEvidencias] = useState(null)
  const txSi = useTx(async () => { await recargar(); await alTerminar() })
  const txNo = useTx(async () => { await recargar(); await alTerminar() })

  useEffect(() => {
    // Evidencia: del propio item si viene, o de los eventos indexados.
    const propias = item.evidencias ?? item.evidencia
    if (propias) {
      setEvidencias(Array.isArray(propias) ? propias : [propias])
      return
    }
    api.auditoria(oid)
      .then((a) => setEvidencias(a.eventos.filter((e) => e.nombre === 'EvaluacionImpugnada').map((e) => e.args)))
      .catch(() => setEvidencias([]))
  }, [item, oid])

  const txt = (ev) => (typeof ev === 'string' ? ev : JSON.stringify(ev))

  return (
    <Tarjeta titulo={`Hoja de vida #${oid}`} acciones={hoja && <EstadoBadge estado={hoja.estado} />}>
      {hoja && (
        <dl className="datos">
          <Dato k="Postulante"><code>{acortar(hoja.postulante)}</code></Dato>
          <Dato k="Contratante"><code>{acortar(hoja.contratante)}</code></Dato>
          <Dato k="Depósito del postulante">{fmtEth(hoja.deposito)}</Dato>
          <Dato k="Avales válidos">{hoja.avalesValidos} / {hoja.totalInvitados}</Dato>
          <Dato k="Garantes">{avales.map((a) => acortar(a.garante)).join(', ') || '—'}</Dato>
        </dl>
      )}
      <h3>Evidencia (hash)</h3>
      {evidencias === null && <p className="muted">Cargando…</p>}
      {evidencias?.length === 0 && <div className="vacio">Sin evidencia indexada.</div>}
      {evidencias?.map((ev, i) => <pre key={i} className="pre">{txt(ev)}</pre>)}
      <div className="fila-acciones">
        <div>
          <BotonTx tx={txSi} clase="btn-peligro" onClick={() => txSi.ejecutar(() => contrato.resolverControversia(oid, true), 'Confirmar fraude')}>
            Confirmar fraude
          </BotonTx>
        </div>
        <div>
          <BotonTx tx={txNo} onClick={() => txNo.ejecutar(() => contrato.resolverControversia(oid, false), 'Rechazar fraude')}>
            Descartar fraude
          </BotonTx>
        </div>
        <EnlaceHistorial onchainId={oid} />
      </div>
    </Tarjeta>
  )
}

export default function Arbitro() {
  const { usuario } = useApp()
  const [lista, setLista] = useState(null)
  const [error, setError] = useState(null)

  const cargar = useCallback(async () => {
    try {
      setLista(await api.controversias())
      setError(null)
    } catch (e) {
      setError(mensajeError(e))
    }
  }, [])

  useEffect(() => {
    if (!usuario.esArbitro) return
    cargar()
    const t = setInterval(cargar, 10000)
    return () => clearInterval(t)
  }, [cargar, usuario.esArbitro])

  if (!usuario.esArbitro) return <Alerta tipo="warn">Esta sección es solo para el árbitro.</Alerta>

  return (
    <>
      <h1>Panel del árbitro</h1>
      <p className="muted">Controversias abiertas: revisa las partes y la evidencia y resuelve.</p>
      {error && <Alerta tipo="mal">{error}</Alerta>}
      {lista === null && <p className="muted">Cargando…</p>}
      {lista?.length === 0 && <Alerta>No hay controversias pendientes.</Alerta>}
      {lista?.map((it, i) => <Controversia key={it.onchainId ?? it.id ?? i} item={it} alTerminar={cargar} />)}
    </>
  )
}
