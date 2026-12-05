import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useApp } from '../AppContext.jsx'
import { iniciarLogin } from '../auth.js'
import { Fingerprint, FileCheck2, Handshake, ShieldCheck, Users } from 'lucide-react'

const PASOS = [
  [Fingerprint, 'Identidad', 'Ingresas con Ciudadanía Digital y vinculas tu billetera a tu usuario.'],
  [FileCheck2, 'Hoja de vida + hash', 'Tu hoja de vida se guarda y su huella SHA-256 se registra en la blockchain.'],
  [Users, '3 garantes depositan', 'Tres garantes certifican tu perfil y respaldan su aval con un depósito en ETH.'],
  [Handshake, 'Contratación y evaluación', 'Un contratante te contrata, evalúa tu desempeño y se liquidan las garantías.'],
]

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
    <div className="inicio">
      <section className="hero">
        <div className="hero-texto">
          <span className="hero-etiqueta"><ShieldCheck size={14} /> Verificación respaldada por garantes</span>
          <h1>Hojas de Vida en Blockchain</h1>
          <p className="hero-lema">
            Hojas de vida verificadas con garantes, depósitos en garantía y trazabilidad inmutable.
          </p>
        </div>
        <div className="login-card">
          <div className="logo"><FileCheck2 size={28} /></div>
          <h2>Accede a tu cuenta</h2>
          <p className="muted">Identidad verificada mediante el proveedor de Ciudadanía Digital.</p>
          <button className="btn btn-lg btn-bloque" onClick={ingresar} disabled={!config || cargando}>
            Ingresar con Ciudadanía Digital
          </button>
          {!config && !errorConfig && <p className="muted">Conectando con el backend…</p>}
          {error && <div className="alerta alerta-mal">{error}</div>}
          <p className="muted pequeno">
            Autenticación OpenID Connect (Authorization Code + PKCE) con un proveedor de identidad simulado.
          </p>
        </div>
      </section>
      <section aria-label="Cómo funciona">
        <h2 className="seccion-titulo">Cómo funciona</h2>
        <ol className="pasos-info">
          {PASOS.map(([Icono, titulo, texto], i) => (
            <li key={titulo} className="paso-info">
              <span className="paso-info-icono"><Icono size={22} /></span>
              <span className="paso-info-num">Paso {i + 1}</span>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
