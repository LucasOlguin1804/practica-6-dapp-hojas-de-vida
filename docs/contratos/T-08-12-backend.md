# Contrato de tarea

**Proyecto:** Práctica 6 — DApp de Hojas de Vida (Sistemas Distribuidos, UNIVALLE)
**Issue de Linear / tasks.md:** T-08 + T-09 + T-10 + T-11 + T-12 (fusionadas)
**Objetivo (una frase):** Un único servidor Express (puerto 4000) que sirve el IdP simulado de Ciudadanía Digital en `/idp/*` y la API en `/api/*`: login OIDC con PKCE, sesión y roles, vinculación de wallet por firma de nonce con registro anti-sybil en cadena, CRUD de hoja de vida con JSON canónico + SHA-256 y versionado, invitaciones/declaraciones/notificaciones, buscador, auditoría e indexador de eventos con confirmaciones, idempotencia y RPC con fallback.

## Contexto
Ciudadanía Digital vale 20% y la arquitectura distribuida 15%. Decisión: un solo proceso para minimizar piezas; el IdP se monta como router aislado (sus propias claves RS256, sus propios usuarios en JSON, sin acceso a la BD del backend) y el backend lo consume por HTTP como si fuera externo (cliente confidencial). Almacenamiento off-chain en `node:sqlite` (sin instalación). En cadena solo hashes, direcciones, estados y montos. Interfaces fijadas en `docs/contratos/00-interfaces-compartidas.md` (§3 puertos, §4 deployment, §5 cuentas, §6 ABI/eventos, §7 API, §8 env). Esta tarea corre en paralelo al contrato Solidity: programar contra §6 y usar un servicio de cadena inyectable para las pruebas.

## Stack y restricciones
- Lenguaje / framework / librerías permitidas: Node 24, JavaScript ESM (`"type": "module"`), `express@^4.22`, `node:sqlite` (`DatabaseSync`), `jose@^6`, `ethers@^6.17`, `dotenv`, `cors`; pruebas con `node:test` + `supertest@^7`. `node:crypto` para SHA-256, PKCE, nonces y claves RSA.
- Tecnologías prohibidas o fuera de alcance: TypeScript, PostgreSQL, Prisma, ORMs, `better-sqlite3` u otras nativas, `oidc-provider`, `passport`, `jsonwebtoken`, NestJS, Docker, envío real de correos.

## Archivos
- A crear (estructura sugerida; los nombres internos pueden variar si se respeta la API):
  - `backend/package.json` scripts: `dev` = `node --watch src/server.js`, `start` = `node src/server.js`, `test` = `node --test --test-concurrency=1`.
  - `backend/.env.example` (interfaces §8).
  - `backend/src/server.js` (carga env, abre BD, crea servicio de cadena, `createApp`, `listen`, arranca indexador).
  - `backend/src/app.js` → `export function createApp({ db, chain, config })` (inyección de dependencias; no lee env ni abre sockets).
  - `backend/src/config.js`, `backend/src/db.js` (`abrirDb(path)` crea esquema idempotente con `CREATE TABLE IF NOT EXISTS`).
  - `backend/src/idp/router.js`, `backend/src/idp/usuarios.json`, `backend/src/idp/login.html` (o plantilla en string).
  - `backend/src/auth/` (callback OIDC, sesión JWT, middleware `requiereSesion`, `requiereArbitro`).
  - `backend/src/wallet/`, `backend/src/hv/` (incluye `canonico.js` con `canonicalizar(obj)` y `sha256Hex(str)`), `backend/src/notificaciones/`, `backend/src/auditoria/`, `backend/src/buscar/`.
  - `backend/src/chain/` → `crearServicioCadena(config)` con `provider` (FallbackProvider), `contrato`, `registrarIdentidad(wallet, identidadHash)`, `estadoRpc()`; y `indexador.js`.
  - `backend/test/escenario1-login.test.js`, `backend/test/escenario2-wallet.test.js`, `backend/test/escenario7-hv.test.js`, `backend/test/canonico.test.js`.
- A modificar: ninguno fuera de `backend/`.
- No tocar: `contracts/`, `frontend/`, `deployments/` (solo leer), raíz (`package.json`, `.gitignore`, README los crea T-05), `PLAN.md`, `handoff.md`, `tasks.md`.

## Interfaces y contratos

### API
Exactamente la de interfaces §7 (rutas, cuerpos, códigos de error, formas `usuario`, `hvDetalle`, `contenido`). CORS solo para `FRONTEND_ORIGIN`. `express.urlencoded` habilitado en `/idp`.

### IdP simulado (`/idp`)
- Cliente registrado: `IDP_CLIENT_ID` / `IDP_CLIENT_SECRET` con `redirect_uri` permitido `IDP_REDIRECT_URI`. Rechaza otros con error OAuth (`invalid_request` / `unauthorized_client`, mostrado en HTML, sin redirigir a URIs no registradas).
- Claves RS256 generadas al arrancar (`jose.generateKeyPair('RS256')`), `kid` fijo por proceso, publicadas en `/idp/jwks`.
- Codes: en memoria, un solo uso, TTL 60 s, ligados a `client_id`, `redirect_uri`, `code_challenge`, `nonce`, `sub`. `/idp/token` valida `S256(code_verifier) == code_challenge` (base64url), si no `invalid_grant`.
- `id_token` RS256, `exp` 10 min, `aud = client_id`, `iss = IDP_ISSUER`, claims de interfaces §7. `access_token` opaco aleatorio válido para `/idp/userinfo`.
- `sub` estable por usuario (p. ej. `"cd-" + CI`). Página de login con título "Ciudadanía Digital (simulado)" y aviso visible de que es un simulador académico.

### Login en el backend
`POST /api/auth/callback {code, code_verifier, nonce}`:
1. `fetch(IDP_ISSUER + "/token")` con `client_secret` (cliente confidencial).
2. Verifica `id_token` con `jose.createRemoteJWKSet(IDP_ISSUER + "/jwks")`, `issuer`, `audience`, y `nonce` igual al recibido (`NONCE_INVALIDO`).
3. Upsert de `usuarios` por `sub` (ci = `documento_identidad`). `esArbitro` = CI ∈ `ARBITRO_CIS`. `rol` por defecto `postulante`.
4. Emite sesión `jose.SignJWT` HS256 con `SESSION_SECRET`, `sub = usuario.id`, `exp 8h`. Responde `{token, usuario}`.
5. Registra `auditoria` (`LOGIN`).

### Vinculación de wallet (escenarios 1–2)
- `POST /api/wallet/nonce {address}`: valida dirección (`ethers.isAddress`), crea nonce aleatorio (16 bytes hex), guarda `{nonce, usuarioId, address(lower), mensaje, expira (5 min), usado:false}`; devuelve el mensaje exacto de interfaces §7.
- `POST /api/wallet/vincular {address, firma}`: busca nonce vigente no usado de ese usuario y address (`NONCE_INVALIDO`); `ethers.verifyMessage(mensaje, firma).toLowerCase() === address` o `FIRMA_INVALIDA` (wallet ajena: firma hecha con otra clave); si el usuario ya tiene wallet `USUARIO_YA_TIENE_WALLET`; si la wallet pertenece a otro usuario `WALLET_YA_VINCULADA` (además `UNIQUE` en la columna); marca nonce usado. Luego `chain.registrarIdentidad(address, identidadHash)` y espera 1 confirmación; si falla (RPC caído, revert `WalletYaRegistrada`/`IdentidadYaRegistrada`) se revierte la transacción de BD y responde `CHAIN_NO_DISPONIBLE` 503 o `WALLET_YA_VINCULADA` 409 según el error. `identidadHash = keccak256(toUtf8Bytes(IDENTITY_SALT + ":" + ci))`, se guarda en `usuarios.identidad_hash`. Auditoría `WALLET_VINCULADA` / `WALLET_RECHAZADA` con motivo.

### Hoja de vida, JSON canónico y versionado (escenario 7)
- `canonicalizar` y hash según interfaces §7. Validación mínima de `contenido` (nombres y profesion string no vacíos, arrays presentes). Se guarda el texto canónico tal cual, para que `GET /api/hv/:id/canonico` devuelva exactamente los bytes hasheados.
- `PUT /api/hv/:id` crea versión `n+1` (no sobrescribe). Si el contenido canónico es idéntico al actual, responde 200 sin nueva versión.
- `declaraciones` guardan `version` y `hash_documento`; en `hvDetalle` `vigente = (declaracion.version == versionActual)`.
- Acceso a `GET /api/hv/:id`: dueño, garantes invitados, árbitro, y cualquier usuario con wallet vinculada si la HV ya está en cadena (consulta de contratantes). Los datos de CI del postulante nunca se exponen a terceros.

### Invitaciones, declaraciones y notificaciones
- Invitación por CI del garante: el garante debe existir y tener wallet (`GARANTE_SIN_WALLET`), no puede ser el dueño (`GARANTE_INVALIDO`), máx. 5 por HV (`MAX_INVITADOS`), única por par (`YA_INVITADO`). Crea notificación `INVITACION` al garante. Devuelve `garanteWallet` para que el frontend llame `invitarGarante` en cadena.
- Declaración: `preparar` calcula `hashCompetencias` y el mensaje `"Declaro que avalo las competencias {lista} de la hoja de vida {hvId} con hash {hashDocumento}. hashCompetencias: {hashCompetencias}"`; `POST declaraciones` verifica `verifyMessage` contra la wallet del garante y guarda. Las competencias deben ser subconjunto de `contenido.competencias` (`COMPETENCIA_INVALIDA`).
- Notificaciones en app (RF16): creadas por invitaciones y por el indexador (ver abajo). Sin correo real.

### Buscador (RF10)
`GET /api/buscar`: solo HV con `onchain_id`; filtra por `estado` (nombre del enum, default `Certificada`), `q` (LIKE sobre nombres/profesion/resumen) y `competencia` (LIKE sobre competencias). Datos de la versión actual + proyección `hv_onchain`.

### Indexador (T-12)
- Bucle cada `INDEXER_POLL_MS`: `head = provider.getBlockNumber()`, `seguro = head - CONFIRMATIONS`, `desde = cursor + 1` (cursor inicial = `deployBlock - 1`), `hasta = min(seguro, desde + 499)`. Si `desde > hasta`, esperar.
- `contrato.queryFilter("*", desde, hasta)`; por cada log parseado, en una transacción de BD: `INSERT OR IGNORE INTO eventos_chain (... UNIQUE(tx_hash, log_index))` (idempotencia: reprocesar un rango no duplica nada), aplicar efectos, y actualizar cursor + hash del bloque `hasta` en `indexer_estado`.
- Detección de reorg: al inicio de cada vuelta comparar el hash guardado del bloque cursor con `provider.getBlock(cursor).hash`; si difiere, borrar `eventos_chain` con `block_number > cursor - 2*CONFIRMATIONS`, retroceder el cursor a ese bloque y reprocesar. (En Hardhat no hay reorgs: basta con que el código exista y se documente.)
- Efectos: para cada evento con `id`, refrescar la proyección `hv_onchain` leyendo `contrato.obtenerHojaVida(id, { blockTag: hasta })` (fuente de verdad = contrato). `HojaVidaRegistrada` vincula `hojas_vida.onchain_id` buscando la HV cuyo hash de alguna versión coincide y cuyo dueño tiene wallet = `postulante`. Notificaciones: `AvalRegistrado` → postulante; `ProfesionalContratado`, `EvaluacionRegistrada`, `GarantiaLiberada`, `PenalizacionEjecutada` → partes involucradas; `EvaluacionImpugnada` → usuarios árbitro.
- Si el RPC falla, registrar el error, no avanzar el cursor y reintentar en la siguiente vuelta (el servidor no se cae).
- `INDEXER_ENABLED=false` lo desactiva (pruebas).

### RPC con fallback (escenario 15)
`RPC_URLS` separadas por coma → `new ethers.FallbackProvider(urls.map((u, i) => ({ provider: new ethers.JsonRpcProvider(u, CHAIN_ID, { staticNetwork: true }), priority: i + 1, stallTimeout: 1500, weight: 1 })), CHAIN_ID, { quorum: 1 })`. El firmante verificador es `new ethers.Wallet(VERIFIER_PRIVATE_KEY, provider)`. `GET /api/salud` informa el estado de cada URL por separado (con timeout corto).

### Esquema `node:sqlite` mínimo
`usuarios(id, sub UNIQUE, ci UNIQUE, nombres, apellidos, email, rol, es_arbitro, wallet UNIQUE NULL, identidad_hash, wallet_vinculada_en, creado_en)`, `nonces_wallet`, `hojas_vida(id, usuario_id, onchain_id UNIQUE NULL, version_actual, creado_en, actualizado_en)`, `hv_versiones(hv_id, version, contenido_canonico, hash, creado_en, UNIQUE(hv_id, version))`, `invitaciones(UNIQUE(hv_id, garante_id))`, `declaraciones`, `notificaciones`, `auditoria(id, usuario_id, accion, entidad, entidad_id, detalle_json, creado_en)`, `eventos_chain(block_number, block_hash, tx_hash, log_index, nombre, hv_onchain_id, args_json, UNIQUE(tx_hash, log_index))`, `hv_onchain(onchain_id PK, postulante, hash_documento, version, estado, estado_nombre, avales_validos, contratante, bloque)`, `indexer_estado(clave PK, valor)`. BigInt de ethers se serializa como string en `args_json`.

### `GET /api/config`
Lee `DEPLOYMENT_FILE`; si no existe, responde 200 con `contractAddress: null` y `abi: []` (el frontend muestra "contrato no desplegado") en vez de caerse. `devWallet` = `DEV_WALLET === "true"` y `chainId == 31337`.

## Criterios de aceptación
- [ ] `npm test` en `backend/` pasa sin nodo Hardhat corriendo (cadena simulada inyectada: objeto con `registrarIdentidad` stub y `estadoRpc`), con BD `:memory:` y el IdP sirviendo en un puerto efímero (`app.listen(0)` y `IDP_ISSUER` apuntando a él).
- [ ] Escenario 1 (registro de postulante) automatizado: GET `/idp/authorize` devuelve el formulario; POST con CI 1000001 / `demo123` → 302 con `code` y `state`; `POST /api/auth/callback` → 200 `{token, usuario}` con `ci = "1000001"`; `GET /api/me` con el token devuelve el usuario; reusar el mismo code → error; `code_verifier` incorrecto → error; contraseña incorrecta → no hay redirect con code; `redirect_uri` no registrada → rechazada.
- [ ] Escenario 1 (cont.): vincular wallet con firma válida → 200, `usuario.wallet` en minúsculas y `registrarIdentidad` del stub llamado una vez con `identidadHash` correcto.
- [ ] Escenario 2 (billetera ajena): firma hecha por otra clave → 400 `FIRMA_INVALIDA`; wallet ya vinculada a otro usuario (aunque firme bien) → 409 `WALLET_YA_VINCULADA`; usuario que ya tiene wallet intenta otra → 409 `USUARIO_YA_TIENE_WALLET`; nonce reutilizado o expirado → 400 `NONCE_INVALIDO`; stub de cadena que lanza → 503 `CHAIN_NO_DISPONIBLE` y la wallet NO queda vinculada en BD.
- [ ] Escenario 7 (backend): crear HV → versión 1 con hash `0x` + 64 hex; `PUT` con cambio → versión 2, hash distinto, versión 1 sigue listada; declaración hecha sobre la versión 1 aparece con `vigente: false`; `GET /api/hv/:id/canonico?version=1` hasheado con SHA-256 da el hash de la versión 1.
- [ ] `canonicalizar` es determinista: mismo objeto con claves en distinto orden → mismo string y hash; rechaza `undefined`/`NaN`.
- [ ] Prueba manual con nodo + deploy (`npm run dev`): `GET /api/salud` muestra el RPC ok y el indexador avanzando; tras una tx de `registrarHojaVida` hecha desde consola Hardhat, `eventos_chain` la registra una sola vez aunque se reinicie el backend (idempotencia) y solo cuando tiene `CONFIRMATIONS` bloques encima.
- [ ] Escenario 15 (manual, documentado en el README del backend): con `RPC_URLS=http://127.0.0.1:1,http://127.0.0.1:8545` el backend sigue leyendo bloques y `/api/salud` marca la primera URL como caída.
- [ ] Ningún endpoint devuelve CI de otro usuario; la auditoría registra LOGIN, WALLET_VINCULADA, WALLET_RECHAZADA, HV_CREADA, HV_VERSION, INVITACION, DECLARACION.
- [ ] El servidor no se cae si el RPC o el archivo de deployment no están disponibles al arrancar.

## Cómo probar
```
cd "D:\Universidad\2-2026\Distribuidos\practica 6\backend"
npm install
npm test
```
Debe terminar con `# fail 0`. Casos mínimos: los de los criterios de escenarios 1, 2 y 7 más `canonico`. Prueba de integración manual: terminal 1 `npm --prefix contracts run nodo`, terminal 2 `npm --prefix contracts run deploy:local`, terminal 3 `copy .env.example .env` y `npm run dev`; verificar `curl http://localhost:4000/api/salud` y `curl http://localhost:4000/idp/.well-known/openid-configuration`.

## Fuera de alcance
- Integración real con AGETIC, correo/SMS, almacenamiento de archivos PDF/IPFS, cifrado de documentos.
- Refresh tokens, logout global del IdP, consentimiento por scopes, PKCE `plain`.
- Escribir en cadena cualquier cosa distinta de `registrarIdentidad` (las demás tx las firma el usuario desde el frontend).
- Escenario 16 (lo cubre el frontend) y pruebas automatizadas contra un nodo real.

---

## Entrega del coder (la llena el coder al terminar)
- Archivos cambiados: todo bajo `backend/` (package.json, .env.example, README.md, src/{server,app,config,db,errors}.js, src/idp/{router.js,usuarios.json}, src/auth/{router,sesion,usuario}.js, src/wallet/router.js, src/hv/{canonico,servicio,router}.js, src/notificaciones/{servicio,router}.js, src/auditoria/{servicio,router}.js, src/buscar/router.js, src/chain/{servicio,indexador,estados}.js, test/{helpers,canonico,escenario1-login,escenario2-wallet,escenario7-hv,indexador}.test.js).
- Comando de prueba ejecutado y salida (resumen): `npm test` en backend/ -> tests 40, pass 40, fail 0. Arranque manual (`node src/server.js`): levanta en :4000; `GET /api/config`, `/idp/.well-known/openid-configuration` y `/api/salud` responden 200 (con nodo apagado: rpc ok:false, indexador reintenta sin caerse).
- Criterios cumplidos / pendientes: automatizados cumplidos (escenarios 1, 2, 7, canonico, mas pruebas de indexador con cadena falsa: confirmaciones, idempotencia, fallo de RPC, reorg). Pendientes (requieren nodo): prueba manual de indexador contra Hardhat y escenario 15 (documentado en backend/README.md).
- Dudas para el tech-lead: ver desviaciones en el reporte (montoAval/fianzaDenuncia, hvId del mensaje de declaracion, indexador en modo espera, reserva de wallet con compensacion).
