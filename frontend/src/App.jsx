import { useState } from 'react'
import { Menu, X, Wallet, UserRound, LogOut, FileCheck2 } from 'lucide-react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from './AppContext.jsx'
import { cuentaDevPorDireccion } from './wallet.js'
import { acortar } from './util.js'
import Login from './views/Login.jsx'
import Callback from './views/Callback.jsx'
import Perfil from './views/Perfil.jsx'
import Postulante from './views/Postulante.jsx'
import Garante from './views/Garante.jsx'
import Contratante from './views/Contratante.jsx'
import Arbitro from './views/Arbitro.jsx'
import Fondos from './views/Fondos.jsx'
import Historial from './views/Historial.jsx'
import Notificaciones from './views/Notificaciones.jsx'

function Protegida({ children }) {
  const { usuario, cargando } = useApp()
  const loc = useLocation()
  if (cargando) return <p className="muted centro">Cargando…</p>
  if (!usuario) return <Navigate to="/login" replace state={{ desde: loc.pathname }} />
  return children
}

function Banner() {
  const { usuario, wallet, walletVinculada, walletCoincide, config, conectarCuentaDev } = useApp()
  if (!usuario) return null
  if (!walletVinculada) {
    return (
      <div className="banner banner-warn">
        Aún no has vinculado una billetera: las acciones en la blockchain están deshabilitadas.{' '}
        <Link to="/perfil">Ir a Perfil para vincularla</Link>
      </div>
    )
  }
  if (!wallet) {
    const cuenta = config?.devWallet ? cuentaDevPorDireccion(walletVinculada) : null
    return (
      <div className="banner banner-warn">
        Billetera vinculada {acortar(walletVinculada)} sin conectar.{' '}
        {cuenta && (
          <button className="btn btn-sm" onClick={() => conectarCuentaDev(cuenta.n)}>
            Conectar Cuenta Hardhat #{cuenta.n}
          </button>
        )}{' '}
        <Link to="/perfil">Conectar desde Perfil</Link>
      </div>
    )
  }
  if (!walletCoincide) {
    return (
      <div className="banner banner-mal">
        La cuenta activa ({acortar(wallet.address)}) no es la billetera vinculada ({acortar(walletVinculada)}). Las
        transacciones están bloqueadas. <Link to="/perfil">Cambiar cuenta</Link>
      </div>
    )
  }
  return null
}

function Barra() {
  const { usuario, wallet, noLeidas, cerrarSesion } = useApp()
  const nav = useNavigate()
  const [abierto, setAbierto] = useState(false)
  const salir = () => {
    cerrarSesion()
    nav('/login')
  }
  const rol = usuario?.rol
  const links = []
  if (usuario) {
    if (rol === 'postulante') links.push(['/postulante', 'Postulante'])
    if (rol === 'garante') links.push(['/garante', 'Garante'])
    if (rol === 'contratante') links.push(['/contratante', 'Contratante'])
    if (usuario.esArbitro) links.push(['/arbitro', 'Árbitro'])
    links.push(['/fondos', 'Fondos'], ['/notificaciones', 'Notificaciones'], ['/perfil', 'Perfil'])
  }
  return (
    <header className="barra">
      <Link to="/" className="marca" onClick={() => setAbierto(false)}>
        <span className="marca-logo"><FileCheck2 size={18} /></span>
        <span>Hojas de Vida <span className="marca-sub">on-chain</span></span>
      </Link>
      {usuario && (
        <button type="button" className="menu-toggle" aria-label="Abrir menú" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
          {abierto ? <X size={20} /> : <Menu size={20} />}
        </button>
      )}
      <div className={`barra-panel${abierto ? ' abierto' : ''}`} onClick={() => setAbierto(false)}>
        <nav>
          {links.map(([to, txt]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'activo' : '')}>
              {txt}
              {to === '/notificaciones' && noLeidas > 0 && <span className="contador" data-testid="contador-notis">{noLeidas}</span>}
            </NavLink>
          ))}
        </nav>
        {usuario && (
          <div className="barra-usuario">
            {wallet && <span className="chip" title={wallet.address}><Wallet size={13} /> {wallet.etiqueta} · {acortar(wallet.address)}</span>}
            <span className="chip chip-user"><UserRound size={13} /> {usuario.nombres}{rol ? ` · ${rol}` : ''}</span>
            <button className="btn btn-sm btn-sec btn-salir" onClick={salir}><LogOut size={14} /> Salir</button>
          </div>
        )}
      </div>
    </header>
  )
}

function Inicio() {
  const { usuario } = useApp()
  if (!usuario) return <Navigate to="/login" replace />
  const destino = usuario.esArbitro
    ? '/arbitro'
    : { postulante: '/postulante', garante: '/garante', contratante: '/contratante' }[usuario.rol]
  return <Navigate to={usuario.wallet && destino ? destino : '/perfil'} replace />
}

export default function App() {
  const { errorConfig } = useApp()
  return (
    <>
      <Barra />
      <Banner />
      <main className="contenido">
        {errorConfig && (
          <div className="alerta alerta-mal">
            No se pudo cargar la configuración del backend: {errorConfig}. Verifica que el backend esté corriendo en el
            puerto 4000.
          </div>
        )}
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/login" element={<Login />} />
          <Route path="/callback" element={<Callback />} />
          <Route path="/perfil" element={<Protegida><Perfil /></Protegida>} />
          <Route path="/postulante" element={<Protegida><Postulante /></Protegida>} />
          <Route path="/garante" element={<Protegida><Garante /></Protegida>} />
          <Route path="/contratante" element={<Protegida><Contratante /></Protegida>} />
          <Route path="/arbitro" element={<Protegida><Arbitro /></Protegida>} />
          <Route path="/fondos" element={<Protegida><Fondos /></Protegida>} />
          <Route path="/hv/:onchainId/historial" element={<Protegida><Historial /></Protegida>} />
          <Route path="/notificaciones" element={<Protegida><Notificaciones /></Protegida>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  )
}
