# Contrato de tarea

**Proyecto:** Práctica 6 — DApp de Hojas de Vida (Sistemas Distribuidos, UNIVALLE)
**Issue de Linear / tasks.md:** T-13 + T-14 + T-15 (fusionadas)
**Objetivo (una frase):** Una SPA React + Vite simple con vistas por rol (postulante, garante, contratante, árbitro) que hace login con el IdP simulado, vincula la wallet, firma y envía las transacciones del contrato mostrando su estado (pendiente / confirmada / fallida) y permite retirar fondos y ver historial.

## Contexto
Frontend/UX vale 10%, pero es lo que se muestra en la defensa y lo que el chairman verifica con Playwright MCP. Para que Playwright pueda probar sin MetaMask, existe un **modo billetera de desarrollo**: solo en chainId 31337 y si `/api/config` devuelve `devWallet: true`, el usuario puede elegir una cuenta Hardhat desbloqueada (`new ethers.JsonRpcProvider(VITE_HARDHAT_RPC).getSigner(direccion)`), que firma mensajes y envía tx sin extensión. MetaMask (`ethers.BrowserProvider(window.ethereum)`) es el camino normal. Interfaces en `docs/contratos/00-interfaces-compartidas.md` (§3 puertos, §5 cuentas, §6 ABI/eventos/errores, §7 API, §8 env). ABI y dirección se obtienen de `GET /api/config`, nunca de un archivo importado.

## Stack y restricciones
- Lenguaje / framework / librerías permitidas: `npm create vite@latest frontend -- --template react` (JavaScript, versiones del template), `react-router-dom@^7`, `ethers@^6.17`. CSS plano en un archivo. `fetch` nativo.
- Tecnologías prohibidas o fuera de alcance: TypeScript, wagmi/viem, web3modal/RainbowKit, Redux, librerías de componentes (MUI, Tailwind, etc.), Angular/Vue.

## Archivos
- A crear:
  - `frontend/` completo generado por Vite; `frontend/vite.config.js` con `server.port 5173` y `server.proxy` `{ "/api": "http://localhost:4000" }`.
  - `frontend/.env.example` (interfaces §8).
  - `frontend/src/api.js`: cliente REST (token de sesión en `sessionStorage`, header Bearer, errores `{error, mensaje}` → excepción con `codigo`).
  - `frontend/src/auth.js`: PKCE (code_verifier aleatorio 32 bytes base64url, `code_challenge = base64url(SHA-256)` con `crypto.subtle`), `state`, `nonce` en `sessionStorage`; construye la URL de `idp.authorizeUrl` desde `/api/config`.
  - `frontend/src/wallet.js`: conexión MetaMask o cuenta de desarrollo, chequeo de red (`wallet_switchEthereumChain` a 31337 si difiere), contrato `new ethers.Contract(address, abi, signer)`, decodificación de errores (`contract.interface.parseError(e.data)` → nombre del error personalizado, o `reason`).
  - `frontend/src/components/TxEstado.jsx`: hook/componente `useTx()` con estados `idle → firmando → pendiente (hash) → confirmada (bloque) | fallida (motivo)`.
  - Vistas en `frontend/src/views/`: `Login.jsx`, `Callback.jsx`, `Perfil.jsx`, `Postulante.jsx`, `Garante.jsx`, `Contratante.jsx`, `Arbitro.jsx`, `Fondos.jsx` (saldo + retirar), `Historial.jsx`, `Notificaciones.jsx`. `App.jsx` con barra de navegación por rol.
- A modificar: ninguno fuera de `frontend/`.
- No tocar: `contracts/`, `backend/`, `deployments/`, raíz, `PLAN.md`, `handoff.md`, `tasks.md`.

## Interfaces y contratos

### Rutas
`/login`, `/callback`, `/perfil`, `/postulante`, `/garante`, `/contratante`, `/arbitro`, `/fondos`, `/hv/:onchainId/historial`, `/notificaciones`. Sin sesión → `/login`. Sin wallet vinculada → banner que lleva a `/perfil` y botones de tx deshabilitados.

### Flujo de login
`/login` → botón "Ingresar con Ciudadanía Digital" → `location.href = authorizeUrl?response_type=code&client_id&redirect_uri&scope=openid%20profile&state&nonce&code_challenge&code_challenge_method=S256`. `/callback` valida `state`, llama `POST /api/auth/callback {code, code_verifier, nonce}`, guarda token, va a `/perfil`.

### Perfil
Muestra claims (nombres, CI enmascarado salvo últimos 3 dígitos), selector de rol (`PATCH /api/me`), conectar wallet (MetaMask o selector "Cuenta Hardhat #n" en modo dev), vincular: `POST /api/wallet/nonce` → `signer.signMessage(mensaje)` → `POST /api/wallet/vincular`. Muestra los errores `FIRMA_INVALIDA`, `WALLET_YA_VINCULADA`, `USUARIO_YA_TIENE_WALLET` con texto claro. Si la cuenta activa de la wallet no es la vinculada, aviso y tx bloqueadas.

### Postulante
1. Editor de HV (campos de `contenido` de interfaces §7, competencias como lista) → `POST /api/hv` / `PUT /api/hv/:id`; muestra versión y hash.
2. Publicar: `registrarHojaVida(hash)` (leer `id` del evento `HojaVidaRegistrada` del receipt) → `depositarGarantia(id, {value: montoGarantia})`.
3. Invitar garante por CI: `POST /api/hv/:id/invitaciones` → `invitarGarante(onchainId, garanteWallet)`.
4. Panel de estado: estado en cadena (`obtenerHojaVida`), avales (`obtenerAvales`), versión, vencimiento.
5. Actualizar HV ya publicada: `PUT` → `actualizarHojaVida(onchainId, nuevoHash)` con aviso "los avales actuales se invalidan".
6. Cancelar (`cancelarHojaVida`), impugnar (`impugnarEvaluacion(id, hashEvidencia)` con `hashEvidencia = keccak256(toUtf8Bytes(texto))`), liberar por vencimiento (`liberarGarantias`).
7. Verificar integridad: descarga `/api/hv/:id/canonico`, calcula SHA-256 en el navegador y lo compara con `hashDocumento` en cadena (verde/rojo).

### Garante
Lista `GET /api/invitaciones` → ver HV → marcar competencias → `declaraciones/preparar` → `signMessage` → `POST declaraciones` → `certificarCompetencias(id, hashDocumento, hashCompetencias)` → `depositarAval(id, {value: montoAval})`. Puede impugnar si hay acusación de fraude.

### Contratante
Buscador (`GET /api/buscar` con q, competencia, estado) → detalle → `contratarProfesional(id, periodoSegundos)` (input en segundos, default 300 en local) → evaluar: Satisfactoria / No apta / Fraude (`{value: fianzaDenuncia}`, con advertencia de que pierde la fianza si es denuncia falsa). Botones de `liberarGarantias` / `ejecutarPenalizacion` cuando el estado lo permite.

### Árbitro
`GET /api/controversias` → ver HV, evidencia (hash) y partes → `resolverControversia(id, true|false)`.

### Común
- Fondos: `saldos(miWallet)` formateado en ETH, botón `retirarFondos()`.
- Historial: `consultarHistorial(id)` (estado, actor, fecha) + `GET /api/auditoria/:onchainId` (eventos con txHash, bloque, confirmado).
- Notificaciones: lista y marcar como leída; contador en la barra (polling cada 10 s).
- Todos los montos se muestran con `ethers.formatEther`; estados con el nombre del enum (tabla índice→nombre de §6).

### Estados de transacción (escenario 16)
Cada botón que envía una tx usa `useTx`: muestra "Esperando firma…", luego "Pendiente: 0xabc…" (con hash), luego "Confirmada en bloque N" o "Fallida: <ErrorPersonalizado>" (también si el usuario rechaza la firma: "Rechazada por el usuario"). El botón queda deshabilitado mientras está pendiente (evita doble envío). Tras confirmar, refresca los datos de la vista.

## Criterios de aceptación
- [ ] `npm run build` en `frontend/` termina sin errores.
- [ ] Con nodo + deploy + backend corriendo, `npm run dev` sirve en `http://localhost:5173` y la consola del navegador no muestra errores al cargar `/login`.
- [ ] Login completo con el IdP simulado (CI 1000001 / demo123) lleva a `/perfil` mostrando el nombre de Ciudadanía Digital.
- [ ] Vinculación de wallet funciona con la cuenta de desarrollo Hardhat #3 y muestra error legible al intentar vincular la #3 con otro usuario.
- [ ] Flujo feliz demostrable solo con la UI (modo dev wallet): Ana crea y publica la HV con depósito → invita a Bruno, Carla y Diego → cada uno certifica y deposita → estado `Certificada` → Elena busca, contrata y evalúa Satisfactoria → cualquiera libera → Bruno ve saldo 0,2 ETH y retira.
- [ ] Una tx que revierte (p. ej. Bruno deposita aval dos veces) se muestra como "Fallida: AvalDuplicado" sin romper la vista.
- [ ] Indicadores de tx pendiente / confirmada / fallida visibles en cada acción (escenario 16).
- [ ] El árbitro (CI 1000006, cuenta #1) ve la controversia y la resuelve.
- [ ] La verificación de integridad marca verde con la HV publicada y rojo si el contenido local cambió y aún no se publicó la nueva versión.
- [ ] Ningún dato personal (CI completo) se envía a la cadena ni aparece en la URL.

## Cómo probar
```
cd "D:\Universidad\2-2026\Distribuidos\practica 6\frontend"
npm install
npm run build
npm run dev
```
Comando de aceptación del coder: `npm run build` sin errores + reportar la URL `http://localhost:5173` con nodo, deploy y backend arriba. El chairman verifica los criterios observables con Playwright MCP (evidencia en `.playwright-mcp/`). Casos mínimos: login, vincular wallet, flujo feliz hasta retiro, una tx fallida mostrada correctamente.

## Fuera de alcance
- Diseño visual elaborado, responsive fino, i18n, tests unitarios de componentes.
- Firma EIP-712, IPFS, subida de PDF.
- Lógica de negocio duplicada del contrato (el frontend confía en los reverts y los muestra).
- Pruebas E2E de Playwright Test en el repo (opcional si sobra tiempo, no exigido).

---

## Entrega del coder (la llena el coder al terminar)
- Archivos cambiados: todo dentro de `frontend/` (Vite React JS + react-router-dom 7 + ethers 6): `vite.config.js`, `index.html`, `.env.example`, `src/{main,App,AppContext,api,auth,wallet,util,hooks}.js(x)`, `src/estilos.css`, `src/components/{TxEstado,ui}.jsx`, `src/views/{Login,Callback,Perfil,Postulante,Garante,Contratante,Arbitro,Fondos,Historial,Notificaciones}.jsx`. Se eliminaron los assets/CSS de ejemplo del template.
- Comando de prueba ejecutado y salida (resumen): `npm run build` en `frontend/` -> "188 modules transformed ... built in 287ms", sin errores (solo aviso de chunk > 500 kB). `npx oxlint`: solo warnings de estilo React. No probado contra backend/contrato (aun no existen).
- Criterios cumplidos / pendientes: build OK. El resto (login, vinculacion, flujo feliz, tx fallida, arbitro, integridad) esta implementado pero pendiente de verificacion en vivo con Playwright MCP (nodo + deploy + backend). Dev server: `npm run dev` en `frontend/`, http://localhost:5173.
- Dudas para el tech-lead: formas no especificadas en interfaces y asumidas defensivamente: (1) `/api/invitaciones` item con `hvId`/`hv_id`/`hv.id` y opcional `onchainId`; (2) `/api/controversias` item con `onchainId` y opcional `evidencias`, si no se lee `EvaluacionImpugnada` de `/api/auditoria`; (3) `hvDetalle.invitaciones[]` con `garanteWallet`/`wallet`; (4) `/api/hv/mias` items con `id`, `versionActual`, `onchainId`; (5) un garante invitado puede hacer `GET /api/hv/:id`.
