# 01 · Ciudadanía Digital e identidad federada

> Práctica 6 · DApp de Hojas de Vida avaladas con ETH. Este documento explica qué es Ciudadanía Digital, qué estándares usa, por qué el proyecto la simula y cómo se vincula la identidad legal con una wallet de Ethereum.
>
> Convención: lo que viene de fuentes verificadas lleva cita [n]. Lo marcado como **(aproximación)** es una inferencia razonable o una decisión del proyecto, no un dato oficial de AGETIC.

## 1. Qué es Ciudadanía Digital

Ciudadanía Digital es la identidad digital de las ciudadanas y los ciudadanos bolivianos para hacer trámites con el Estado en línea [1]. La regula la **Ley N.º 1080 de Ciudadanía Digital (11 de julio de 2018)** [2] y la administra la **AGETIC** (Agencia de Gobierno Electrónico y Tecnologías de Información y Comunicación). Los actos hechos con Ciudadanía Digital tienen validez legal según esa ley [2][3].

Ofrece tres mecanismos principales [3]:

| Mecanismo | Para qué sirve | Uso en este proyecto |
|---|---|---|
| **Autenticación** | Que una institución sepa quién es la persona, sin crearle una cuenta propia (inicio de sesión único). | Login de postulantes, garantes, contratantes y árbitro (simulado). |
| **Aprobación de documentos** | Que la persona apruebe un documento (PDF o JSON) con valor legal; garantiza integridad, temporalidad y autenticidad. AGETIC informa que la aprobación queda en un registro cronológico basado en blockchain [3][4]. | Análogo conceptual: el garante "aprueba" la HV firmando una declaración ligada a su hash SHA-256 y lo registra on-chain. |
| **Notificaciones electrónicas** | Entregar comunicaciones oficiales al buzón digital del ciudadano; tienen validez legal al ser entregadas [3][4]. | Notificaciones en la app (RF16): invitación a avalar, aval registrado, contratación, evaluación, impugnación, liquidación. |

Para usar estos mecanismos, una entidad debe adherirse formalmente ante AGETIC (Norma Técnica de Adhesión firmada por su máxima autoridad) y seguir los lineamientos técnicos vigentes [3][5].

## 2. Estándares: OAuth 2.0 y OpenID Connect

La especificación técnica de autenticación de AGETIC indica que el servicio se basa en **OpenID Connect**, una capa de identidad sobre **OAuth 2.0**, con scopes públicos (por ejemplo `profile`) y un endpoint de descubrimiento según *OpenID Connect Discovery* [6].

| Concepto | Qué es | Referencia |
|---|---|---|
| OAuth 2.0 | Marco de **autorización**: un cliente obtiene un token para acceder a recursos en nombre del usuario. | RFC 6749 |
| OpenID Connect (OIDC) | Capa de **autenticación** sobre OAuth 2.0: agrega el `id_token` (JWT firmado) que dice quién es el usuario. | OpenID Connect Core 1.0 |
| PKCE | Protege el intercambio del `code` contra intercepción, con un secreto de un solo uso por login. | RFC 7636 |
| JWT / JWK | Formato del `id_token` y publicación de las claves públicas para verificarlo. | RFC 7519, RFC 7517 |
| Buenas prácticas | Usar Authorization Code + PKCE también en clientes confidenciales; no usar el flujo implícito. | RFC 9700 (OAuth 2.0 Security BCP) |

Roles en este sistema:

- **Proveedor de identidad (IdP / OpenID Provider):** Ciudadanía Digital (aquí, simulado en `/idp`).
- **Cliente (Relying Party):** el backend de la DApp (`client_id = dapp-hojas-vida`, cliente confidencial con `client_secret`).
- **Usuario:** la persona que inicia sesión.
- **User agent:** el navegador (frontend React).

### 2.1 Flujo Authorization Code + PKCE

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant F as Frontend (React)
    participant I as IdP (Ciudadanía Digital)
    participant B as Backend (cliente OIDC)

    U->>F: "Ingresar con Ciudadanía Digital"
    F->>F: genera code_verifier (aleatorio), code_challenge = BASE64URL(SHA256(verifier)), state, nonce
    F->>I: GET /authorize?response_type=code&client_id&redirect_uri&scope=openid profile&state&nonce&code_challenge&code_challenge_method=S256
    I->>U: formulario de login (CI + contraseña)
    U->>I: credenciales
    I-->>F: 302 redirect_uri?code=...&state=...
    F->>F: verifica que state coincide
    F->>B: POST /api/auth/callback {code, code_verifier, nonce}
    B->>I: POST /token (code, redirect_uri, client_id, client_secret, code_verifier)
    I->>I: valida SHA256(code_verifier) == code_challenge, code de un solo uso
    I-->>B: {access_token, id_token, token_type, expires_in}
    B->>I: GET /jwks (clave pública RS256)
    B->>B: verifica firma, iss, aud, exp y nonce del id_token
    B-->>F: {token de sesión propio (JWT HS256, 8 h), usuario}
```

Qué protege cada parámetro:

| Parámetro | Ataque que evita |
|---|---|
| `state` | CSRF en el retorno: el frontend solo acepta el `code` si el `state` es el que él mismo generó. |
| `code_challenge` / `code_verifier` (PKCE S256) | Robo del `code`: quien lo intercepte no puede canjearlo sin el `verifier`, que nunca viajó por el navegador. |
| `nonce` | Reinyección de un `id_token` viejo: el backend exige que el `nonce` del token sea el de este login. |
| `client_secret` | Que otra aplicación canjee códigos emitidos para este cliente. |
| `redirect_uri` registrada | Que el IdP envíe el `code` a un sitio atacante. |

### 2.2 Tokens

| Token | Formato | Para qué | En el proyecto |
|---|---|---|---|
| `access_token` | Opaco (o JWT), corta vida | Llamar al `userinfo` u otras APIs del IdP. | Opaco aleatorio, válido para `GET /idp/userinfo`. |
| `id_token` | JWT firmado (RS256) | Prueba de autenticación: quién es, quién lo emitió, para qué cliente, cuándo. | RS256, `exp` 10 min, verificado con `/idp/jwks`. |
| `refresh_token` | Opaco, larga vida | Obtener nuevos tokens sin volver a pedir login. | **No implementado** (fuera de alcance). La sesión propia del backend dura 8 h. |
| Sesión del backend | JWT HS256 | Autorizar llamadas a `/api/*`. | Firmado con `SESSION_SECRET`; el frontend lo guarda en `sessionStorage`. |

Separar el token del IdP de la sesión propia es deliberado: el backend no reenvía tokens de Ciudadanía Digital al navegador ni depende del IdP en cada petición.

### 2.3 Claims

| Claim | Tipo | Origen |
|---|---|---|
| `iss`, `sub`, `aud`, `exp`, `iat`, `nonce` | Estándar OIDC Core | Obligatorios del `id_token`. |
| `name` | Estándar (`profile`) | Nombre completo. |
| `email` | Estándar (`email`) | Correo. |
| `documento_identidad`, `nombres`, `primer_apellido`, `segundo_apellido`, `fecha_nacimiento` | **(aproximación)** | Nombres elegidos para imitar los datos de un ciudadano boliviano. No se verificó el nombre exacto de estos claims en la especificación de AGETIC. |

`sub` es estable por persona (`cd-<CI>` en el mock). El backend usa `sub` como clave de usuario y `documento_identidad` como CI (columna `UNIQUE`).

## 3. Por qué un IdP simulado

1. **Credenciales:** integrarse con Ciudadanía Digital real exige que una entidad pública o habilitada firme la adhesión con AGETIC y registre su cliente (`client_id`, `client_secret`, `redirect_uri`) [5]. Un proyecto universitario no tiene ese registro.
2. **Datos personales:** usar identidades reales en una demo con blockchain pública sería un riesgo de privacidad innecesario.
3. **Reproducibilidad:** la defensa y las pruebas automatizadas (escenarios 1 y 2) deben correr sin red externa y con usuarios de prueba conocidos.

### 3.1 Cómo el mock respeta el estándar

El IdP vive en el mismo proceso Express pero **aislado**: router propio en `/idp`, claves RSA propias generadas al arrancar, usuarios propios en `backend/src/idp/usuarios.json` y **sin acceso a la base de datos** del backend. El backend lo consume por HTTP, como si fuera un servidor externo. El navegador lo visita directamente en el puerto 4000 (no por el proxy de Vite), para que se vea como otro sitio.

| Endpoint (issuer `http://localhost:4000/idp`) | Comportamiento conforme a OIDC |
|---|---|
| `GET /.well-known/openid-configuration` | Discovery: `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`, `response_types_supported=["code"]`, `code_challenge_methods_supported=["S256"]`, `id_token_signing_alg_values_supported=["RS256"]`. |
| `GET /jwks` | Clave pública RS256 con `kid`. |
| `GET /authorize` | Valida `client_id` y `redirect_uri` registrados (si no, error en HTML sin redirigir); muestra el formulario "Ciudadanía Digital (simulado)" con aviso de simulador académico. |
| `POST /authorize` | Credenciales correctas: 302 a `redirect_uri?code&state`. `code` de un solo uso, TTL 60 s, ligado a `client_id`, `redirect_uri`, `code_challenge`, `nonce` y `sub`. |
| `POST /token` | `grant_type=authorization_code`; valida cliente, `redirect_uri` y PKCE S256. Errores OAuth estándar `invalid_grant` / `invalid_client`. |
| `GET /userinfo` | Bearer `access_token` → claims. |

Lo que el mock **no** hace (y la integración real sí): consentimiento por scopes, `refresh_token`, cierre de sesión global, niveles de seguridad de autenticación (p. ej. segundo factor), aprobación de documentos y buzón de notificaciones oficiales.

**Paso a producción (aproximación):** cambiar `IDP_ISSUER`, `IDP_CLIENT_ID`, `IDP_CLIENT_SECRET` e `IDP_REDIRECT_URI` por los que entregue AGETIC, y mapear los nombres reales de los claims. El backend ya obtiene las claves desde el `jwks_uri` y valida `iss`/`aud`/`nonce`, así que el resto del flujo no cambia. Las URLs oficiales concretas no se incluyen aquí porque no se verificaron.

## 4. Vinculación identidad ↔ wallet

Ciudadanía Digital dice **quién es** la persona; la wallet dice **quién controla** una clave privada. El contrato solo ve direcciones, así que hay que unir ambas de forma verificable.

### 4.1 Firma de desafío (challenge-response)

Inspirado en *Sign-In with Ethereum* (EIP-4361), implementado con `personal_sign` (EIP-191):

1. Con sesión OIDC válida, el frontend pide `POST /api/wallet/nonce {address}`. El backend genera un nonce aleatorio de 16 bytes, válido 5 minutos y de un solo uso.
2. El usuario firma con su wallet el mensaje exacto:
   ```
   Vincular billetera a DApp Hojas de Vida
   Usuario: {usuarioId}
   Billetera: {address}
   Nonce: {nonce}
   Emitido: {ISO-8601}
   ```
3. `POST /api/wallet/vincular {address, firma}`: el backend recupera el firmante con `ethers.verifyMessage` y exige que sea `address`. Así se prueba que el usuario autenticado **controla** esa clave.
4. El backend (cuenta con `VERIFICADOR_ROLE`) llama `registrarIdentidad(wallet, identidadHash)` en el contrato y espera 1 confirmación. Si la cadena falla, se revierte la transacción de BD (`CHAIN_NO_DISPONIBLE`, 503): nunca queda una vinculación a medias.

El mensaje incluye usuario, dirección, nonce y fecha, así que una firma no sirve para otro usuario, otra wallet ni otro momento (no hay replay).

### 4.2 Anti-sybil: una identidad = una wallet

| Capa | Regla |
|---|---|
| BD off-chain | `usuarios.ci UNIQUE`, `usuarios.wallet UNIQUE`. Errores `WALLET_YA_VINCULADA` (409), `USUARIO_YA_TIENE_WALLET` (409), `FIRMA_INVALIDA` (400, escenario 2: wallet ajena). |
| Contrato | `identidadDe[wallet]` y `walletDe[identidadHash]` (mapas 1:1). Revierte `WalletYaRegistrada` / `IdentidadYaRegistrada`. Toda función de participante exige `soloVerificado`. |
| Reglas de rol | El postulante no puede ser su propio garante (`GaranteInvalido`); contratante y árbitro no pueden ser partes de la HV (`ParteInvolucrada`). |

`identidadHash = keccak256(IDENTITY_SALT + ":" + CI)`: en cadena nunca aparece el CI. La sal debe ser secreta, porque el espacio de CI es pequeño (millones de valores) y sin sal se podría recuperar por fuerza bruta.

**Límite honesto:** el anti-sybil depende de que el IdP no emita identidades falsas y de que el verificador (backend) sea honesto. Es confianza federada, no descentralizada.

## Fuentes

1. AGETIC, "¿Qué es Ciudadanía Digital?": https://agetic.gob.bo/?p=3625
2. Ley N.º 1080 de Ciudadanía Digital (2018), texto en Lexivox: https://www.lexivox.org//norms/BO-L-N1080.html · Senado: https://web.senado.gob.bo/sites/default/files/LEY%20N%C2%B01080-2018.PDF
3. AGETIC, "Lineamientos y estándares técnicos de Ciudadanía Digital v4": https://www.agetic.gob.bo/wp-content/uploads/2022/08/Lineamientos-y-estandares-tecnicos-de-ciudadania-digital-v4.pdf
4. AGETIC, Boletín Digital 038 (2025): https://agetic.gob.bo/sites/default/files/2025-10/02%20-%20Boletin%20Digital%20038.pdf
5. AGETIC, Resolución Administrativa 0114/2024: https://agetic.gob.bo/sites/default/files/2025-07/AGETIC-RA-0114-2024_0.pdf
6. AGETIC, "Ciudadanía Digital – Especificaciones técnicas para el servicio de Autenticación v2.0.0" (alojado en la intranet de AGETIC; puede requerir acceso): https://intranet.agetic.gob.bo/nube/s/TQG4JGfHaCgrBsb/download
7. Estándares IETF/OpenID: RFC 6749 (OAuth 2.0), RFC 7636 (PKCE), RFC 7519 (JWT), RFC 7517 (JWK), RFC 9700 (OAuth 2.0 Security BCP), OpenID Connect Core 1.0 y Discovery 1.0; EIP-191 y EIP-4361 (Ethereum).

Los resúmenes de [3]–[6] se basan en extractos obtenidos por búsqueda web el 2026-12-04; conviene revisarlos en la fuente antes de citarlos textualmente.
