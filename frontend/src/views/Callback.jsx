import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, mensajeError, setToken } from '../api.js'
import { leerCallback, limpiarPkce } from '../auth.js'
import { useApp } from '../AppContext.jsx'

// Evita canjear dos veces el mismo code (el code es de un solo uso).
const canjes = new Map()

export default function Callback() {
  const { setUsuario } = useApp()
  const nav = useNavigate()
  const [error, setError] = useState(null)

  useEffect(() => {
    let vivo = true
    const search = window.location.search
    if (!canjes.has(search)) {
      canjes.set(
        search,
        (async () => {
          const { code, verifier, nonce } = leerCallback(search)
          const res = await api.callback(code, verifier, nonce)
          return res
        })(),
      )
    }
    canjes
      .get(search)
      .then((res) => {
        setToken(res.token)
        setUsuario(res.usuario)
        limpiarPkce()
        if (vivo) nav('/perfil', { replace: true })
      })
      .catch((e) => {
        if (vivo) setError(mensajeError(e))
      })
    return () => {
      vivo = false
    }
  }, [nav, setUsuario])

  return (
    <div className="login">
      <div className="login-card">
        {error ? (
          <>
            <h1>No se pudo iniciar sesión</h1>
            <div className="alerta alerta-mal">{error}</div>
            <Link className="btn" to="/login">Volver a intentar</Link>
          </>
        ) : (
          <>
            <h1>Validando identidad…</h1>
            <p className="muted">Intercambiando el código de autorización.</p>
          </>
        )}
      </div>
    </div>
  )
}
