import { useState } from 'react'
import { useApp } from '../AppContext.jsx'
import { api, mensajeError } from '../api.js'
import { CUENTAS_DEV } from '../wallet.js'
import { acortar, enmascararCI } from '../util.js'
import { Alerta, Campo, Dato, Tarjeta } from '../components/ui.jsx'

export default function Perfil() {
  const {
    usuario, recargarUsuario, setUsuario, config, wallet, errorWallet,
    conectarMM, conectarCuentaDev, desconectar, walletCoincide,
  } = useApp()
  const [dev, setDev] = useState(() => {
    const porCi = { 1000001: 3, 1000002: 4, 1000003: 5, 1000004: 6, 1000005: 7, 1000006: 1, 1000007: 8, 1000008: 9 }
    return porCi[Number(usuario?.ci)] ?? 3
  })
  const [msg, setMsg] = useState(null)
  const [trabajando, setTrabajando] = useState(false)

  const cambiarRol = async (rol) => {
    setMsg(null)
    try {
      setUsuario(await api.setRol(rol))
    } catch (e) {
      setMsg({ tipo: 'mal', texto: mensajeError(e) })
    }
  }

  const vincular = async () => {
    setMsg(null)
    setTrabajando(true)
    try {
      const { mensaje } = await api.walletNonce(wallet.address)
      const firma = await wallet.signer.signMessage(mensaje)
      await api.walletVincular(wallet.address, firma)
      await recargarUsuario()
      setMsg({ tipo: 'ok', texto: 'Billetera vinculada correctamente.' })
    } catch (e) {
      const rechazo = e?.code === 'ACTION_REJECTED' || e?.code === 4001
      setMsg({ tipo: 'mal', texto: rechazo ? 'Firma rechazada por el usuario.' : mensajeError(e) })
    } finally {
      setTrabajando(false)
    }
  }

  const rolFijo = usuario.esArbitro
  return (
    <>
      <h1>Perfil</h1>
      <div className="grid-2">
        <Tarjeta titulo="Ciudadanía Digital">
          <dl className="datos">
            <Dato k="Nombre">{usuario.nombres} {usuario.apellidos}</Dato>
            <Dato k="Documento (CI)"><code>{enmascararCI(usuario.ci)}</code></Dato>
            <Dato k="Correo">{usuario.email || '—'}</Dato>
            <Dato k="Rol actual">{usuario.esArbitro ? 'árbitro' : usuario.rol || 'sin elegir'}</Dato>
          </dl>
          {rolFijo ? (
            <Alerta>Tu usuario es árbitro de la plataforma; ve al panel <b>Árbitro</b>.</Alerta>
          ) : (
            <Campo etiqueta="Elegir rol">
              <select value={usuario.rol || ''} onChange={(e) => cambiarRol(e.target.value)}>
                <option value="" disabled>Selecciona…</option>
                <option value="postulante">Postulante</option>
                <option value="garante">Garante</option>
                <option value="contratante">Contratante</option>
              </select>
            </Campo>
          )}
        </Tarjeta>

        <Tarjeta titulo="Billetera">
          {usuario.wallet ? (
            <Alerta tipo="ok">
              Billetera vinculada: <code>{usuario.wallet}</code>
              <br />
              <span className="muted">Vinculada el {usuario.walletVinculadaEn ? new Date(usuario.walletVinculadaEn).toLocaleString() : '—'}. No puede cambiarse.</span>
            </Alerta>
          ) : (
            <Alerta tipo="warn">Sin billetera vinculada. Conéctala y fírmala para poder operar en la blockchain.</Alerta>
          )}

          <h3>Conectar</h3>
          <div className="fila-acciones">
            <button className="btn" onClick={conectarMM}>Conectar MetaMask</button>
          </div>
          {config?.devWallet && (
            <div className="dev-box">
              <b>Modo desarrollo</b> (solo red local {config.chainId}): firma sin extensión.
              <div className="fila-acciones">
                <select value={dev} onChange={(e) => setDev(Number(e.target.value))} aria-label="Cuenta Hardhat">
                  {CUENTAS_DEV.map((c) => (
                    <option key={c.n} value={c.n}>Cuenta Hardhat #{c.n} — {c.rol}</option>
                  ))}
                </select>
                <button className="btn btn-sec" onClick={() => conectarCuentaDev(dev)}>Usar esta cuenta</button>
              </div>
            </div>
          )}
          {errorWallet && <Alerta tipo="mal">{errorWallet}</Alerta>}

          {wallet && (
            <div className="wallet-activa">
              <p>
                Cuenta activa: <b>{wallet.etiqueta}</b> <code>{wallet.address}</code>{' '}
                <button className="btn btn-sm btn-sec" onClick={desconectar}>Desconectar</button>
              </p>
              {!usuario.wallet && (
                <button className="btn" onClick={vincular} disabled={trabajando}>
                  {trabajando ? 'Esperando firma…' : `Vincular ${acortar(wallet.address)} a mi usuario`}
                </button>
              )}
              {usuario.wallet && !walletCoincide && (
                <Alerta tipo="mal">
                  La cuenta activa no es la billetera vinculada ({acortar(usuario.wallet)}). Cambia de cuenta: las
                  transacciones están bloqueadas.
                </Alerta>
              )}
              {usuario.wallet && walletCoincide && <Alerta tipo="ok">La cuenta activa coincide con la billetera vinculada.</Alerta>}
            </div>
          )}
          {msg && <Alerta tipo={msg.tipo}>{msg.texto}</Alerta>}
        </Tarjeta>
      </div>
    </>
  )
}
