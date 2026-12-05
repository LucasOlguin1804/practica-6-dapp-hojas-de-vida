// Cliente REST del backend. Token de sesión en sessionStorage.
const BASE = import.meta.env.VITE_API_URL || ''
const CLAVE_TOKEN = 'sesion-token'

export class ApiError extends Error {
  constructor(codigo, mensaje, status) {
    super(mensaje || codigo)
    this.codigo = codigo
    this.mensaje = mensaje || codigo
    this.status = status
  }
}

export const getToken = () => sessionStorage.getItem(CLAVE_TOKEN)
export const setToken = (t) => sessionStorage.setItem(CLAVE_TOKEN, t)
export const clearToken = () => sessionStorage.removeItem(CLAVE_TOKEN)

const TEXTOS = {
  FIRMA_INVALIDA: 'La firma no es válida: la cuenta que firmó no coincide con la billetera indicada.',
  NONCE_INVALIDO: 'El código de desafío expiró o ya fue usado. Intenta de nuevo.',
  WALLET_YA_VINCULADA: 'Esta billetera ya está vinculada a otro usuario.',
  USUARIO_YA_TIENE_WALLET: 'Tu usuario ya tiene una billetera vinculada y no se puede cambiar.',
  CHAIN_NO_DISPONIBLE: 'La blockchain no está disponible en este momento.',
  CODIGO_INVALIDO: 'El código del proveedor de identidad no es válido o expiró.',
  GARANTE_SIN_WALLET: 'Ese garante aún no ha vinculado su billetera.',
  GARANTE_INVALIDO: 'No puedes invitarte a ti mismo como garante.',
  MAX_INVITADOS: 'Se alcanzó el máximo de garantes invitados (5).',
  YA_INVITADO: 'Ese garante ya fue invitado.',
  DOCUMENTO_INEXISTENTE: 'Uno de los documentos de respaldo no está subido. Súbelo de nuevo.',
  ARCHIVO_DEMASIADO_GRANDE: 'El archivo excede el máximo de 2 MB.',
  TIPO_INVALIDO: 'Solo se admiten archivos PDF, PNG o JPG.',
  TIPO_NO_COINCIDE: 'El contenido del archivo no corresponde a su extensión.',
  SIN_ACCESO: 'No tienes permiso para ver este recurso.',
  PARAMETRO_INVALIDO: 'Alguno de los filtros numéricos no es válido.',
}

export function mensajeError(e) {
  if (!e) return 'Error desconocido'
  if (e instanceof ApiError) return TEXTOS[e.codigo] || e.mensaje || e.codigo
  return e.message || String(e)
}

async function peticion(ruta, { method = 'GET', body, texto = false, binario = false } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(`${BASE}${ruta}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('RED', 'No se pudo conectar con el backend (¿está corriendo en el puerto 4000?).', 0)
  }
  if (!res.ok) {
    let data = null
    try {
      data = await res.json()
    } catch {
      /* sin cuerpo JSON */
    }
    if (res.status === 401 && token) {
      clearToken()
      window.dispatchEvent(new Event('sesion-expirada'))
    }
    throw new ApiError(data?.error || `HTTP_${res.status}`, data?.mensaje, res.status)
  }
  if (binario) return res.arrayBuffer()
  return texto ? res.text() : res.json()
}

export const api = {
  config: () => peticion('/api/config'),
  callback: (code, code_verifier, nonce) =>
    peticion('/api/auth/callback', { method: 'POST', body: { code, code_verifier, nonce } }),
  me: () => peticion('/api/me'),
  setRol: (rol) => peticion('/api/me', { method: 'PATCH', body: { rol } }),
  walletNonce: (address) => peticion('/api/wallet/nonce', { method: 'POST', body: { address } }),
  walletVincular: (address, firma) =>
    peticion('/api/wallet/vincular', { method: 'POST', body: { address, firma } }),
  hvMias: () => peticion('/api/hv/mias'),
  hvCrear: (contenido) => peticion('/api/hv', { method: 'POST', body: { contenido } }),
  hvActualizar: (id, contenido) => peticion(`/api/hv/${id}`, { method: 'PUT', body: { contenido } }),
  hv: (id) => peticion(`/api/hv/${id}`),
  hvCanonico: (id, version) =>
    peticion(`/api/hv/${id}/canonico${version ? `?version=${version}` : ''}`, { texto: true }),
  invitar: (id, ciGarante) =>
    peticion(`/api/hv/${id}/invitaciones`, { method: 'POST', body: { ciGarante } }),
  invitaciones: () => peticion('/api/invitaciones'),
  declaracionPreparar: (id, competencias) =>
    peticion(`/api/hv/${id}/declaraciones/preparar`, { method: 'POST', body: { competencias } }),
  declaracionEnviar: (id, competencias, firma) =>
    peticion(`/api/hv/${id}/declaraciones`, { method: 'POST', body: { competencias, firma } }),
  buscar: (filtros) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(filtros || {})) {
      if (v !== undefined && v !== null && String(v).trim() !== '') p.set(k, String(v).trim())
    }
    return peticion(`/api/buscar?${p.toString()}`)
  },
  documentoSubir: (nombre, tipo, contenidoBase64) =>
    peticion('/api/documentos', { method: 'POST', body: { nombre, tipo, contenidoBase64 } }),
  documentoDescargar: (sha256) => peticion(`/api/documentos/${sha256}`, { binario: true }),
  notificaciones: () => peticion('/api/notificaciones'),
  notificacionLeida: (id) => peticion(`/api/notificaciones/${id}/leida`, { method: 'POST' }),
  auditoria: (onchainId) => peticion(`/api/auditoria/${onchainId}`),
  controversias: () => peticion('/api/controversias'),
}
