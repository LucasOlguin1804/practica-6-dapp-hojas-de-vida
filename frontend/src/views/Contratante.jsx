import { useEffect, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx } from '../components/TxEstado.jsx'
import LineaTiempo from '../components/LineaTiempo.jsx'
import { Alerta, Campo, Dato, EnlaceHistorial, EstadoBadge, Impugnar, Liquidacion, Tarjeta } from '../components/ui.jsx'
import { FichaCampos } from '../components/HvFicha.jsx'
import { useOnchain } from '../hooks.js'
import { ESTADOS, RESULTADOS } from '../wallet.js'
import { acortar, fmtEth, fmtFecha, fmtPretension } from '../util.js'

function Detalle({ item }) {
  const { contrato, config } = useApp()
  const oid = item.onchainId
  const { hoja, avales, recargar } = useOnchain(oid)
  const [periodo, setPeriodo] = useState(300)
  const [confirmaFraude, setConfirmaFraude] = useState(false)
  const txCon = useTx(recargar)
  const txSat = useTx(recargar)
  const txNo = useTx(recargar)
  const txFra = useTx(recargar)
  const [ficha, setFicha] = useState(null)
  const [errFicha, setErrFicha] = useState(null)
  // La ficha muestra la versión PUBLICADA (hash = hashDocumento en cadena), no un borrador posterior.
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const d = await api.hv(item.hvId)
        const pub = (d.versiones || []).find(
          (v) => d.onchain?.hashDocumento && v.hash.toLowerCase() === d.onchain.hashDocumento.toLowerCase(),
        )
        if (!vivo) return
        if (!pub) return setFicha({ sinPublicada: true })
        const contenido = JSON.parse(await api.hvCanonico(item.hvId, pub.version))
        if (vivo) setFicha({ contenido, version: pub.version })
      } catch (e) {
        if (vivo) setErrFicha(mensajeError(e))
      }
    })()
    return () => { vivo = false }
  }, [item.hvId])

  const evaluar = (tx, r, opts, etiqueta) => tx.ejecutar(() => contrato.evaluarProfesional(oid, r, opts || {}), etiqueta)

  return (
    <Tarjeta titulo={`${item.nombres || 'Candidato'} — ${item.profesion || ''}`} acciones={hoja && <EstadoBadge estado={hoja.estado} />}>
      {hoja && <LineaTiempo estado={hoja.estado} />}
      <p className="muted">
        Competencias: {(item.competencias || []).map((c) => <span key={c} className="tag">{c}</span>)}
      </p>
      <dl className="datos">
        <Dato k="Especialidad">{item.especialidad || '—'}</Dato>
        <Dato k="Experiencia">{item.aniosExperiencia} años</Dato>
        <Dato k="Certificaciones">{item.numCertificaciones}</Dato>
        <Dato k="Veces contratado">{item.numContrataciones}</Dato>
        <Dato k="Garantía en custodia">{item.garantiaEth} ETH</Dato>
        <Dato k="Pretensión salarial">{fmtPretension(item.pretensionSalarial)}</Dato>
      </dl>
      <p className="muted">
        Competencias avaladas por garantes:{' '}
        {item.competenciasAvaladas?.length ? item.competenciasAvaladas.map((c) => <span key={c} className="tag">{c}</span>) : '—'}
      </p>
      {errFicha && <Alerta tipo="mal">No se pudo cargar la ficha completa: {errFicha}</Alerta>}
      {ficha?.sinPublicada && <Alerta tipo="warn">No hay una versión publicada en cadena que coincida con ninguna versión guardada; no se muestra la ficha.</Alerta>}
      {ficha?.contenido && (
        <>
          <p className="muted pequeno">Versión publicada en cadena: v{ficha.version}</p>
          <FichaCampos contenido={ficha.contenido} />
        </>
      )}
      {hoja ? (
        <dl className="datos">
          <Dato k="Hoja de vida en cadena">#{oid}</Dato>
          <Dato k="Avales válidos">{hoja.avalesValidos} / {hoja.totalInvitados}</Dato>
          <Dato k="Garantes">{avales.map((a) => `${acortar(a.garante)}${a.depositado ? ' ✓' : ''}`).join(', ') || '—'}</Dato>
          <Dato k="Contratante">{hoja.contratante.startsWith('0x000000') ? '—' : <code>{acortar(hoja.contratante)}</code>}</Dato>
          <Dato k="Fin evaluación">{fmtFecha(hoja.finEvaluacion)}</Dato>
          <Dato k="Fin impugnación">{fmtFecha(hoja.finImpugnacion)}</Dato>
          <Dato k="Resultado">{RESULTADOS[hoja.resultado]}</Dato>
        </dl>
      ) : (
        <p className="muted">Leyendo estado en cadena…</p>
      )}

      <h3>1. Contratar</h3>
      <div className="fila-acciones">
        <Campo etiqueta="Periodo de evaluación (segundos)">
          <input type="number" min={1} value={periodo} onChange={(e) => setPeriodo(e.target.value)} />
        </Campo>
        <div>
          <BotonTx tx={txCon} disabled={!periodo || Number(periodo) < 1}
            onClick={() => txCon.ejecutar(() => contrato.contratarProfesional(oid, BigInt(periodo)), 'Contratar')}>
            Contratar profesional
          </BotonTx>
        </div>
      </div>

      <h3>2. Evaluar</h3>
      <div className="fila-acciones">
        <div>
          <BotonTx tx={txSat} onClick={() => evaluar(txSat, 1, null, 'Evaluar satisfactoria')}>Satisfactoria</BotonTx>
        </div>
        <div>
          <BotonTx tx={txNo} clase="btn-sec" onClick={() => evaluar(txNo, 2, null, 'Evaluar no apta')}>No apta</BotonTx>
        </div>
      </div>
      <div className="fraude-box">
        <b>Denunciar fraude</b>
        <p className="muted">
          Requiere una fianza de <b>{fmtEth(config.fianzaDenuncia)}</b>. Si la denuncia resulta falsa, pierdes la fianza.
        </p>
        <label className="check">
          <input type="checkbox" checked={confirmaFraude} onChange={(e) => setConfirmaFraude(e.target.checked)} />
          Entiendo que pierdo la fianza si la denuncia es falsa
        </label>
        <BotonTx tx={txFra} clase="btn-peligro" disabled={!confirmaFraude}
          onClick={() => evaluar(txFra, 3, { value: BigInt(config.fianzaDenuncia) }, 'Denunciar fraude')}>
          Denunciar fraude
        </BotonTx>
      </div>

      <h3>3. Liquidación</h3>
      <Liquidacion onchainId={oid} alTerminar={recargar} />

      <details className="detalles">
        <summary>Impugnar evaluación</summary>
        <Impugnar onchainId={oid} alTerminar={recargar} />
      </details>
      <div className="fila-acciones"><EnlaceHistorial onchainId={oid} /></div>
    </Tarjeta>
  )
}

export default function Contratante() {
  const [q, setQ] = useState('')
  const [competencia, setCompetencia] = useState('')
  const [estado, setEstado] = useState('Certificada')
  const [avanzado, setAvanzado] = useState({
    profesion: '', tecnologia: '', competenciaAvalada: '', experienciaMin: '', certificacionesMin: '', contratacionesMin: '', garantiaMinEth: '',
  })
  const setAv = (k, v) => setAvanzado((a) => ({ ...a, [k]: v }))
  const [res, setRes] = useState(null)
  const [error, setError] = useState(null)
  const [sel, setSel] = useState(null)
  const [buscando, setBuscando] = useState(false)

  const buscar = async (e) => {
    e?.preventDefault()
    setBuscando(true)
    setError(null)
    try {
      setRes(await api.buscar({ q, competencia, estado, ...avanzado }))
      setSel(null)
    } catch (err) {
      setError(mensajeError(err))
    } finally {
      setBuscando(false)
    }
  }

  return (
    <>
      <h1>Contratante</h1>
      <Tarjeta titulo="Buscar profesionales">
        <form className="filtros" onSubmit={buscar}>
          <Campo etiqueta="Texto"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="nombre, profesión…" /></Campo>
          <Campo etiqueta="Competencia"><input value={competencia} onChange={(e) => setCompetencia(e.target.value)} placeholder="p. ej. Solidity" /></Campo>
          <Campo etiqueta="Estado">
            <select value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="Todos">Todos</option>
              {ESTADOS.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Profesión o especialidad"><input value={avanzado.profesion} onChange={(e) => setAv('profesion', e.target.value)} placeholder="p. ej. Ingeniería" /></Campo>
          <Campo etiqueta="Tecnología / lenguaje"><input value={avanzado.tecnologia} onChange={(e) => setAv('tecnologia', e.target.value)} placeholder="p. ej. React" /></Campo>
          <Campo etiqueta="Competencia avalada"><input value={avanzado.competenciaAvalada} onChange={(e) => setAv('competenciaAvalada', e.target.value)} placeholder="certificada por garantes" /></Campo>
          <Campo etiqueta="Experiencia mínima (años)"><input type="number" min={0} step="0.5" value={avanzado.experienciaMin} onChange={(e) => setAv('experienciaMin', e.target.value)} /></Campo>
          <Campo etiqueta="Certificaciones mínimas"><input type="number" min={0} value={avanzado.certificacionesMin} onChange={(e) => setAv('certificacionesMin', e.target.value)} /></Campo>
          <Campo etiqueta="Contrataciones mínimas"><input type="number" min={0} value={avanzado.contratacionesMin} onChange={(e) => setAv('contratacionesMin', e.target.value)} /></Campo>
          <Campo etiqueta="Garantía mínima (ETH)"><input type="number" min={0} step="0.01" value={avanzado.garantiaMinEth} onChange={(e) => setAv('garantiaMinEth', e.target.value)} /></Campo>
          <button className="btn" disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar'}</button>
        </form>
        {error && <Alerta tipo="mal">{error}</Alerta>}
        {res?.length === 0 && <div className="vacio">Sin resultados. Prueba con otros filtros.</div>}
        {res?.length > 0 && (
          <div className="tabla-scroll"><table className="tabla">
            <thead><tr><th>Nombre</th><th>Profesión / especialidad</th><th>Competencias</th><th>Tecnologías</th><th>Exp. (años)</th><th>Cert.</th><th>Avaladas</th><th>Contrat.</th><th>Garantía (ETH)</th><th>Pretensión</th><th>Estado</th><th>Avales</th><th /></tr></thead>
            <tbody>
              {res.map((r) => (
                <tr key={r.hvId} className={sel?.hvId === r.hvId ? 'sel' : ''}>
                  <td>{r.nombres}</td>
                  <td>{r.profesion}{r.especialidad ? <div className="muted pequeno">{r.especialidad}</div> : null}</td>
                  <td>{(r.competencias || []).map((c) => <span key={c} className="tag">{c}</span>)}</td>
                  <td>{(r.conocimientosTecnicos || []).map((c) => <span key={c} className="tag">{c}</span>)}</td>
                  <td>{r.aniosExperiencia}</td>
                  <td>{r.numCertificaciones}</td>
                  <td>{(r.competenciasAvaladas || []).map((c) => <span key={c} className="tag">{c}</span>)}</td>
                  <td>{r.numContrataciones}</td>
                  <td>{r.garantiaEth}</td>
                  <td>{fmtPretension(r.pretensionSalarial)}</td>
                  <td><EstadoBadge estado={r.estado} /></td>
                  <td>{r.avalesValidos}</td>
                  <td><button className="btn btn-sm" onClick={() => setSel(r)} disabled={r.onchainId == null}>Ver detalle</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Tarjeta>
      {sel && <Detalle key={sel.hvId} item={sel} />}
    </>
  )
}
