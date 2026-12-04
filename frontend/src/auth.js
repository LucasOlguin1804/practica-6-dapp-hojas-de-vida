// OIDC Authorization Code + PKCE contra el IdP simulado.
const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const aleatorio = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))

export async function iniciarLogin(config) {
  const { authorizeUrl, clientId, redirectUri, scope } = config.idp
  const verifier = aleatorio(32)
  const state = aleatorio(16)
  const nonce = aleatorio(16)
  const challenge = b64url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  )
  sessionStorage.setItem('pkce-verifier', verifier)
  sessionStorage.setItem('pkce-state', state)
  sessionStorage.setItem('pkce-nonce', nonce)

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scope || 'openid profile',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  // URLSearchParams codifica el espacio como "+"; el IdP espera %20.
  window.location.href = `${authorizeUrl}?${params.toString().replace(/\+/g, '%20')}`
}

// Valida el retorno del IdP. Devuelve { code, verifier, nonce } o lanza Error.
export function leerCallback(search) {
  const p = new URLSearchParams(search)
  if (p.get('error')) throw new Error(`El proveedor de identidad devolvió un error: ${p.get('error')}`)
  const code = p.get('code')
  const state = p.get('state')
  const esperado = sessionStorage.getItem('pkce-state')
  if (!code) throw new Error('Falta el código de autorización en la respuesta.')
  if (!esperado || state !== esperado) throw new Error('El parámetro state no coincide: posible intento de falsificación (CSRF).')
  return {
    code,
    verifier: sessionStorage.getItem('pkce-verifier'),
    nonce: sessionStorage.getItem('pkce-nonce'),
  }
}

export function limpiarPkce() {
  ;['pkce-verifier', 'pkce-state', 'pkce-nonce'].forEach((k) => sessionStorage.removeItem(k))
}
