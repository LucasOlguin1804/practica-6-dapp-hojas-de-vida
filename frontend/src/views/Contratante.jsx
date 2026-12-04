import { useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx } from '../components/TxEstado.jsx'
import { Alerta, Campo, Dato, EnlaceHistorial, EstadoBadge, Impugnar, Liquidacion, Tarjeta } from '../components/ui.jsx'
import { useOnchain } from '../hooks.js'
import { ESTADOS, RESULTADOS } from '../wallet.js'
import { acortar, fmtEth, fmtFecha } from '../util.js'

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

  const evaluar = (tx, r, opts, etiqueta) => tx.ejecutar(() => contrato.evaluarProfesional(oid, r, opts || {}), etiqueta)

  return (
    <Tarjeta titulo={`${item.nombres || 'Candidato'} — ${item.profesion || ''}`} acciones={hoja && <EstadoBadge estado={hoja.estado} />}>
      <p className="muted">
        Competencias: {(item.competencias || []).map((c) => <span key={c} className="tag">{c}</span>)}
      </p>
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
  const [res, setRes] = useState(null)
  const [error, setError] = useState(null)
  const [sel, setSel] = useState(null)
  const [buscando, setBuscando] = useState(false)

  const buscar = async (e) => {
    e?.preventDefault()
    setBuscando(true)
    setError(null)
    try {
      setRes(await api.buscar({ q, competencia, estado }))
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
          <button className="btn" disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar'}</button>
        </form>
        {error && <Alerta tipo="mal">{error}</Alerta>}
        {res?.length === 0 && <p className="muted">Sin resultados.</p>}
        {res?.length > 0 && (
          <table className="tabla">
            <thead><tr><th>Nombre</th><th>Profesión</th><th>Competencias</th><th>Estado</th><th>Avales</th><th /></tr></thead>
            <tbody>
              {res.map((r) => (
                <tr key={r.hvId} className={sel?.hvId === r.hvId ? 'sel' : ''}>
                  <td>{r.nombres}</td>
                  <td>{r.profesion}</td>
                  <td>{(r.competencias || []).map((c) => <span key={c} className="tag">{c}</span>)}</td>
                  <td><EstadoBadge estado={r.estado} /></td>
                  <td>{r.avalesValidos}</td>
                  <td><button className="btn btn-sm" onClick={() => setSel(r)} disabled={r.onchainId == null}>Ver detalle</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>
      {sel && <Detalle key={sel.hvId} item={sel} />}
    </>
  )
}
