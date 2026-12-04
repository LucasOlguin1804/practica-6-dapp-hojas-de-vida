import crypto from 'node:crypto';

// JSON canónico: claves ordenadas recursivamente, arrays en orden, sin espacios, strings NFC.
// Rechaza undefined, funciones, símbolos, bigint, NaN e Infinity.
export function canonicalizar(valor) {
  if (valor === null) return 'null';
  switch (typeof valor) {
    case 'string': return JSON.stringify(valor.normalize('NFC'));
    case 'boolean': return valor ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(valor)) throw new TypeError(`Número no canonicalizable: ${valor}`);
      return JSON.stringify(valor);
    case 'object': {
      if (Array.isArray(valor)) return `[${valor.map(canonicalizar).join(',')}]`;
      const proto = Object.getPrototypeOf(valor);
      if (proto !== Object.prototype && proto !== null) throw new TypeError('Solo se admiten objetos planos');
      const claves = Object.keys(valor).sort();
      return `{${claves.map((k) => `${JSON.stringify(k.normalize('NFC'))}:${canonicalizar(valor[k])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`Tipo no canonicalizable: ${typeof valor}`);
  }
}

// "0x" + SHA-256(utf8(texto)) en hex: cabe en bytes32.
export function sha256Hex(texto) {
  return '0x' + crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

export const hashDeObjeto = (obj) => sha256Hex(canonicalizar(obj));

// hashCompetencias: mismo algoritmo sobre el array ordenado alfabéticamente (sin duplicados).
export function ordenarCompetencias(lista) {
  return [...new Set(lista.map((c) => c.normalize('NFC')))].sort();
}
export const hashCompetencias = (lista) => hashDeObjeto(ordenarCompetencias(lista));
