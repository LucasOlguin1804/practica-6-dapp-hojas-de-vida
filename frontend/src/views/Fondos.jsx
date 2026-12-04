import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../AppContext.jsx'
import { useTx, BotonTx } from '../components/TxEstado.jsx'
import { Alerta, Tarjeta } from '../components/ui.jsx'
import { fmtEth } from '../util.js'

export default function Fondos() {
  const { contrato, lector, walletVinculada, wallet } = useApp()
  const [saldo, setSaldo] = useState(null)
  const [error, setError] = useState(null)
  const cuenta = wallet?.address || walletVinculada

  const cargar = useCallback(async () => {
    if (!cuenta || !lector) return
    try {
      setSaldo(await lector.saldos(cuenta))
      setError(null)
    } catch (e) {
      setError(e?.shortMessage || e.message)
    }
  }, [cuenta, lector])

  useEffect(() => {
    cargar()
  }, [cargar])

  const tx = useTx(cargar)

  return (
    <>
      <h1>Fondos</h1>
      <Tarjeta titulo="Saldo retirable en el contrato">
        {!cuenta && <Alerta tipo="warn">Vincula y conecta una billetera para ver tus fondos.</Alerta>}
        {cuenta && (
          <>
            <p className="muted">Cuenta: <code>{cuenta}</code></p>
            <p className="saldo" data-testid="saldo">{saldo === null ? '…' : fmtEth(saldo)}</p>
            <div className="fila-acciones">
              <BotonTx
                tx={tx}
                disabled={saldo === null || saldo === 0n}
                onClick={() => tx.ejecutar(() => contrato.retirarFondos(), 'Retirar fondos')}
              >
                Retirar fondos
              </BotonTx>
              <button className="btn btn-sec" onClick={cargar}>Actualizar</button>
            </div>
          </>
        )}
        {error && <Alerta tipo="mal">{error}</Alerta>}
        <p className="muted pequeno">
          Los pagos usan el patrón pull: las garantías, avales y recompensas se acreditan como saldo y tú los retiras.
        </p>
      </Tarjeta>
    </>
  )
}
