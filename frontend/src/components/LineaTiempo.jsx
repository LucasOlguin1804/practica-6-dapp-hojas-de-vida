import { Check, X } from 'lucide-react'
import { estadoNombre } from '../wallet.js'

const PASOS = [
  { id: 'Registrada', etiqueta: 'Registrada', nombres: ['Registrada'] },
  { id: 'GarantiaDepositada', etiqueta: 'Garantía depositada', nombres: ['GarantiaDepositada'] },
  { id: 'PendienteAvales', etiqueta: 'Pendiente de avales', nombres: ['PendienteAvales'] },
  { id: 'Certificada', etiqueta: 'Certificada', nombres: ['Certificada'] },
  { id: 'Contratada', etiqueta: 'Contratada', nombres: ['Contratada'] },
  { id: 'EnEvaluacion', etiqueta: 'En evaluación', nombres: ['EnEvaluacion'] },
  { id: 'EnControversia', etiqueta: 'En controversia', nombres: ['EnControversia'], opcional: true },
  { id: 'Resultado', etiqueta: 'Resultado', nombres: ['Aprobada', 'NoApta', 'Fraudulenta'] },
  { id: 'Liquidada', etiqueta: 'Liquidada', nombres: ['Liquidada'] },
]

// Línea de tiempo de estados de la hoja de vida. `estado` puede ser el índice del enum o su nombre.
export default function LineaTiempo({ estado }) {
  if (estado === null || estado === undefined) return null
  const n = typeof estado === 'string' ? estado : estadoNombre(estado)
  const cancelada = n === 'Cancelada'
  const actual = PASOS.findIndex((p) => p.nombres.includes(n))
  const malo = n === 'NoApta' || n === 'Fraudulenta'

  return (
    <div className="timeline-wrap" data-testid="linea-tiempo">
      <ol className="timeline" aria-label={`Estado de la hoja de vida: ${n}`}>
        {PASOS.map((p, i) => {
          let clase = 'pendiente'
          if (cancelada) clase = 'pendiente'
          else if (i < actual && !(p.opcional)) clase = 'hecho'
          else if (i < actual && p.opcional) clase = 'omitido'
          else if (i === actual) clase = malo && p.id === 'Resultado' ? 'actual mal' : 'actual'
          const etiqueta = p.id === 'Resultado' && i === actual ? n.replace('NoApta', 'No apta') : p.etiqueta
          return (
            <li key={p.id} className={`paso ${clase}${p.opcional ? ' opcional' : ''}`} aria-current={i === actual ? 'step' : undefined}>
              <span className="paso-punto">{clase === 'hecho' ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
              <span className="paso-etiqueta">{etiqueta}{p.opcional && clase !== 'actual' ? ' (si hay)' : ''}</span>
            </li>
          )
        })}
      </ol>
      {cancelada && (
        <div className="rama-cancelada">
          <X size={16} /> La hoja de vida fue <b>Cancelada</b>: el recorrido terminó en esta rama.
        </div>
      )}
    </div>
  )
}
