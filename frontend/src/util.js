import { formatEther } from 'ethers'

export const fmtEth = (wei) => {
  try {
    return `${formatEther(BigInt(wei ?? 0))} ETH`
  } catch {
    return '—'
  }
}

export const fmtFecha = (seg) => (seg && Number(seg) > 0 ? new Date(Number(seg) * 1000).toLocaleString() : '—')

export const acortar = (s, a = 6, b = 4) => (s && s.length > a + b + 2 ? `${s.slice(0, a + 2)}…${s.slice(-b)}` : s || '—')

export const mismaDir = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

export const enmascararCI = (ci) => {
  const s = String(ci ?? '')
  return s.length <= 3 ? s : '*'.repeat(s.length - 3) + s.slice(-3)
}

export async function sha256Hex(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return '0x' + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const contenidoVacio = (nombres = '') => ({
  nombres,
  profesion: '',
  resumen: '',
  experiencia: [],
  educacion: [],
  competencias: [],
})

export function normalizarContenido(c) {
  const base = contenidoVacio()
  return {
    ...base,
    ...(c || {}),
    experiencia: (c?.experiencia || []).map((x) => ({ cargo: '', empresa: '', desde: '', hasta: '', descripcion: '', ...x })),
    educacion: (c?.educacion || []).map((x) => ({ titulo: '', institucion: '', ...x, anio: String(x?.anio ?? '') })),
    competencias: [...(c?.competencias || [])],
  }
}

// Lo que se envía al backend: anio numérico cuando es posible, sin filas vacías.
export function contenidoParaEnviar(c) {
  return {
    ...c,
    experiencia: c.experiencia.filter((x) => x.cargo.trim() || x.empresa.trim()),
    educacion: c.educacion
      .filter((x) => x.titulo.trim() || x.institucion.trim())
      .map((x) => ({ ...x, anio: /^\d+$/.test(x.anio) ? Number(x.anio) : x.anio })),
    competencias: c.competencias.map((s) => s.trim()).filter(Boolean),
  }
}
