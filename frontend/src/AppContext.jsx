import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, clearToken, getToken } from './api.js'
import {
  conectarDev, conectarMetaMask, crearContrato, proveedorLectura, reconectarMetaMask,
} from './wallet.js'
import { mismaDir } from './util.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null)
  const [errorConfig, setErrorConfig] = useState(null)
  const [usuario, setUsuario] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [wallet, setWallet] = useState(null)
  const [errorWallet, setErrorWallet] = useState(null)
  const [noLeidas, setNoLeidas] = useState(0)
  const intentoAuto = useRef(false)

  // Config + sesión al arrancar
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const c = await api.config()
        if (vivo) setConfig(c)
      } catch (e) {
        if (vivo) setErrorConfig(e.message)
      }
      if (getToken()) {
        try {
          const u = await api.me()
          if (vivo) setUsuario(u)
        } catch {
          clearToken()
        }
      }
      if (vivo) setCargando(false)
    })()
    return () => {
      vivo = false
    }
  }, [])

  useEffect(() => {
    const h = () => setUsuario(null)
    window.addEventListener('sesion-expirada', h)
    return () => window.removeEventListener('sesion-expirada', h)
  }, [])

  const recargarUsuario = useCallback(async () => {
    const u = await api.me()
    setUsuario(u)
    return u
  }, [])

  const desconectar = useCallback(() => {
    sessionStorage.removeItem('wallet-modo')
    setWallet(null)
  }, [])

  const cerrarSesion = useCallback(() => {
    clearToken()
    setUsuario(null)
    desconectar()
    setNoLeidas(0)
  }, [desconectar])

  const conectarMM = useCallback(async () => {
    setErrorWallet(null)
    try {
      const w = await conectarMetaMask(config)
      if (w) {
        sessionStorage.setItem('wallet-modo', 'mm')
        setWallet(w)
      }
    } catch (e) {
      setErrorWallet(e?.info?.error?.message || e.message)
    }
  }, [config])

  const conectarCuentaDev = useCallback(
    async (indice) => {
      setErrorWallet(null)
      try {
        const w = await conectarDev(config, indice)
        sessionStorage.setItem('wallet-modo', `dev:${indice}`)
        setWallet(w)
      } catch (e) {
        setErrorWallet(e.message)
      }
    },
    [config],
  )

  // Reconexión automática de la billetera tras recargar la página
  useEffect(() => {
    if (!config || intentoAuto.current) return
    intentoAuto.current = true
    const modo = sessionStorage.getItem('wallet-modo')
    if (!modo) return
    ;(async () => {
      try {
        if (modo.startsWith('dev:')) setWallet(await conectarDev(config, Number(modo.slice(4))))
        else if (modo === 'mm') {
          const w = await reconectarMetaMask(config)
          if (w) setWallet(w)
        }
      } catch (e) {
        setErrorWallet(e.message)
      }
    })()
  }, [config])

  // Eventos de MetaMask
  useEffect(() => {
    const eth = window.ethereum
    if (wallet?.modo !== 'metamask' || !eth?.on) return
    const cuentas = async () => {
      try {
        const w = await reconectarMetaMask(config)
        setWallet(w)
      } catch {
        setWallet(null)
      }
    }
    const red = () => window.location.reload()
    eth.on('accountsChanged', cuentas)
    eth.on('chainChanged', red)
    return () => {
      eth.removeListener?.('accountsChanged', cuentas)
      eth.removeListener?.('chainChanged', red)
    }
  }, [wallet?.modo, config])

  // Contrato con firmante (escritura) y de solo lectura
  const contrato = useMemo(
    () => (config && wallet ? crearContrato(config, wallet.signer) : null),
    [config, wallet],
  )
  const lector = useMemo(
    () => (config ? crearContrato(config, proveedorLectura(config)) : null),
    [config],
  )

  // Notificaciones: contador con polling cada 10 s
  const refrescarNotis = useCallback(async () => {
    try {
      const l = await api.notificaciones()
      setNoLeidas(l.filter((n) => !n.leida).length)
    } catch {
      /* se ignora */
    }
  }, [])
  useEffect(() => {
    if (!usuario) return
    refrescarNotis()
    const t = setInterval(refrescarNotis, 10000)
    return () => clearInterval(t)
  }, [usuario, refrescarNotis])

  const walletVinculada = usuario?.wallet || null
  const walletCoincide = !!wallet && mismaDir(wallet.address, walletVinculada)
  const puedeTx = !!contrato && !!walletVinculada && walletCoincide

  const valor = {
    config, errorConfig, usuario, setUsuario, cargando, recargarUsuario, cerrarSesion,
    wallet, errorWallet, conectarMM, conectarCuentaDev, desconectar,
    contrato, lector, noLeidas, refrescarNotis,
    walletVinculada, walletCoincide, puedeTx,
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
