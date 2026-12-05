# Interfaces compartidas (fuente de verdad entre tareas)

Documento del tech-lead. Lo leen las tres tareas (T-05+06+07, T-08..12, T-13..15). Si una tarea necesita cambiar algo de aquí, se devuelve al tech-lead; no se cambia en silencio.

## 1. Stack fijado

| Pieza | Elección | Versión |
|---|---|---|
| Runtime | Node.js (instalado) | 24.21 |
| Contratos | Hardhat 2 (CommonJS, JavaScript) + `@nomicfoundation/hardhat-toolbox@hh2` (ethers v6, chai 4, mocha, network-helpers, solidity-coverage, hardhat-verify) | hardhat 2.30.0, toolbox 6.1.2 |
| Solidity | `pragma solidity 0.8.24;` optimizer on, runs 200 | 0.8.24 |
| Librería de contratos | `@openzeppelin/contracts` (AccessControl, ReentrancyGuard) | ^5.6 |
| Web3 | ethers v6 en contratos, backend y frontend (sin viem/wagmi) | ^6.17 |
| Backend | Express 4, ESM (`"type": "module"`), JavaScript | express ^4.22 |
| Almacenamiento | `node:sqlite` (`DatabaseSync`, incorporado en Node 24, sin compilación). Tests con `:memory:` | — |
| Tokens | `jose` (RS256 para el IdP simulado, HS256 para la sesión del backend) | ^6 |
| Tests backend | `node:test` + `supertest` | supertest ^7 |
| Frontend | React + Vite generado con `npm create vite@latest frontend -- --template react` (aceptar versiones del template), JavaScript, `react-router-dom` ^7, ethers v6. CSS plano, sin librería de UI | — |
| Otros permitidos | `dotenv`, `cors` | — |

Prohibido (fuera de alcance para mañana): TypeScript, PostgreSQL, Docker, Prisma, NestJS, viem/wagmi, `oidc-provider`, librerías UI, dependencias nativas que compilen (better-sqlite3, etc.).

Por qué Hardhat 2 y no 3: HH3 es ESM-only, cambia el runner de pruebas y los plugins; HH2 + toolbox `hh2` es el camino documentado con mocha/chai/ethers v6 y menos fricción. Hardhat 2 puede mostrar un aviso de versión de Node: no bloquea.

## 2. Estructura del repositorio

```
practica 6/
├── package.json            # scripts de conveniencia (npm --prefix ...), sin dependencias
├── .gitignore  README.md  PLAN.md  handoff.md  tasks.md
├── contracts/              # proyecto Hardhat (T-05+06+07)
│   ├── contracts/HojasDeVida.sol
│   ├── contracts/test/AtacanteReentrancy.sol   # solo para pruebas (deseable)
│   ├── test/*.test.js
│   ├── scripts/deploy.js   scripts/nodo.js
│   ├── hardhat.config.js   .env.example
├── deployments/            # salida del deploy: localhost.json (se regenera, gitignored), sepolia.json (se versiona como evidencia)
├── backend/                # Express + IdP simulado + indexador (T-08..12)
│   ├── src/  test/  data/(gitignored)  .env.example
├── frontend/               # React + Vite (T-13..15)
└── docs/                   # contratos de tarea, arquitectura, modelo económico
```

`.gitignore` raíz: `node_modules/`, `.env`, `contracts/artifacts/`, `contracts/cache/`, `contracts/coverage/`, `contracts/coverage.json`, `contracts/typechain-types/`, `backend/data/`, `frontend/dist/`, `deployments/localhost.json`, `.playwright-mcp/`.

## 3. Puertos y procesos (4 terminales)

| Proceso | Comando | Puerto |
|---|---|---|
| Nodo Hardhat (minado por intervalo de 2 s + automine) | `npm --prefix contracts run nodo` | 8545, chainId 31337 |
| Deploy local | `npm --prefix contracts run deploy:local` | escribe `deployments/localhost.json` |
| Backend (API `/api/*` + IdP `/idp/*` + indexador) | `npm --prefix backend run dev` | 4000 |
| Frontend | `npm --prefix frontend run dev` | 5173 (proxy `/api` → 4000) |

El IdP vive en el mismo proceso Express, montado en `/idp`, con su propio router, sus propias claves y sin acceso a la base de datos del backend (simula un sistema externo). Issuer: `http://localhost:4000/idp`. El navegador visita el IdP directamente en el puerto 4000 (no por el proxy), para que se vea como un sitio distinto.

## 4. Artefacto de despliegue (ABI + dirección)

`deployments/<network>.json` (network = `localhost` | `sepolia`), generado por `contracts/scripts/deploy.js`:

```json
{
  "network": "localhost",
  "chainId": 31337,
  "address": "0x...",
  "deployBlock": 1,
  "params": { "arbitro": "0x...", "fondoCompensacion": "0x...", "verificador": "0x...",
              "montoGarantia": "300000000000000000", "plazoAvales": 600, "ventanaImpugnacion": 120,
              "plazoEvaluacionMin": 60, "plazoEvaluacionMax": 2592000 },
  "abi": [ ... ]
}
```

- Backend: lo lee de la ruta `DEPLOYMENT_FILE` (default `../deployments/localhost.json`).
- Frontend: NO importa el archivo; lo obtiene en tiempo de ejecución con `GET /api/config`. Así frontend y contrato se desacoplan.

## 5. Cuentas Hardhat de prueba (mnemónico por defecto `test test ... junk`)

| # | Dirección | Rol | Usuario IdP (CI) |
|---|---|---|---|
| 0 | 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 | deployer, DEFAULT_ADMIN, VERIFICADOR (backend) | — |
| 1 | 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 | árbitro (ARBITRO_ROLE) | 1000006 Fernando Árbitro |
| 2 | 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC | fondo de compensación | — |
| 3 | 0x90F79bf6EB2c4f870365E785982E1f101E93b906 | postulante | 1000001 Ana Postulante |
| 4 | 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 | garante 1 | 1000002 Bruno Garante |
| 5 | 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc | garante 2 | 1000003 Carla Garante |
| 6 | 0x976EA74026E726554dB657fA54763abd0C3a0aa9 | garante 3 | 1000004 Diego Garante |
| 7 | 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955 | contratante | 1000005 Elena Contratante |
| 8 | 0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f | garante extra | 1000007 Gabriela Garante |
| 9 | 0xa0Ee7A142d267C1f36714E4a8F75612F20a79720 | intruso (pruebas de rechazo) | 1000008 Hugo Intruso |

Contraseña de todos los usuarios del IdP simulado: `demo123`. Las claves privadas las imprime `npx hardhat node` (son públicas y solo valen en local). La clave #0 va en `backend/.env` como `VERIFIER_PRIVATE_KEY`.

## 6. Contrato `HojasDeVida.sol`: interfaz pública

Fuente de verdad para backend y frontend. La implementación la define T-05+06+07.

```solidity
enum EstadoHojaVida { Registrada, GarantiaDepositada, PendienteAvales, Certificada, Contratada,
  EnEvaluacion, EnControversia, Aprobada, NoApta, Fraudulenta, Liquidada, Cancelada } // 0..11
enum Resultado { Ninguno, Satisfactoria, NoApta, Fraude }                             // 0..3

struct HojaVida { uint256 id; address postulante; bytes32 hashDocumento; uint32 version;
  EstadoHojaVida estado; uint8 avalesValidos; uint8 totalInvitados; uint256 deposito;
  uint64 vencimientoAvales; address contratante; uint64 finEvaluacion; uint64 finImpugnacion;
  Resultado resultado; bool denunciaFalsa; uint256 fianzaDenuncia; uint256 recompensaReservada; }
struct Aval { address garante; bool certificado; bool depositado; uint32 version;
  bytes32 hashCompetencias; uint256 monto; }
struct RegistroHistorial { EstadoHojaVida estado; address actor; uint64 timestamp; }

// Identidad (anti-sybil)
function registrarIdentidad(address wallet, bytes32 identidadHash) external;      // solo VERIFICADOR_ROLE
// Ciclo de la hoja de vida
function registrarHojaVida(bytes32 hashDocumento) external returns (uint256 id);
function depositarGarantia(uint256 id) external payable;                          // msg.value == montoGarantia
function invitarGarante(uint256 id, address garante) external;
function certificarCompetencias(uint256 id, bytes32 hashDocumento, bytes32 hashCompetencias) external;
function depositarAval(uint256 id) external payable;                              // msg.value == montoAval
function validarCertificacion(uint256 id) external view returns (bool);
function actualizarHojaVida(uint256 id, bytes32 nuevoHash) external;
function cancelarHojaVida(uint256 id) external;
// Contratación y evaluación
function financiarPoolRecompensas() external payable;
function contratarProfesional(uint256 id, uint64 periodoEvaluacion) external payable; // msg.value opcional, se suma al pool
function evaluarProfesional(uint256 id, Resultado resultado) external payable;        // Fraude: msg.value == fianzaDenuncia; otros: 0
function impugnarEvaluacion(uint256 id, bytes32 hashEvidencia) external;
function resolverControversia(uint256 id, bool fraudeConfirmado) external;         // solo ARBITRO_ROLE
// Liquidación
function liberarGarantias(uint256 id) external;
function ejecutarPenalizacion(uint256 id) external;
function retirarFondos() external;                                                 // nonReentrant, pull payment
// Lectura
function consultarHistorial(uint256 id) external view returns (RegistroHistorial[] memory);
function obtenerHojaVida(uint256 id) external view returns (HojaVida memory);
function obtenerAvales(uint256 id) external view returns (Aval[] memory);
// Variables públicas: montoGarantia, montoAval, fianzaDenuncia, recompensaPorGarante, plazoAvales,
// ventanaImpugnacion, plazoEvaluacionMin, plazoEvaluacionMax, fondoCompensacion, poolRecompensas,
// poolReservado, totalHojasVida, saldos(address), identidadDe(address), walletDe(bytes32),
// VERIFICADOR_ROLE, ARBITRO_ROLE
```

Eventos (nombres y orden de parámetros fijos; el indexador depende de ellos):

```solidity
event IdentidadRegistrada(address indexed wallet, bytes32 identidadHash);
event HojaVidaRegistrada(uint256 indexed id, address indexed postulante, bytes32 hashDocumento);
event GarantiaDepositada(uint256 indexed id, address indexed postulante, uint256 monto);
event GaranteInvitado(uint256 indexed id, address indexed garante);
event CompetenciasCertificadas(uint256 indexed id, address indexed garante, bytes32 hashDocumento, bytes32 hashCompetencias);
event AvalRegistrado(uint256 indexed id, address indexed garante, uint256 monto, uint8 avalesValidos);
event HojaVidaActualizada(uint256 indexed id, bytes32 hashAnterior, bytes32 hashNuevo, uint32 version);
event EstadoCambiado(uint256 indexed id, EstadoHojaVida anterior, EstadoHojaVida nuevo);
event PoolFinanciado(address indexed aportante, uint256 monto);
event ProfesionalContratado(uint256 indexed id, address indexed contratante, uint64 finEvaluacion);
event EvaluacionRegistrada(uint256 indexed id, address indexed contratante, Resultado resultado, uint64 finImpugnacion);
event EvaluacionImpugnada(uint256 indexed id, address indexed impugnante, bytes32 hashEvidencia);
event ControversiaResuelta(uint256 indexed id, address indexed arbitro, bool fraudeConfirmado);
event GarantiaLiberada(uint256 indexed id, address indexed beneficiario, uint256 monto);
event PenalizacionEjecutada(uint256 indexed id, address indexed penalizado, uint256 monto);
event FondosRetirados(address indexed cuenta, uint256 monto);
```

Errores personalizados (el frontend los decodifica con `contract.interface.parseError` para mostrar el motivo de una tx fallida):
`NoVerificado()`, `NoAutorizado()`, `HojaVidaInexistente()`, `EstadoInvalido(uint8 actual)`, `MontoIncorrecto(uint256 esperado, uint256 recibido)`, `HashInvalido()`, `HashNoCoincide()`, `GaranteInvalido()`, `GaranteNoInvitado()`, `MaxInvitados()`, `AvalDuplicado()`, `SinCertificar()`, `PlazoVencido()`, `PlazoNoVencido()`, `PeriodoInvalido()`, `ParteInvolucrada()`, `RecompensaSinFondos(uint256 requerido, uint256 disponible)`, `SinSaldo()`, `TransferenciaFallida()`, `WalletYaRegistrada()`, `IdentidadYaRegistrada()`, `DireccionInvalida()`.

`identidadHash = HMAC-SHA256(clave = IDENTITY_SALT, mensaje = CI)` en hexadecimal con prefijo `0x` (32 bytes, cabe en `bytes32`); lo calcula el backend y no se puede revertir por fuerza bruta sin conocer la sal (en cadena nunca va el CI). Implementación: `calcularIdentidadHash` en `backend/src/wallet/router.js`.

## 7. API REST del backend (base `http://localhost:4000`)

Autenticación: `Authorization: Bearer <sessionToken>` (JWT HS256 de 8 h emitido por el backend). Errores: `{ "error": "CODIGO", "mensaje": "texto" }`. Direcciones siempre en minúsculas en BD y respuestas.

### IdP simulado (Ciudadanía Digital, OIDC Authorization Code + PKCE)
| Método y ruta | Descripción |
|---|---|
| GET `/idp/.well-known/openid-configuration` | discovery: issuer, authorization_endpoint, token_endpoint, userinfo_endpoint, jwks_uri, scopes_supported, response_types_supported=["code"], code_challenge_methods_supported=["S256"], id_token_signing_alg_values_supported=["RS256"] |
| GET `/idp/jwks` | JWK pública RS256 (clave generada al arrancar) |
| GET `/idp/authorize?response_type=code&client_id&redirect_uri&scope=openid%20profile&state&nonce&code_challenge&code_challenge_method=S256` | página HTML "Ciudadanía Digital (simulado)" con formulario CI + contraseña; valida client_id y redirect_uri registrados |
| POST `/idp/authorize` (form) | si credenciales ok: 302 a `redirect_uri?code=...&state=...` (code de un solo uso, TTL 60 s); si no, re-muestra el formulario con error |
| POST `/idp/token` (x-www-form-urlencoded) | `grant_type=authorization_code, code, redirect_uri, client_id, client_secret, code_verifier` → `{access_token, id_token, token_type:"Bearer", expires_in}`. Errores OAuth: `invalid_grant`, `invalid_client` (400/401) |
| GET `/idp/userinfo` | Bearer access_token → claims |

Claims del id_token / userinfo: `iss, sub, aud, exp, iat, nonce, name, documento_identidad, nombres, primer_apellido, segundo_apellido, fecha_nacimiento, email`. Los usuarios de prueba están en `backend/src/idp/usuarios.json` (tabla de la sección 5).

### Backend
| Método y ruta | Auth | Cuerpo / query | Respuesta |
|---|---|---|---|
| GET `/api/config` | no | — | `{chainId, contractAddress, abi, montoGarantia, montoAval, fianzaDenuncia, idp:{authorizeUrl, clientId, redirectUri, scope}, devWallet:boolean}` (montos en wei como string) |
| GET `/api/salud` | no | — | `{db:"ok", rpc:[{url, ok, blockNumber}], indexer:{ultimoBloque, confirmaciones}}` |
| POST `/api/auth/callback` | no | `{code, code_verifier, nonce}` | `{token, usuario}` ; errores `CODIGO_INVALIDO`, `NONCE_INVALIDO` |
| GET `/api/me` | sí | — | `usuario` |
| PATCH `/api/me` | sí | `{rol: "postulante"\|"garante"\|"contratante"}` | `usuario` (árbitro solo por config `ARBITRO_CIS`) |
| POST `/api/wallet/nonce` | sí | `{address}` | `{nonce, mensaje, expiraEn}` |
| POST `/api/wallet/vincular` | sí | `{address, firma}` | `usuario` ; errores `FIRMA_INVALIDA` 400, `NONCE_INVALIDO` 400, `WALLET_YA_VINCULADA` 409, `USUARIO_YA_TIENE_WALLET` 409, `CHAIN_NO_DISPONIBLE` 503 |
| GET `/api/hv/mias` | sí | — | `[hvResumen]` |
| POST `/api/hv` | sí | `{contenido}` | `hvDetalle` (versión 1, hash) |
| PUT `/api/hv/:id` | sí (dueño) | `{contenido}` | `hvDetalle` (nueva versión, nuevo hash) |
| GET `/api/hv/:id` | sí | — | `hvDetalle` |
| GET `/api/hv/:id/canonico` | sí | `?version=n` | `text/plain` JSON canónico exacto (para recalcular el hash en el navegador) |
| POST `/api/hv/:id/invitaciones` | sí (dueño) | `{ciGarante}` | `{invitacion, garanteWallet}` ; errores `GARANTE_SIN_WALLET`, `GARANTE_INVALIDO` (es el mismo postulante), `MAX_INVITADOS` (5), `YA_INVITADO` |
| GET `/api/invitaciones` | sí | — | invitaciones donde soy garante, con resumen de la HV |
| POST `/api/hv/:id/declaraciones/preparar` | sí (garante invitado) | `{competencias:[string]}` | `{hashDocumento, hashCompetencias, mensaje}` |
| POST `/api/hv/:id/declaraciones` | sí (garante invitado) | `{competencias, firma}` | `declaracion` ; `FIRMA_INVALIDA` si el firmante no es la wallet del garante |
| POST `/api/documentos` | sí | `{nombre, tipo:"pdf"\|"png"\|"jpg", contenidoBase64}` (máx. 2 MB decodificados; la firma binaria debe coincidir con `tipo`) | 201 `{sha256, nombre, tipo}` ; 400 `TIPO_INVALIDO`, `TIPO_NO_COINCIDE`, `NOMBRE_INVALIDO`, `CONTENIDO_INVALIDO`, `ARCHIVO_DEMASIADO_GRANDE`. Se guarda como `backend/data/documentos/<sha256>` (sha256 hex en minúscula, sin `0x`) |
| GET `/api/documentos/:sha256` | sí | — | bytes del archivo (`Content-Type` real, `attachment`). 403 `SIN_ACCESO` salvo: quien lo subió; garante invitado a una HV (cualquier versión) que lo referencia; contratante (o árbitro) con billetera cuando la versión publicada en cadena de una HV lo referencia. 400 `SHA256_INVALIDO`, 404 `DOCUMENTO_NO_ENCONTRADO`. Nunca hay listado |
| GET `/api/buscar` | sí | todos opcionales y combinables: `q, competencia, estado` (default `Certificada`; `Todos` = sin filtro) y, desde T-19: `profesion` (profesión o especialidad), `tecnologia` (en conocimientosTecnicos), `competenciaAvalada`, `experienciaMin` (años), `certificacionesMin`, `contratacionesMin`, `garantiaMinEth` (ETH). Textos sin distinguir mayúsculas ni tildes (subcadena). Numéricos inválidos: 400 `PARAMETRO_INVALIDO` | `[{hvId, onchainId, nombres, profesion, competencias, estado, avalesValidos, postulanteWallet, especialidad, conocimientosTecnicos, aniosExperiencia, numCertificaciones, competenciasAvaladas, numContrataciones, garantiaEth, pretensionSalarial}]` (máx. 200) |
| GET `/api/notificaciones` | sí | — | `[{id, tipo, mensaje, datos, leida, creadoEn}]` |
| POST `/api/notificaciones/:id/leida` | sí | — | `{ok:true}` |
| GET `/api/auditoria/:onchainId` | sí | — | `{eventos:[{bloque, txHash, logIndex, nombre, args, confirmado}], acciones:[{accion, usuario, detalle, creadoEn}]}` |
| GET `/api/controversias` | sí (árbitro) | — | HV en estado EnControversia con evidencias |

Formas:
- `usuario = {id, ci, nombres, apellidos, email, rol, esArbitro, wallet|null, walletVinculadaEn|null}`
- `hvDetalle = {id, onchainId|null, versionActual, hashActual, contenido, versiones:[{version, hash, creadoEn}], onchain:{estado, estadoNombre, hashDocumento, version, avalesValidos, contratante}|null, invitaciones:[...], declaraciones:[{garante, version, hashCompetencias, vigente}]}`
- `contenido = {nombres, profesion, resumen, experiencia:[{cargo, empresa, desde, hasta, descripcion}], educacion:[{titulo, institucion, anio}], competencias:[string], especialidad:string, conocimientosTecnicos:[string], certificaciones:[{nombre, institucion, anio}], pretensionSalarial:{monto:number, moneda:"BOB"|"USD"}, documentos:[{nombre, tipo, sha256}]}`
  - Los cinco últimos campos (T-19) son opcionales al escribir (default vacío / `{monto:0, moneda:"BOB"}`); el backend siempre los guarda, así que entran en el JSON canónico y en el hash. Una HV guardada antes de T-19 se lee con esos campos vacíos (`detalleHv.contenido`, `resumenHv` y buscador), y `/canonico` devuelve su texto original sin alterar (su hash sigue verificable).
  - `experiencia[].desde` / `hasta` son año (`"2020"`) o año-mes (`"2020-06"`); `hasta` vacío = actualidad. De ahí sale `aniosExperiencia` (unión de tramos, sin doble conteo, 1 decimal).
  - `documentos[].sha256`: SHA-256 del archivo (64 hex en minúscula, sin `0x`). El archivo debe haberlo subido el mismo usuario (si no, 400 `DOCUMENTO_INEXISTENTE`). Así la integridad de los respaldos queda anclada en el hash que va a cadena.
- Datos del buscador calculados por el backend: `competenciasAvaladas` = competencias de declaraciones firmadas por un garante sobre el hash publicado en cadena Y certificadas con un evento `CompetenciasCertificadas` indexado (mismo garante, hashDocumento y hashCompetencias); `numContrataciones` = eventos `ProfesionalContratado` indexados sobre todas las HV de la misma billetera del postulante; `garantiaEth` = depósito + avales en custodia leídos del contrato por el indexador (`hv_onchain.garantia_wei`; el contrato los pone en 0 al liberarlos o penalizarlos).

JSON canónico: claves de objetos ordenadas recursivamente (orden por defecto de `Array.prototype.sort` sobre las claves), arrays en su orden, sin espacios, strings normalizadas NFC, se rechazan `undefined`, funciones, `NaN`, `Infinity`. Hash = `"0x" + sha256(utf8(canonico)).hex` (cabe en `bytes32`). `hashCompetencias` = mismo algoritmo sobre el array de competencias ordenado alfabéticamente.

Mensaje de vinculación de wallet (texto exacto que firma `personal_sign`):
```
Vincular billetera a DApp Hojas de Vida
Usuario: {usuarioId}
Billetera: {addressMinusculas}
Nonce: {nonce}
Emitido: {ISO-8601}
```

## 8. Variables de entorno (`.env.example` de cada paquete)

`contracts/.env.example`
```
SEPOLIA_RPC_URL=
DEPLOYER_PRIVATE_KEY=
ARBITRO_ADDRESS=
FONDO_COMPENSACION_ADDRESS=
VERIFICADOR_ADDRESS=
MONTO_GARANTIA_ETH=0.03
PLAZO_AVALES_S=3600
VENTANA_IMPUGNACION_S=600
ETHERSCAN_API_KEY=
```
`backend/.env.example`
```
PORT=4000
DB_PATH=./data/app.db
RPC_URLS=http://127.0.0.1:8545,http://localhost:8545
CHAIN_ID=31337
DEPLOYMENT_FILE=../deployments/localhost.json
VERIFIER_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
CONFIRMATIONS=2
INDEXER_ENABLED=true
INDEXER_POLL_MS=2000
SESSION_SECRET=cambiar-en-local
IDENTITY_SALT=sal-demo
IDP_ISSUER=http://localhost:4000/idp
IDP_CLIENT_ID=dapp-hojas-vida
IDP_CLIENT_SECRET=secreto-demo
IDP_REDIRECT_URI=http://localhost:5173/callback
ARBITRO_CIS=1000006
FRONTEND_ORIGIN=http://localhost:5173
DEV_WALLET=true
```
`frontend/.env.example`
```
VITE_API_URL=
VITE_HARDHAT_RPC=http://127.0.0.1:8545
```
(`VITE_API_URL` vacío = mismo origen vía proxy de Vite.)
