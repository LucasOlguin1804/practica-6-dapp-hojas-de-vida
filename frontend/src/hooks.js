import { useCallback, useEffect, useState } from 'react'
import { useApp } from './AppContext.jsx'
import { planaAval, planaHoja } from './wallet.js'

// Lee el estado en cadena de una hoja de vida (hoja + avales).
export function useOnchain(onchainId) {
  const { lector } = useApp()
  const [hoja, setHoja] = useState(null)
  const [avales, setAvales] = useState([])
  const [error, setError] = useState(null)

  const recargar = useCallback(async () => {
    if (onchainId === null || onchainId === undefined || !lector) {
      setHoja(null)
      setAvales([])
      return
    }
    try {
      const [h, a] = await Promise.all([lector.obtenerHojaVida(onchainId), lector.obtenerAvales(onchainId)])
      setHoja(planaHoja(h))
      setAvales(a.map(planaAval))
      setError(null)
    } catch (e) {
      setHoja(null)
      setAvales([])
      setError(e?.shortMessage || e?.message)
    }
  }, [onchainId, lector])

  useEffect(() => {
    recargar()
  }, [recargar])

  return { hoja, avales, error, recargar }
}
