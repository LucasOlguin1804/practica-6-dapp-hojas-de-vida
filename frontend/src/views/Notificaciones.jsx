import { useCallback, useEffect, useState } from 'react'
import { api, mensajeError } from '../api.js'
import { useApp } from '../AppContext.jsx'
import { Alerta, Tarjeta } from '../components/ui.jsx'

export default function Notificaciones() {
  const { refrescarNotis } = useApp()
  const [lista, setLista] = useState(null)
  const [error, setError] = useState(null)

  const cargar = useCallback(async () => {
    try {
      setLista(await api.notificaciones())
      setError(null)
    } catch (e) {
      setError(mensajeError(e))
    }
  }, [])

  useEffect(() => {
    cargar()
    const t = setInterval(cargar, 10000)
    return () => clearInterval(t)
  }, [cargar])

  const marcar = async (id) => {
    try {
      await api.notificacionLeida(id)
      await cargar()
      refrescarNotis()
    } catch (e) {
      setError(mensajeError(e))
    }
  }

  return (
    <>
      <h1>Notificaciones</h1>
      {error && <Alerta tipo="mal">{error}</Alerta>}
      <Tarjeta>
        {lista === null && <p className="muted">Cargando…</p>}
        {lista?.length === 0 && <div className="vacio">No tienes notificaciones por ahora. Cuando haya novedades sobre tus hojas de vida aparecerán aquí.</div>}
        <ul className="lista">
          {lista?.map((n) => (
            <li key={n.id} className={n.leida ? 'leida' : 'no-leida'}>
              <div>
                <span className="badge badge-info">{n.tipo}</span> {n.mensaje}
                <div className="muted pequeno">{n.creadoEn ? new Date(n.creadoEn).toLocaleString() : ''}</div>
              </div>
              {!n.leida && <button className="btn btn-sm btn-sec" onClick={() => marcar(n.id)}>Marcar como leída</button>}
            </li>
          ))}
        </ul>
      </Tarjeta>
    </>
  )
}
