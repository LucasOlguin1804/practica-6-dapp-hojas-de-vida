import LineaTiempo from '../components/LineaTiempo.jsx'
import Copiable from '../components/Copiable.jsx'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx, TxEstado } from '../components/TxEstado.jsx'
import {
  Alerta, Campo, Dato, EnlaceHistorial, EstadoBadge, Impugnar, Liquidacion, Tarjeta,
} from '../components/ui.jsx'
import { DocumentoItem } from '../components/HvFicha.jsx'
import { useOnchain } from '../hooks.js'
import { parsearEvento, RESULTADOS } from '../wallet.js'
import {
  acortar, contenidoParaEnviar, contenidoVacio, fmtEth, fmtFecha, mismaDir, normalizarContenido, sha256Hex,
} from '../util.js'

const claveOid = (contrato, hvId) => `hv-onchain-${(contrato || '').toLowerCase()}-${hvId}`

// ---------- Documentos de respaldo ----------
const MAX_BYTES = 2 * 1024 * 1024
const TIPOS_POR_EXT = { pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpg' }

const leerBase64 = (archivo) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('No se pudo leer el archivo'))
    r.readAsDataURL(archivo)
  })

function SubidaDocumento({ documentos, onChange }) {
  const [msg, setMsg] = useState(null)
  const [subiendo, setSubiendo] = useState(false)

  const elegir = async (e) => {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    setMsg(null)
    const tipo = TIPOS_POR_EXT[archivo.name.split('.').pop().toLowerCase()]
    if (!tipo) return setMsg({ tipo: 'mal', texto: 'Solo se admiten archivos PDF, PNG o JPG.' })
    if (archivo.size > MAX_BYTES) return setMsg({ tipo: 'mal', texto: 'El archivo excede el máximo de 2 MB.' })
    setSubiendo(true)
    try {
      const r = await api.documentoSubir(archivo.name, tipo, await leerBase64(archivo))
      if (documentos.some((d) => d.sha256 === r.sha256)) {
        setMsg({ tipo: 'warn', texto: 'Ese archivo ya está en la lista.' })
      } else {
        onChange([...documentos, { nombre: r.nombre, tipo: r.tipo, sha256: r.sha256 }])
        setMsg({ tipo: 'ok', texto: `Subido: ${r.nombre}. Guarda la hoja de vida para anclar su SHA-256 en el hash.` })
      }
    } catch (err) {
      setMsg({ tipo: 'mal', texto: mensajeError(err) })
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <>
      <ul className="lista-simple">
        {documentos.map((d) => (
          <DocumentoItem key={d.sha256} doc={d} onQuitar={() => onChange(documentos.filter((x) => x.sha256 !== d.sha256))} />
        ))}
        {!documentos.length && <li className="muted">Sin documentos.</li>}
      </ul>
      <label className="btn btn-sm btn-sec">
        {subiendo ? 'Subiendo…' : '+ Subir documento (PDF, PNG o JPG, máx. 2 MB)'}
        <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={elegir} disabled={subiendo} data-testid="subir-documento" style={{ display: 'none' }} />
      </label>
      {msg && <Alerta tipo={msg.tipo}>{msg.texto}</Alerta>}
      <p className="muted pequeno">Los archivos se guardan fuera de la cadena; el SHA-256 de cada uno queda dentro del hash de la hoja de vida.</p>
    </>
  )
}

// ---------- Editor ----------
function Editor({ valor, onChange }) {
  const set = (campo, v) => onChange({ ...valor, [campo]: v })
  const setFila = (lista, i, campo, v) =>
    set(lista, valor[lista].map((x, j) => (j === i ? { ...x, [campo]: v } : x)))
  const quitar = (lista, i) => set(lista, valor[lista].filter((_, j) => j !== i))

  return (
    <div className="editor">
      <div className="grid-2">
        <Campo etiqueta="Nombres completos"><input value={valor.nombres} onChange={(e) => set('nombres', e.target.value)} /></Campo>
        <Campo etiqueta="Profesión"><input value={valor.profesion} onChange={(e) => set('profesion', e.target.value)} /></Campo>
        <Campo etiqueta="Especialidad"><input value={valor.especialidad} placeholder="p. ej. Blockchain" onChange={(e) => set('especialidad', e.target.value)} /></Campo>
      </div>
      <Campo etiqueta="Resumen profesional"><textarea rows={3} value={valor.resumen} onChange={(e) => set('resumen', e.target.value)} /></Campo>

      <h3>Experiencia</h3>
      {valor.experiencia.map((x, i) => (
        <div className="subitem" key={i}>
          <div className="grid-4">
            <Campo etiqueta="Cargo"><input value={x.cargo} onChange={(e) => setFila('experiencia', i, 'cargo', e.target.value)} /></Campo>
            <Campo etiqueta="Empresa"><input value={x.empresa} onChange={(e) => setFila('experiencia', i, 'empresa', e.target.value)} /></Campo>
            <Campo etiqueta="Desde"><input value={x.desde} placeholder="2020-01" onChange={(e) => setFila('experiencia', i, 'desde', e.target.value)} /></Campo>
            <Campo etiqueta="Hasta"><input value={x.hasta} placeholder="2023-06" onChange={(e) => setFila('experiencia', i, 'hasta', e.target.value)} /></Campo>
          </div>
          <Campo etiqueta="Descripción"><input value={x.descripcion} onChange={(e) => setFila('experiencia', i, 'descripcion', e.target.value)} /></Campo>
          <button type="button" className="btn btn-sm btn-sec" onClick={() => quitar('experiencia', i)}>Quitar</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-sec"
        onClick={() => set('experiencia', [...valor.experiencia, { cargo: '', empresa: '', desde: '', hasta: '', descripcion: '' }])}>
        + Agregar experiencia
      </button>

      <h3>Educación</h3>
      {valor.educacion.map((x, i) => (
        <div className="subitem" key={i}>
          <div className="grid-3">
            <Campo etiqueta="Título"><input value={x.titulo} onChange={(e) => setFila('educacion', i, 'titulo', e.target.value)} /></Campo>
            <Campo etiqueta="Institución"><input value={x.institucion} onChange={(e) => setFila('educacion', i, 'institucion', e.target.value)} /></Campo>
            <Campo etiqueta="Año"><input value={x.anio} onChange={(e) => setFila('educacion', i, 'anio', e.target.value)} /></Campo>
          </div>
          <button type="button" className="btn btn-sm btn-sec" onClick={() => quitar('educacion', i)}>Quitar</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-sec"
        onClick={() => set('educacion', [...valor.educacion, { titulo: '', institucion: '', anio: '' }])}>
        + Agregar educación
      </button>

      <h3>Competencias</h3>
      <div className="competencias">
        {valor.competencias.map((c, i) => (
          <span className="tag-edit" key={i}>
            <input value={c} aria-label={`Competencia ${i + 1}`} onChange={(e) => set('competencias', valor.competencias.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" aria-label="Quitar competencia" onClick={() => quitar('competencias', i)}>×</button>
          </span>
        ))}
        <button type="button" className="btn btn-sm btn-sec" onClick={() => set('competencias', [...valor.competencias, ''])}>+ Competencia</button>
      </div>

      <h3>Conocimientos técnicos (lenguajes y tecnologías)</h3>
      <div className="competencias">
        {valor.conocimientosTecnicos.map((c, i) => (
          <span className="tag-edit" key={i}>
            <input value={c} aria-label={`Conocimiento técnico ${i + 1}`} onChange={(e) => set('conocimientosTecnicos', valor.conocimientosTecnicos.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" aria-label="Quitar conocimiento técnico" onClick={() => quitar('conocimientosTecnicos', i)}>×</button>
          </span>
        ))}
        <button type="button" className="btn btn-sm btn-sec" onClick={() => set('conocimientosTecnicos', [...valor.conocimientosTecnicos, ''])}>+ Conocimiento técnico</button>
      </div>

      <h3>Certificaciones</h3>
      {valor.certificaciones.map((x, i) => (
        <div className="subitem" key={i}>
          <div className="grid-3">
            <Campo etiqueta="Certificación"><input value={x.nombre} onChange={(e) => setFila('certificaciones', i, 'nombre', e.target.value)} /></Campo>
            <Campo etiqueta="Institución"><input value={x.institucion} onChange={(e) => setFila('certificaciones', i, 'institucion', e.target.value)} /></Campo>
            <Campo etiqueta="Año"><input value={x.anio} onChange={(e) => setFila('certificaciones', i, 'anio', e.target.value)} /></Campo>
          </div>
          <button type="button" className="btn btn-sm btn-sec" onClick={() => quitar('certificaciones', i)}>Quitar</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-sec"
        onClick={() => set('certificaciones', [...valor.certificaciones, { nombre: '', institucion: '', anio: '' }])}>
        + Agregar certificación
      </button>

      <h3>Pretensión salarial</h3>
      <div className="grid-2">
        <Campo etiqueta="Monto (mensual)">
          <input type="number" min={0} value={valor.pretensionSalarial.monto}
            onChange={(e) => set('pretensionSalarial', { ...valor.pretensionSalarial, monto: e.target.value })} />
        </Campo>
        <Campo etiqueta="Moneda">
          <select value={valor.pretensionSalarial.moneda} onChange={(e) => set('pretensionSalarial', { ...valor.pretensionSalarial, moneda: e.target.value })}>
            <option value="BOB">BOB (bolivianos)</option>
            <option value="USD">USD (dólares)</option>
          </select>
        </Campo>
      </div>

      <h3>Documentación de respaldo</h3>
      <SubidaDocumento documentos={valor.documentos} onChange={(d) => set('documentos', d)} />
    </div>
  )
}

// ---------- Verificación de integridad ----------
function Integridad({ hvId, hoja, detalle }) {
  const [res, setRes] = useState(null)
  const verificar = useCallback(async () => {
    setRes({ cargando: true })
    try {
      const txt = await api.hvCanonico(hvId)
      const hash = await sha256Hex(txt)
      setRes({ local: hash, cadena: hoja.hashDocumento, ok: hash.toLowerCase() === hoja.hashDocumento.toLowerCase() })
    } catch (e) {
      setRes({ error: mensajeError(e) })
    }
  }, [hvId, hoja.hashDocumento])

  useEffect(() => {
    verificar()
  }, [verificar, detalle.hashActual, detalle.versionActual])

  return (
    <div>
      {res?.cargando && <p className="muted">Verificando…</p>}
      {res?.error && <Alerta tipo="mal">{res.error}</Alerta>}
      {res?.local && (
        <div className={`integridad ${res.ok ? 'ok' : 'mal'}`} data-testid="integridad">
          <b className="integridad-titulo">{res.ok ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}{res.ok ? 'Integridad verificada: el contenido coincide con el hash en cadena' : 'NO coincide: el contenido guardado difiere del hash publicado en cadena'}</b>
          <div className="pequeno">SHA-256 calculado en tu navegador: <code>{res.local}</code></div>
          <div className="pequeno">hashDocumento en cadena: <code>{res.cadena}</code></div>
        </div>
      )}
      <button className="btn btn-sm btn-sec" onClick={verificar}>Verificar de nuevo</button>
    </div>
  )
}

// ---------- Panel de publicación ----------
function Publicacion({ hvId, detalle, recargarDetalle, sucio }) {
  const { contrato, config, wallet } = useApp()
  const clave = claveOid(config.contractAddress, hvId)
  const [oidLocal, setOidLocal] = useState(() => localStorage.getItem(clave))
  const oid = detalle.onchainId ?? oidLocal
  const { hoja, avales, error, recargar } = useOnchain(oid)

  // Un id local de un deploy anterior (reset de demo) se descarta si la cadena no lo reconoce
  // o si la hoja no pertenece a la wallet del usuario.
  useEffect(() => {
    if (detalle.onchainId !== null && detalle.onchainId !== undefined) return
    if (oidLocal === null) return
    const invalido = error || (hoja && wallet && !mismaDir(hoja.postulante, wallet.address))
    if (invalido) {
      localStorage.removeItem(clave)
      setOidLocal(null)
    }
  }, [error, hoja, wallet, oidLocal, detalle.onchainId, clave])
  const [ciGarante, setCiGarante] = useState('')
  const [msgInv, setMsgInv] = useState(null)

  const refrescar = useCallback(async () => {
    await Promise.all([recargar(), recargarDetalle()])
  }, [recargar, recargarDetalle])

  // Mientras el indexador no vincule el id, se refresca periódicamente.
  useEffect(() => {
    if (detalle.onchainId !== null && detalle.onchainId !== undefined) return
    if (oidLocal === null) return
    const t = setInterval(() => { recargarDetalle().catch(() => {}) }, 5000)
    return () => clearInterval(t)
  }, [detalle.onchainId, oidLocal, recargarDetalle])

  const txReg = useTx()
  const txDep = useTx(refrescar)
  const txInv = useTx(refrescar)
  const txAct = useTx(refrescar)
  const txCan = useTx(refrescar)

  const hashPublicado = hoja?.hashDocumento
  const hayVersionNueva = hoja && detalle.hashActual && hashPublicado.toLowerCase() !== detalle.hashActual.toLowerCase()
  const estado = hoja?.estado

  const publicar = async () => {
    const rec = await txReg.ejecutar(() => contrato.registrarHojaVida(detalle.hashActual), 'Registrar hash')
    if (!rec) return
    const ev = parsearEvento(rec, contrato.interface, 'HojaVidaRegistrada')
    if (!ev) return
    const id = ev.id.toString()
    localStorage.setItem(clave, id)
    setOidLocal(id)
    const r2 = await txDep.ejecutar(() => contrato.depositarGarantia(id, { value: BigInt(config.montoGarantia) }), 'Depositar garantía')
    if (r2) await recargarDetalle()
  }

  const invitar = async () => {
    setMsgInv(null)
    let wal = null
    try {
      const r = await api.invitar(hvId, ciGarante.trim())
      wal = r.garanteWallet
    } catch (e) {
      setMsgInv({ tipo: 'mal', texto: mensajeError(e) })
      return
    }
    const rec = await txInv.ejecutar(() => contrato.invitarGarante(oid, wal), 'Invitar garante en cadena')
    if (rec) {
      setMsgInv({ tipo: 'ok', texto: `Garante ${acortar(wal)} invitado.` })
      setCiGarante('')
    }
  }

  const invitacionesSinCadena = (detalle.invitaciones || [])
    .map((i) => ({ ...i, _w: (i.garante?.wallet || i.garanteWallet || i.garante_wallet || i.wallet || '').toLowerCase() }))
    .filter((i) => i._w && !avales.some((a) => mismaDir(a.garante, i._w)))

  const txReintento = useTx(refrescar)

  return (
    <>
      <Tarjeta titulo="Publicación en blockchain" acciones={hoja && <EstadoBadge estado={hoja.estado} />}>
        <dl className="datos">
          <Dato k="Versión local">{detalle.versionActual}</Dato>
          <Dato k="Hash local"><Copiable valor={detalle.hashActual} a={10} b={8} /></Dato>
          <Dato k="ID en cadena">{oid ?? 'sin publicar'}</Dato>
        </dl>
        <TxEstado tx={txReg} />
        <TxEstado tx={txDep} />
        {sucio && <Alerta tipo="warn">Tienes cambios sin guardar: guarda la hoja de vida antes de publicar.</Alerta>}
        {error && <Alerta tipo="mal">No se pudo leer la cadena: {error}</Alerta>}

        {oid === null && (
          <>
            <p>
              Publicar registra el hash de tu hoja de vida y deposita la garantía de{' '}
              <b>{fmtEth(config.montoGarantia)}</b>. Son dos transacciones.
            </p>
            <BotonTx tx={txReg} sinEstado disabled={sucio || !detalle.hashActual} onClick={publicar}>Publicar (registrar hash + depositar garantía)</BotonTx>
          </>
        )}

        {oid !== null && hoja && estado === 0 && (
          <>
            <Alerta tipo="warn">La hoja de vida está registrada pero falta depositar la garantía de {fmtEth(config.montoGarantia)}.</Alerta>
            <BotonTx tx={txDep} sinEstado onClick={() => txDep.ejecutar(() => contrato.depositarGarantia(oid, { value: BigInt(config.montoGarantia) }), 'Depositar garantía')}>
              Depositar garantía
            </BotonTx>
          </>
        )}

        {hoja && (
          <>
            <LineaTiempo estado={hoja.estado} />
            <dl className="datos">
              <Dato k="Estado en cadena"><EstadoBadge estado={hoja.estado} /></Dato>
              <Dato k="Versión en cadena">{hoja.version}</Dato>
              <Dato k="Avales válidos">{hoja.avalesValidos} / {hoja.totalInvitados}</Dato>
              <Dato k="Depósito">{fmtEth(hoja.deposito)}</Dato>
              <Dato k="Vencimiento de avales">{fmtFecha(hoja.vencimientoAvales)}</Dato>
              <Dato k="Resultado">{RESULTADOS[hoja.resultado]}</Dato>
            </dl>
            {hayVersionNueva && (
              <Alerta tipo="warn">
                Hay una versión local más nueva que la publicada. Al publicarla <b>los avales actuales se invalidan</b> y los garantes
                deberán certificar de nuevo.
                <div>
                  <BotonTx tx={txAct} clase="btn-peligro" disabled={sucio}
                    onClick={() => txAct.ejecutar(() => contrato.actualizarHojaVida(oid, detalle.hashActual), 'Actualizar hoja de vida')}>
                    Publicar nueva versión (v{detalle.versionActual})
                  </BotonTx>
                </div>
              </Alerta>
            )}
          </>
        )}
      </Tarjeta>

      {hoja && (
        <>
          <Tarjeta titulo="Integridad del documento">
            <Integridad hvId={hvId} hoja={hoja} detalle={detalle} />
          </Tarjeta>

          <Tarjeta titulo="Garantes y avales">
            {avales.length === 0 && <div className="vacio">Aún no hay garantes invitados.</div>}
            {avales.length > 0 && (
              <table className="tabla">
                <thead><tr><th>Garante</th><th>Certificó</th><th>Aval depositado</th><th>Versión</th><th>Monto</th></tr></thead>
                <tbody>
                  {avales.map((a) => (
                    <tr key={a.garante}>
                      <td><code title={a.garante}>{acortar(a.garante)}</code></td>
                      <td>{a.certificado ? <span className="badge badge-ok">sí</span> : <span className="badge badge-gris">no</span>}</td>
                      <td>{a.depositado ? <span className="badge badge-ok">sí</span> : <span className="badge badge-gris">no</span>}</td>
                      <td>{a.version}</td>
                      <td>{fmtEth(a.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {invitacionesSinCadena.length > 0 && (
              <Alerta tipo="warn">
                Invitaciones registradas pero no enviadas a la cadena:
                {invitacionesSinCadena.map((i) => (
                  <div key={i._w}>
                    <code>{acortar(i._w)}</code>{' '}
                    <button className="btn btn-sm" disabled={!oid || txReintento.ocupado}
                      onClick={() => txReintento.ejecutar(() => contrato.invitarGarante(oid, i._w), 'Invitar garante en cadena')}>
                      Registrar en cadena
                    </button>
                  </div>
                ))}
                <TxEstado tx={txReintento} />
              </Alerta>
            )}

            {estado <= 3 && (
              <>
                <h3>Invitar garante</h3>
                <div className="fila-acciones">
                  <Campo etiqueta="CI del garante">
                    <input value={ciGarante} onChange={(e) => setCiGarante(e.target.value)} placeholder="p. ej. 1000002" />
                  </Campo>
                  <div>
                    <BotonTx tx={txInv} disabled={!ciGarante.trim()} onClick={invitar}>Invitar</BotonTx>
                  </div>
                </div>
                {msgInv && <Alerta tipo={msgInv.tipo}>{msgInv.texto}</Alerta>}
                <p className="muted pequeno">El CI solo se usa para localizar al garante en el backend; en la cadena solo se registra su billetera.</p>
              </>
            )}
          </Tarjeta>

          <Tarjeta titulo="Otras acciones">
            <h3>Liquidación</h3>
            <Liquidacion onchainId={oid} alTerminar={refrescar} />
            <h3>Cancelar hoja de vida</h3>
            <BotonTx tx={txCan} clase="btn-peligro" onClick={() => {
              if (window.confirm('¿Cancelar esta hoja de vida? Esta acción es irreversible.')) {
                txCan.ejecutar(() => contrato.cancelarHojaVida(oid), 'Cancelar hoja de vida')
              }
            }}>
              Cancelar hoja de vida
            </BotonTx>
            <details className="detalles">
              <summary>Impugnar una evaluación</summary>
              <Impugnar onchainId={oid} alTerminar={refrescar} />
            </details>
            <div className="fila-acciones"><EnlaceHistorial onchainId={oid} /></div>
          </Tarjeta>
        </>
      )}
    </>
  )
}

// ---------- Vista principal ----------
export default function Postulante() {
  const { usuario } = useApp()
  const [lista, setLista] = useState(null)
  const [hvId, setHvId] = useState(null) // null = nueva
  const [detalle, setDetalle] = useState(null)
  const [form, setForm] = useState(() => contenidoVacio(usuario.nombres))
  const [base, setBase] = useState(null) // JSON del último contenido guardado
  const [msg, setMsg] = useState(null)
  const [guardando, setGuardando] = useState(false)

  const cargarLista = useCallback(async () => {
    try {
      const l = await api.hvMias()
      setLista(l)
      return l
    } catch (e) {
      setMsg({ tipo: 'mal', texto: mensajeError(e) })
      return []
    }
  }, [])

  const aplicarDetalle = useCallback((d) => {
    setDetalle(d)
    const c = normalizarContenido(d.contenido)
    setForm(c)
    setBase(JSON.stringify(c))
  }, [])

  const cargarDetalle = useCallback(
    async (id) => {
      try {
        const d = await api.hv(id)
        aplicarDetalle(d)
      } catch (e) {
        setMsg({ tipo: 'mal', texto: mensajeError(e) })
      }
    },
    [aplicarDetalle],
  )

  // Refresca solo el detalle (hash, onchainId) sin pisar lo que se está editando.
  const recargarDetalle = useCallback(async () => {
    if (hvId === null) return
    const d = await api.hv(hvId)
    setDetalle(d)
  }, [hvId])

  useEffect(() => {
    cargarLista().then((l) => {
      if (l.length > 0) {
        const id = l[0].id
        setHvId(id)
        cargarDetalle(id)
      }
    })
  }, [cargarLista, cargarDetalle])

  const elegir = (v) => {
    setMsg(null)
    if (v === 'nueva') {
      setHvId(null)
      setDetalle(null)
      setForm(contenidoVacio(usuario.nombres))
      setBase(null)
    } else {
      setHvId(Number(v))
      cargarDetalle(Number(v))
    }
  }

  const sucio = base === null ? true : JSON.stringify(form) !== base

  const guardar = async () => {
    setGuardando(true)
    setMsg(null)
    try {
      const cont = contenidoParaEnviar(form)
      const d = hvId === null ? await api.hvCrear(cont) : await api.hvActualizar(hvId, cont)
      setHvId(d.id)
      aplicarDetalle(d)
      await cargarLista()
      setMsg({ tipo: 'ok', texto: `Guardada: versión ${d.versionActual}, hash ${acortar(d.hashActual, 10, 8)}.` })
    } catch (e) {
      setMsg({ tipo: 'mal', texto: mensajeError(e) })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <>
      <h1>Mi hoja de vida</h1>
      <div className="fila-acciones">
        <Campo etiqueta="Hoja de vida">
          <select value={hvId ?? 'nueva'} onChange={(e) => elegir(e.target.value)}>
            {(lista || []).map((h) => (
              <option key={h.id} value={h.id}>
                #{h.id}{h.versionActual ? ` · v${h.versionActual}` : ''}{h.onchainId != null ? ` · en cadena #${h.onchainId}` : ' · borrador'}
              </option>
            ))}
            <option value="nueva">+ Nueva hoja de vida</option>
          </select>
        </Campo>
      </div>

      <Tarjeta titulo={hvId === null ? 'Nueva hoja de vida' : `Editor (#${hvId})`}
        acciones={detalle && <span className="muted">v{detalle.versionActual} · <code>{acortar(detalle.hashActual, 8, 6)}</code></span>}>
        <Editor valor={form} onChange={setForm} />
        <div className="fila-acciones">
          <button className="btn" onClick={guardar} disabled={guardando || (!sucio && hvId !== null)}>
            {guardando ? 'Guardando…' : hvId === null ? 'Crear hoja de vida' : 'Guardar cambios (nueva versión)'}
          </button>
          {hvId !== null && sucio && <span className="badge badge-warn">cambios sin guardar</span>}
        </div>
        {msg && <Alerta tipo={msg.tipo}>{msg.texto}</Alerta>}
      </Tarjeta>

      {detalle && hvId !== null && (
        <Publicacion key={hvId} hvId={hvId} detalle={detalle} recargarDetalle={recargarDetalle} sucio={sucio} />
      )}
    </>
  )
}
