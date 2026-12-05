import { useCallback, useEffect, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx } from '../components/TxEstado.jsx'
import LineaTiempo from '../components/LineaTiempo.jsx'
import { Alerta, Dato, EnlaceHistorial, EstadoBadge, Impugnar, Liquidacion, Tarjeta } from '../components/ui.jsx'
import { FichaCampos } from '../components/HvFicha.jsx'
import { useOnchain } from '../hooks.js'
import { acortar, fmtEth, fmtFecha, mismaDir } from '../util.js'

function Revision({ inv, onVolver }) {
  const { contrato, config, wallet } = useApp()
  const hvId = inv.hvId ?? inv.hv_id ?? inv.hv?.id
  const [detalle, setDetalle] = useState(null)
  const [error, setError] = useState(null)
  const [marcadas, setMarcadas] = useState({})
  const [prep, setPrep] = useState(null)

  const oid = detalle?.onchainId ?? inv.onchainId ?? inv.hv?.onchainId ?? null
  const { hoja, avales, recargar } = useOnchain(oid)
  const txCert = useTx(recargar)
  const txAval = useTx(recargar)

  useEffect(() => {
    api.hv(hvId).then(setDetalle).catch((e) => setError(mensajeError(e)))
  }, [hvId])

  const competencias = detalle?.contenido?.competencias || []
  const seleccion = competencias.filter((c) => marcadas[c])
  const miAval = avales.find((a) => mismaDir(a.garante, wallet?.address))

  const certificar = async () => {
    // 1) backend prepara hashes y mensaje; 2) el garante firma; 3) backend registra; 4) tx en cadena.
    const rec = await txCert.ejecutar(async () => {
      const p = await api.declaracionPreparar(hvId, seleccion)
      setPrep(p)
      const firma = await wallet.signer.signMessage(p.mensaje)
      await api.declaracionEnviar(hvId, seleccion, firma)
      return contrato.certificarCompetencias(oid, p.hashDocumento, p.hashCompetencias)
    }, 'Certificar competencias')
    return rec
  }

  const c = detalle?.contenido
  return (
    <>
      <div className="fila-acciones"><button className="btn btn-sec btn-sm" onClick={onVolver}>← Volver a invitaciones</button></div>
      {error && <Alerta tipo="mal">{error}</Alerta>}
      {!detalle && !error && <p className="muted">Cargando hoja de vida…</p>}
      {detalle && (
        <>
          <Tarjeta titulo={`Hoja de vida de ${c?.nombres || ''}`} acciones={hoja && <EstadoBadge estado={hoja.estado} />}>
            {hoja && <LineaTiempo estado={hoja.estado} />}
            <p><b>{c?.profesion}</b></p>
            <p>{c?.resumen}</p>
            <h3>Experiencia</h3>
            <ul className="lista-simple">
              {(c?.experiencia || []).map((x, i) => <li key={i}><b>{x.cargo}</b> en {x.empresa} ({x.desde} – {x.hasta}). {x.descripcion}</li>)}
              {!c?.experiencia?.length && <li className="muted">—</li>}
            </ul>
            <h3>Educación</h3>
            <ul className="lista-simple">
              {(c?.educacion || []).map((x, i) => <li key={i}>{x.titulo}, {x.institucion} ({x.anio})</li>)}
              {!c?.educacion?.length && <li className="muted">—</li>}
            </ul>
            <FichaCampos contenido={c} />
            <p className="muted pequeno">Versión {detalle.versionActual} · hash <code>{acortar(detalle.hashActual, 10, 8)}</code></p>
            {hoja && (
              <dl className="datos">
                <Dato k="Avales válidos">{hoja.avalesValidos} / {hoja.totalInvitados}</Dato>
                <Dato k="Vencimiento de avales">{fmtFecha(hoja.vencimientoAvales)}</Dato>
                <Dato k="Tu aval requerido">{fmtEth(config.montoAval)}</Dato>
              </dl>
            )}
          </Tarjeta>

          <Tarjeta titulo="Certificar y avalar">
            {oid === null ? (
              <Alerta tipo="warn">El postulante aún no ha publicado esta hoja de vida en la blockchain.</Alerta>
            ) : (
              <>
                <h3>1. Declara las competencias que certificas</h3>
                {competencias.length === 0 && <p className="muted">Esta hoja de vida no declara competencias.</p>}
                <div className="checks">
                  {competencias.map((cmp) => (
                    <label key={cmp} className="check">
                      <input type="checkbox" checked={!!marcadas[cmp]} onChange={(e) => setMarcadas({ ...marcadas, [cmp]: e.target.checked })} />
                      {cmp}
                    </label>
                  ))}
                </div>
                <p className="muted pequeno">Se te pedirá firmar un mensaje (sin costo) con las competencias seleccionadas y luego se envía la certificación a la blockchain.</p>
                <BotonTx tx={txCert} disabled={seleccion.length === 0} onClick={certificar}>Firmar y certificar competencias</BotonTx>
                {prep && <p className="muted pequeno">hashCompetencias: <code>{acortar(prep.hashCompetencias, 10, 8)}</code></p>}

                <h3>2. Deposita tu aval</h3>
                <BotonTx tx={txAval} onClick={() => txAval.ejecutar(() => contrato.depositarAval(oid, { value: BigInt(config.montoAval) }), 'Depositar aval')}>
                  Depositar aval ({fmtEth(config.montoAval)})
                </BotonTx>
                {miAval && (
                  <p className="muted">Tu estado: certificado {miAval.certificado ? 'sí' : 'no'} · aval depositado {miAval.depositado ? 'sí' : 'no'}</p>
                )}
              </>
            )}
          </Tarjeta>

          {oid !== null && hoja && (
            <Tarjeta titulo="Otras acciones">
              <Liquidacion onchainId={oid} alTerminar={recargar} />
              <details className="detalles">
                <summary>Impugnar una evaluación fraudulenta</summary>
                <Impugnar onchainId={oid} alTerminar={recargar} />
              </details>
              <div className="fila-acciones"><EnlaceHistorial onchainId={oid} /></div>
            </Tarjeta>
          )}
        </>
      )}
    </>
  )
}

export default function Garante() {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState(null)
  const [sel, setSel] = useState(null)

  const cargar = useCallback(async () => {
    try {
      setLista(await api.invitaciones())
      setError(null)
    } catch (e) {
      setError(mensajeError(e))
    }
  }, [])

  useEffect(() => {
    cargar()
  }, [cargar])

  if (sel) return <Revision key={sel.hvId ?? sel.id} inv={sel} onVolver={() => { setSel(null); cargar() }} />

  return (
    <>
      <h1>Panel del garante</h1>
      <p className="muted">Hojas de vida que te invitaron a avalar.</p>
      {error && <Alerta tipo="mal">{error}</Alerta>}
      {lista === null && <p className="muted">Cargando…</p>}
      {lista?.length === 0 && <Alerta>No tienes invitaciones pendientes.</Alerta>}
      {lista?.map((inv, i) => {
        const r = inv.hv || inv.resumen || inv
        return (
          <Tarjeta key={inv.id ?? i} titulo={`${r.nombres || r.postulante || 'Postulante'} — ${r.profesion || ''}`}
            acciones={(r.estadoNombre ?? r.estado) != null && <EstadoBadge estado={r.estadoNombre ?? r.estado} />}>
            <p className="muted">Invitación #{inv.id ?? i + 1}{inv.estado ? ` · ${inv.estado}` : ''}</p>
            <button className="btn" onClick={() => setSel(inv)}>Revisar hoja de vida</button>
          </Tarjeta>
        )
      })}
    </>
  )
}
