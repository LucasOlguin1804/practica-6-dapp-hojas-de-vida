import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { acortar } from '../util.js'

// Valor abreviado (hash / dirección) con botón para copiar el completo.
export default function Copiable({ valor, a = 8, b = 6 }) {
  const [ok, setOk] = useState(false)
  if (!valor) return <span className="muted">—</span>
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor)
      setOk(true)
      setTimeout(() => setOk(false), 1500)
    } catch {
      /* sin permiso de portapapeles */
    }
  }
  return (
    <span className="copiable">
      <code title={valor}>{acortar(valor, a, b)}</code>
      <button type="button" className="btn-icono" onClick={copiar} aria-label="Copiar al portapapeles" title={ok ? 'Copiado' : 'Copiar'}>
        {ok ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </span>
  )
}
