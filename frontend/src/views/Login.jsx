import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useApp } from '../AppContext.jsx'
import { iniciarLogin } from '../auth.js'

export default function Login() {
  const { config, usuario, cargando, errorConfig } = useApp()
  const [error, setError] = useState(null)
  if (usuario) return <Navigate to="/" replace />

  const ingresar = async () => {
    try {
      await iniciarLogin(config)
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">HV</div>
        <h1>Hojas de Vida en Blockchain</h1>
        <p className="muted">
          Hojas de vida verificadas con garantes, depósitos en garantía y trazabilidad inmutable.
        </p>
        <button className="btn btn-lg" onClick={ingresar} disabled={!config || cargando}>
          Ingresar con Ciudadanía Digital
        </button>
        {!config && !errorConfig && <p className="muted">Conectando con el backend…</p>}
        {error && <div className="alerta alerta-mal">{error}</div>}
        <p className="muted pequeno">
          Autenticación OpenID Connect (Authorization Code + PKCE) con un proveedor de identidad simulado.
        </p>
      </div>
    </div>
  )
}
