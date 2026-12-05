import { ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { Alerta, Dato } from './ui.jsx'
import { acortar, fmtPretension, sha256Bytes } from '../util.js'

// Descarga un documento autenticado y recalcula su SHA-256 en el navegador antes de ofrecerlo.
export function DocumentoItem({ doc, onQuitar }) {
  const [res, setRes] = useState(null)
  const urlRef = useRef(null)
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  const verificar = async () => {
    setRes({ cargando: true })
    try {
      const bytes = await api.documentoDescargar(doc.sha256)
      const local = await sha256Bytes(bytes)
      const ok = local === doc.sha256
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const tipoMime = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' }[doc.tipo]
      urlRef.current = ok ? URL.createObjectURL(new Blob([bytes], { type: tipoMime })) : null
      setRes({ ok, local, url: urlRef.current })
    } catch (e) {
      setRes({ error: mensajeError(e) })
    }
  }

  return (
    <li className="documento" data-testid="documento">
      <b>{doc.nombre}</b> <span className="badge badge-gris">{doc.tipo}</span>{' '}
      <code title={doc.sha256}>{acortar(doc.sha256, 10, 8)}</code>{' '}
      <button type="button" className="btn btn-sm btn-sec" onClick={verificar} disabled={res?.cargando}>
        {res?.cargando ? 'Verificando…' : 'Descargar y verificar'}
      </button>{' '}
      {onQuitar && <button type="button" className="btn btn-sm btn-sec" onClick={onQuitar}>Quitar</button>}
      {res?.ok === true && (
        <div className="integridad ok" data-testid="documento-verificado">
          <b className="integridad-titulo"><ShieldCheck size={18} />verificado</b>: el SHA-256 calculado en tu navegador coincide con el registrado en la hoja de vida.{' '}
          <a href={res.url} download={doc.nombre} target="_blank" rel="noreferrer">Abrir / guardar archivo</a>
        </div>
      )}
      {res?.ok === false && (
        <div className="integridad mal" data-testid="documento-no-coincide">
          <b>NO coincide</b>: el archivo recibido no tiene el SHA-256 registrado (<code>{acortar(res.local, 10, 8)}</code>). No se ofrece para abrir.
        </div>
      )}
      {res?.error && <Alerta tipo="mal">{res.error}</Alerta>}
    </li>
  )
}

// Campos de 6.2 que agregó T-19, en modo solo lectura (garante y contratante).
export function FichaCampos({ contenido }) {
  const c = contenido || {}
  const tecn = c.conocimientosTecnicos || []
  const certs = c.certificaciones || []
  const docs = c.documentos || []
  return (
    <>
      <dl className="datos">
        <Dato k="Especialidad">{c.especialidad || '—'}</Dato>
        <Dato k="Pretensión salarial">{fmtPretension(c.pretensionSalarial)}</Dato>
      </dl>
      <h3>Conocimientos técnicos</h3>
      <p>{tecn.length ? tecn.map((t) => <span key={t} className="tag">{t}</span>) : <span className="muted">—</span>}</p>
      <h3>Certificaciones</h3>
      <ul className="lista-simple">
        {certs.map((x, i) => <li key={i}>{x.nombre}{x.institucion ? `, ${x.institucion}` : ''}{x.anio ? ` (${x.anio})` : ''}</li>)}
        {!certs.length && <li className="muted">—</li>}
      </ul>
      <h3>Documentación de respaldo</h3>
      <ul className="lista-simple">
        {docs.map((d) => <DocumentoItem key={d.sha256} doc={d} />)}
        {!docs.length && <li className="muted">—</li>}
      </ul>
    </>
  )
}
