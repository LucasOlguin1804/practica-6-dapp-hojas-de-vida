// Conexión de billetera (MetaMask o cuenta de desarrollo Hardhat) y utilidades del contrato.
import { BrowserProvider, Contract, JsonRpcProvider, formatEther, toBeHex } from 'ethers'
import { ApiError, mensajeError } from './api.js'

export const HARDHAT_RPC = import.meta.env.VITE_HARDHAT_RPC || 'http://127.0.0.1:8545'

export const ESTADOS = [
  'Registrada', 'GarantiaDepositada', 'PendienteAvales', 'Certificada', 'Contratada',
  'EnEvaluacion', 'EnControversia', 'Aprobada', 'NoApta', 'Fraudulenta', 'Liquidada', 'Cancelada',
]
export const RESULTADOS = ['Ninguno', 'Satisfactoria', 'NoApta', 'Fraude']
export const estadoNombre = (i) => ESTADOS[Number(i)] ?? `Desconocido(${i})`

// Cuentas Hardhat por defecto (interfaces compartidas, sección 5).
export const CUENTAS_DEV = [
  { n: 0, address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', rol: 'deployer / verificador' },
  { n: 1, address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', rol: 'árbitro' },
  { n: 2, address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', rol: 'fondo de compensación' },
  { n: 3, address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906', rol: 'postulante (Ana)' },
  { n: 4, address: '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65', rol: 'garante 1 (Bruno)' },
  { n: 5, address: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc', rol: 'garante 2 (Carla)' },
  { n: 6, address: '0x976EA74026E726554dB657fA54763abd0C3a0aa9', rol: 'garante 3 (Diego)' },
  { n: 7, address: '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955', rol: 'contratante (Elena)' },
  { n: 8, address: '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f', rol: 'garante extra (Gabriela)' },
  { n: 9, address: '0xa0Ee7A142d267C1f36714E4a8F75612F20a79720', rol: 'intruso (Hugo)' },
]

export const cuentaDevPorDireccion = (addr) =>
  CUENTAS_DEV.find((c) => c.address.toLowerCase() === (addr || '').toLowerCase())

export const crearContrato = (config, runner) => new Contract(config.contractAddress, config.abi, runner)

let lectorProvider = null
export function proveedorLectura(config) {
  if (!lectorProvider) {
    lectorProvider = new JsonRpcProvider(HARDHAT_RPC, config.chainId, { staticNetwork: true })
    lectorProvider.pollingInterval = 1000
  }
  return lectorProvider
}

async function asegurarRed(ethereum, chainIdEsperado) {
  const actual = parseInt(await ethereum.request({ method: 'eth_chainId' }), 16)
  if (actual === Number(chainIdEsperado)) return
  const hex = toBeHex(chainIdEsperado)
  try {
    await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] })
  } catch (e) {
    if (e?.code === 4902 || e?.code === -32603) {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: hex,
          chainName: 'Hardhat Local',
          rpcUrls: [HARDHAT_RPC],
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        }],
      })
    } else {
      throw e
    }
  }
}

async function armarMetaMask(config, silencioso) {
  const ethereum = window.ethereum
  if (!ethereum) throw new Error('No se detectó MetaMask. Instala la extensión o usa una cuenta de desarrollo.')
  const cuentas = await ethereum.request({ method: silencioso ? 'eth_accounts' : 'eth_requestAccounts' })
  if (!cuentas?.length) return null
  await asegurarRed(ethereum, config.chainId)
  const provider = new BrowserProvider(ethereum)
  const signer = await provider.getSigner()
  return { modo: 'metamask', signer, address: (await signer.getAddress()).toLowerCase(), etiqueta: 'MetaMask' }
}

export const conectarMetaMask = (config) => armarMetaMask(config, false)
export const reconectarMetaMask = (config) => armarMetaMask(config, true)

export async function conectarDev(config, indice) {
  if (!config.devWallet || Number(config.chainId) !== 31337) {
    throw new Error('El modo de cuenta de desarrollo no está habilitado (solo chainId 31337 y devWallet=true).')
  }
  const cuenta = CUENTAS_DEV.find((c) => c.n === Number(indice))
  if (!cuenta) throw new Error('Cuenta de desarrollo inexistente.')
  const provider = new JsonRpcProvider(HARDHAT_RPC, config.chainId, { staticNetwork: true })
  provider.pollingInterval = 1000
  try {
    const id = parseInt(await provider.send('eth_chainId', []), 16)
    if (id !== Number(config.chainId)) throw new Error(`El nodo está en la cadena ${id}, se esperaba ${config.chainId}.`)
  } catch (e) {
    throw new Error(`No se pudo conectar al nodo Hardhat en ${HARDHAT_RPC}: ${e.message}`)
  }
  const signer = await provider.getSigner(cuenta.address)
  return {
    modo: 'dev',
    signer,
    address: cuenta.address.toLowerCase(),
    etiqueta: `Cuenta Hardhat #${cuenta.n}`,
    indice: cuenta.n,
  }
}

// ---------- Decodificación de errores ----------
function buscarData(o, prof = 0) {
  if (!o || prof > 5) return null
  if (typeof o === 'string') return /^0x[0-9a-fA-F]{8,}$/.test(o) ? o : null
  if (typeof o !== 'object') return null
  for (const k of ['data', 'error', 'info', 'cause']) {
    const r = buscarData(o[k], prof + 1)
    if (r) return r
  }
  return null
}

const EXPLICACIONES = {
  NoVerificado: 'la billetera no está verificada (identidad no registrada)',
  NoAutorizado: 'no tienes permiso para esta acción',
  HojaVidaInexistente: 'la hoja de vida no existe',
  EstadoInvalido: 'la hoja de vida no está en el estado adecuado',
  MontoIncorrecto: 'el monto enviado no es el requerido',
  HashInvalido: 'hash inválido',
  HashNoCoincide: 'el hash no coincide con el de la hoja de vida',
  GaranteInvalido: 'garante inválido',
  GaranteNoInvitado: 'no fuiste invitado como garante',
  MaxInvitados: 'máximo de garantes alcanzado',
  AvalDuplicado: 'ya depositaste tu aval',
  SinCertificar: 'primero debes certificar las competencias',
  PlazoVencido: 'el plazo venció',
  PlazoNoVencido: 'el plazo aún no vence',
  PeriodoInvalido: 'periodo de evaluación fuera de rango',
  ParteInvolucrada: 'eres parte involucrada en esta hoja de vida',
  RecompensaSinFondos: 'el pool de recompensas no tiene fondos suficientes',
  SinSaldo: 'no tienes saldo para retirar',
  TransferenciaFallida: 'falló la transferencia',
  WalletYaRegistrada: 'la billetera ya está registrada',
  IdentidadYaRegistrada: 'la identidad ya está registrada',
  DireccionInvalida: 'dirección inválida',
}

// Devuelve { rechazada, texto, explicacion }
export function describirError(e, iface) {
  if (e instanceof ApiError) return { texto: mensajeError(e) }
  if (e?.code === 'ACTION_REJECTED' || e?.code === 4001 || e?.info?.error?.code === 4001) {
    return { rechazada: true, texto: 'Rechazada por el usuario' }
  }
  let nombre = null
  let args = null
  if (e?.revert?.name) {
    nombre = e.revert.name
    args = e.revert.args
  }
  if (!nombre) {
    const data = buscarData(e)
    if (data && iface) {
      try {
        const p = iface.parseError(data)
        if (p) {
          nombre = p.name
          args = p.args
        }
      } catch {
        /* error no conocido */
      }
    }
  }
  if (nombre === 'Error' && args?.length) return { texto: String(args[0]) }
  if (nombre) {
    let texto = nombre
    if (nombre === 'EstadoInvalido' && args?.length) texto += ` (estado actual: ${estadoNombre(args[0])})`
    if (nombre === 'MontoIncorrecto' && args?.length >= 2) {
      texto += ` (esperado ${formatEther(args[0])} ETH, recibido ${formatEther(args[1])} ETH)`
    }
    return { texto, explicacion: EXPLICACIONES[nombre] }
  }
  if (e?.reason) return { texto: String(e.reason) }
  return { texto: e?.shortMessage || e?.message || 'Transacción fallida' }
}

export function parsearEvento(receipt, iface, nombre) {
  for (const log of receipt.logs) {
    try {
      const p = iface.parseLog(log)
      if (p?.name === nombre) return p.args
    } catch {
      /* log de otro contrato */
    }
  }
  return null
}

export function planaHoja(h) {
  return {
    id: h.id,
    postulante: h.postulante.toLowerCase(),
    hashDocumento: h.hashDocumento,
    version: Number(h.version),
    estado: Number(h.estado),
    avalesValidos: Number(h.avalesValidos),
    totalInvitados: Number(h.totalInvitados),
    deposito: h.deposito,
    vencimientoAvales: Number(h.vencimientoAvales),
    contratante: h.contratante.toLowerCase(),
    finEvaluacion: Number(h.finEvaluacion),
    finImpugnacion: Number(h.finImpugnacion),
    resultado: Number(h.resultado),
    denunciaFalsa: h.denunciaFalsa,
    fianzaDenuncia: h.fianzaDenuncia,
    recompensaReservada: h.recompensaReservada,
  }
}

export const planaAval = (a) => ({
  garante: a.garante.toLowerCase(),
  certificado: a.certificado,
  depositado: a.depositado,
  version: Number(a.version),
  hashCompetencias: a.hashCompetencias,
  monto: a.monto,
})
