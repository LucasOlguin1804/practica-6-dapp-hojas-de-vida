# Contrato de tarea

**Proyecto:** Práctica 6 — DApp de Hojas de Vida (Sistemas Distribuidos, UNIVALLE)
**Issue de Linear / tasks.md:** T-00 + T-05 + T-06 + T-07 (fusionadas)
**Objetivo (una frase):** Inicializar el repositorio y entregar `HojasDeVida.sol` con su máquina de 12 estados, garantías en ETH, avales ligados al hash, controversia con árbitro y liquidación pull-payment, probado en Hardhat para los escenarios 3–14 y 17, con scripts de deploy local/Sepolia que exportan ABI y dirección.

## Contexto
Smart contracts + garantías = 35% de la nota. Es la pieza de la que dependen backend (indexador, registro de identidad) y frontend (transacciones). La interfaz pública (funciones, eventos, errores) ya está fijada en `docs/contratos/00-interfaces-compartidas.md` §6 y NO se cambia sin el tech-lead, porque backend y frontend se programan en paralelo contra ella. Decisiones: árbitro único, pull payments, ReentrancyGuard, fondo de compensación como dirección fija que no puede ser el contratante, pool de recompensas prefinanciado con reserva al contratar.

## Stack y restricciones
- Lenguaje / framework / librerías permitidas: Solidity 0.8.24; Hardhat 2.30.0 (`npm i -D hardhat@2.30.0 @nomicfoundation/hardhat-toolbox@hh2 dotenv`); `@openzeppelin/contracts@^5.6`; pruebas en JavaScript (CommonJS) con mocha/chai/`hardhat-chai-matchers`/`hardhat-network-helpers` (`loadFixture`, `time`). Ver §1 de interfaces.
- Tecnologías prohibidas o fuera de alcance: Hardhat 3, Foundry, TypeScript, Ignition (usar script `deploy.js` simple), upgradeable proxies, EIP-712 en cadena, tokens ERC-20/SBT, multifirma.

## Archivos
- A crear:
  - Raíz (T-00): `git init` (rama `main`, sin commit salvo que el chairman lo pida), `.gitignore` (contenido en interfaces §2), `README.md` (qué es y cómo correr las 4 terminales de interfaces §3), `package.json` raíz con scripts `nodo`, `deploy:local`, `test:contracts`, `test:backend`, `backend`, `frontend` (todos `npm --prefix <pkg> run ...`), carpetas `contracts/`, `backend/`, `frontend/`, `deployments/` (con `.gitkeep`), `docs/`.
  - `contracts/package.json` con scripts: `test` = `hardhat test`, `coverage` = `hardhat coverage`, `compile`, `nodo` = `node scripts/nodo.js`, `deploy:local` = `hardhat run scripts/deploy.js --network localhost`, `deploy:sepolia` = `hardhat run scripts/deploy.js --network sepolia`.
  - `contracts/hardhat.config.js`: solidity 0.8.24 optimizer runs 200; red `hardhat` con `mining` = `{auto:true, interval:Number(process.env.HARDHAT_MINING_INTERVAL)}` solo si esa variable existe (si no, por defecto); red `localhost` (`http://127.0.0.1:8545`); red `sepolia` solo si existen `SEPOLIA_RPC_URL` y `DEPLOYER_PRIVATE_KEY`; `etherscan.apiKey` desde env.
  - `contracts/scripts/nodo.js`: fija `process.env.HARDHAT_MINING_INTERVAL ??= "2000"`, luego `require("hardhat")` y `hre.run("node")` (bloques cada 2 s para que las confirmaciones del indexador avancen; las pruebas no usan intervalo).
  - `contracts/contracts/HojasDeVida.sol`.
  - `contracts/contracts/test/AtacanteReentrancy.sol` (deseable, ver criterios).
  - `contracts/test/HojasDeVida.test.js` (o varios archivos `test/*.test.js` por bloque de escenarios).
  - `contracts/scripts/deploy.js`.
  - `contracts/.env.example` (interfaces §8).
- A modificar: ninguno existente salvo los listados.
- No tocar: `backend/`, `frontend/` (otras tareas), `PLAN.md`, `handoff.md`, `tasks.md`, `docs/` (salvo leer).

## Interfaces y contratos

### Firmas, eventos y errores
Exactamente los de `docs/contratos/00-interfaces-compartidas.md` §6. Se permiten funciones `internal`/`private` adicionales; no se permiten funciones públicas adicionales que muevan fondos.

### Herencia y roles
`contract HojasDeVida is AccessControl, ReentrancyGuard`. Roles: `DEFAULT_ADMIN_ROLE` (deployer), `VERIFICADOR_ROLE = keccak256("VERIFICADOR_ROLE")`, `ARBITRO_ROLE = keccak256("ARBITRO_ROLE")`. Ningún rol (ni admin) tiene una función para retirar fondos ajenos o cambiar saldos.

### Constructor
```solidity
constructor(address arbitro_, address fondoCompensacion_, address verificador_, uint256 montoGarantia_,
            uint64 plazoAvales_, uint64 ventanaImpugnacion_, uint64 plazoEvaluacionMin_, uint64 plazoEvaluacionMax_)
```
- Revierte `DireccionInvalida()` si alguna dirección es cero o si `arbitro_ == fondoCompensacion_`. Revierte `MontoIncorrecto` si `montoGarantia_ == 0` o `montoGarantia_ % 3 != 0`.
- `montoAval = fianzaDenuncia = recompensaPorGarante = montoGarantia_ / 3` (inmutables).
- Concede `DEFAULT_ADMIN_ROLE` a `msg.sender`, `VERIFICADOR_ROLE` a `verificador_`, `ARBITRO_ROLE` a `arbitro_`.

### Almacenamiento sugerido
`mapping(uint256 => HojaVida) hojas` (ids desde 1; id 0 = inexistente), `mapping(uint256 => address[]) garantes` (invitados, máx. 5), `mapping(uint256 => mapping(address => Aval)) avales`, `mapping(uint256 => RegistroHistorial[]) historial`, `mapping(address => uint256) public saldos`, `mapping(address => bytes32) public identidadDe`, `mapping(bytes32 => address) public walletDe`, `uint256 public poolRecompensas, poolReservado, totalHojasVida`.

Un aval es **válido** si `depositado && version == hoja.version`. `avalesValidos` cuenta solo válidos.

Todo cambio de estado pasa por un `_cambiarEstado(id, nuevo)` interno que emite `EstadoCambiado` y agrega `RegistroHistorial{estado, msg.sender, block.timestamp}`. `registrarHojaVida` agrega la entrada inicial `Registrada`.

### Reglas por función (pre → post)
Modificador `soloVerificado`: `identidadDe[msg.sender] != 0` o `NoVerificado()`. Aplica a todas las funciones de participantes (registrar, depositar, invitar, certificar, aval, actualizar, contratar, evaluar, impugnar). `financiarPoolRecompensas`, `liberarGarantias`, `ejecutarPenalizacion`, `retirarFondos` y las `view` no lo exigen.

| Función | Quién | Estado requerido | Efecto |
|---|---|---|---|
| `registrarIdentidad(w, h)` | VERIFICADOR | — | `w != 0`, `h != 0`; `identidadDe[w]==0` o `WalletYaRegistrada`; `walletDe[h]==0` o `IdentidadYaRegistrada`. Guarda ambos mapas. Evento `IdentidadRegistrada`. |
| `registrarHojaVida(hash)` | verificado | — | `hash != 0` o `HashInvalido`. Crea id, versión 1, estado `Registrada`. `HojaVidaRegistrada`. |
| `depositarGarantia(id)` | postulante | `Registrada` | `msg.value == montoGarantia` o `MontoIncorrecto`. `deposito = X`, `vencimientoAvales = now + plazoAvales`. → `GarantiaDepositada`. Evento `GarantiaDepositada`. |
| `invitarGarante(id, g)` | postulante | `GarantiaDepositada` o `PendienteAvales` | `g` verificado (`NoVerificado`), `g != postulante` y `g != fondoCompensacion` (`GaranteInvalido`), no invitado antes (`AvalDuplicado`), `totalInvitados < 5` (`MaxInvitados`). → `PendienteAvales` (si no lo estaba). `GaranteInvitado`. |
| `certificarCompetencias(id, hashDoc, hashComp)` | garante invitado | `PendienteAvales` | invitado (`GaranteNoInvitado`), `hashDoc == hoja.hashDocumento` (`HashNoCoincide`), `hashComp != 0`, no certificado ya en la versión actual (`AvalDuplicado`), `now <= vencimientoAvales` (`PlazoVencido`). Marca `certificado=true, version=hoja.version, hashCompetencias`. `CompetenciasCertificadas`. |
| `depositarAval(id)` | garante invitado | `PendienteAvales` | certificado en versión actual (`SinCertificar`), no depositado en versión actual (`AvalDuplicado`), `msg.value == montoAval` (`MontoIncorrecto`), `now <= vencimientoAvales` (`PlazoVencido`). `avalesValidos++`. `AvalRegistrado`. Si `avalesValidos == 3` → `Certificada` (automático). Un 4.º aval revierte `EstadoInvalido` porque ya está Certificada. |
| `validarCertificacion(id)` | cualquiera (view) | — | `true` si hay 3 avales válidos para el hash actual. |
| `actualizarHojaVida(id, nuevo)` | postulante | `Registrada`, `GarantiaDepositada`, `PendienteAvales` o `Certificada` | `nuevo != 0` y distinto del actual (`HashInvalido`). `version++`, `hashDocumento = nuevo`. Para cada garante con aval depositado de la versión anterior: acredita `monto` en `saldos[garante]` (evento `GarantiaLiberada`) y resetea su aval (`certificado=false, depositado=false, monto=0`). `avalesValidos = 0`. Si estaba `Certificada` → `PendienteAvales` y `vencimientoAvales = now + plazoAvales`. `HojaVidaActualizada`. |
| `cancelarHojaVida(id)` | postulante | `Registrada`, `GarantiaDepositada`, `PendienteAvales` | Acredita depósito al postulante y avales depositados a sus garantes (`GarantiaLiberada`). → `Cancelada`. |
| `financiarPoolRecompensas()` | cualquiera | — | `msg.value > 0`; `poolRecompensas += msg.value`. `PoolFinanciado`. |
| `contratarProfesional(id, periodo)` | verificado | `Certificada` | caller no es postulante, ni garante de la HV, ni `fondoCompensacion` (`ParteInvolucrada`). `plazoEvaluacionMin <= periodo <= plazoEvaluacionMax` (`PeriodoInvalido`). Si `msg.value > 0` se suma a `poolRecompensas` (`PoolFinanciado`). Requiere `poolRecompensas >= 3 * recompensaPorGarante` o `RecompensaSinFondos(requerido, disponible)`. Mueve esa cantidad de `poolRecompensas` a `poolReservado` y a `hoja.recompensaReservada`. `contratante = msg.sender`, `finEvaluacion = now + periodo`. → `Contratada`. `ProfesionalContratado`. |
| `evaluarProfesional(id, r)` | contratante de esa HV (`NoAutorizado`) | `Contratada` | `now <= finEvaluacion` (`PlazoVencido`). `r != Ninguno`. `Satisfactoria` → `Aprobada`. `NoApta` → `NoApta`. `Fraude`: exige `msg.value == fianzaDenuncia`, guarda `fianzaDenuncia`, `finImpugnacion = now + ventanaImpugnacion` → `EnEvaluacion` (= acusación de fraude en ventana de impugnación). Para Satisfactoria/NoApta `msg.value == 0`. `EvaluacionRegistrada`. |
| `impugnarEvaluacion(id, hashEv)` | postulante o garante con aval válido (`NoAutorizado`) | `EnEvaluacion` | `now <= finImpugnacion` (`PlazoVencido`), `hashEv != 0`. → `EnControversia`. `EvaluacionImpugnada`. |
| `resolverControversia(id, fraude)` | ARBITRO | `EnControversia` | árbitro no es postulante, garante ni contratante de la HV (`ParteInvolucrada`). `fraude=true` → `Fraudulenta`. `fraude=false` → `denunciaFalsa = true` → `Aprobada`. `ControversiaResuelta`. |
| `ejecutarPenalizacion(id)` | cualquiera | `Fraudulenta`, o `EnEvaluacion` con `now > finImpugnacion` (si no, `PlazoNoVencido`; otro estado `EstadoInvalido`) | Si venía de `EnEvaluacion` pasa primero a `Fraudulenta`. Acredita depósito del postulante y avales válidos a `saldos[fondoCompensacion]` (un `PenalizacionEjecutada(id, penalizado, monto)` por cada penalizado). Devuelve la fianza al contratante (`GarantiaLiberada`). Libera la reserva de recompensa al pool. → `Liquidada`. |
| `liberarGarantias(id)` | cualquiera | ver casos | **Aprobada**: devuelve X al postulante y `montoAval + recompensaPorGarante` a cada garante válido (sale de `poolReservado`); si `denunciaFalsa`, además la fianza va al postulante. → `Liquidada`. **NoApta**: devuelve X y avales; reserva vuelve al pool. → `Liquidada`. **GarantiaDepositada / PendienteAvales con `now > vencimientoAvales`**: devuelve depósito y avales depositados → `Cancelada` (escenario 5/17a). **Contratada con `now > finEvaluacion`**: vencimiento sin evaluación, devuelve depósito y avales sin recompensa, reserva vuelve al pool → `Liquidada` (17b). Mismos estados antes de plazo: `PlazoNoVencido`. Cualquier otro: `EstadoInvalido`. Cada crédito emite `GarantiaLiberada`. |
| `retirarFondos()` | cualquiera con saldo | — | `nonReentrant`. `saldos[msg.sender] > 0` o `SinSaldo`. Pone saldo en 0 antes de `call{value}` (checks-effects-interactions); si `call` falla, `TransferenciaFallida`. `FondosRetirados`. |

Invariante (verificable en pruebas): `address(this).balance == Σ saldos + Σ depósitos/avales en custodia + Σ fianzas en custodia + poolRecompensas + poolReservado`.

### Tabla de liquidación (X = 0,3 ETH; aval = fianza = recompensa por garante = 0,1 ETH; custodia T = 0,6 ETH)

Montos que cada parte puede retirar con `retirarFondos()` al final (no incluye lo que puso; ver columna "aportó").

| Escenario | Postulante (aportó 0,3) | Cada garante (aportó 0,1) | Contratante | Fondo compensación | Pool recompensas |
|---|---|---|---|---|---|
| 8 Satisfactoria | 0,3 | 0,2 (0,1 + 0,1 recompensa, "al doble") | 0 | 0 | −0,3 |
| 9 No apta sin fraude | 0,3 | 0,1 | 0 | 0 | 0 (reserva liberada) |
| 10 Fraude (sin impugnación o árbitro confirma) | 0 | 0 | 0,1 (recupera fianza) | 0,6 | 0 (reserva liberada) |
| 13 Denuncia falsa (árbitro rechaza) | 0,4 (0,3 + fianza 0,1) | 0,2 | 0 (pierde fianza 0,1) | 0 | −0,3 |
| 5 / 17a Avales incompletos al vencer | 0,3 | 0,1 (solo quienes depositaron) | — | 0 | — |
| 17b Contratada sin evaluar al vencer | 0,3 | 0,1 | 0 | 0 | 0 (reserva liberada) |
| 7 Cambio de hash | (sigue en custodia) | 0,1 devuelto de inmediato a cada garante de la versión anterior | — | — | — |
| Cancelación por el postulante | 0,3 | 0,1 (quienes depositaron) | — | — | — |

El fondo de compensación nunca acredita al contratante (no puede ser `fondoCompensacion` ni participar como parte), por eso acusar fraude no le da ganancia; además arriesga la fianza.

### `scripts/deploy.js`
- Local (`localhost`/`hardhat`): signers #0 deployer/verificador, #1 árbitro, #2 fondo. Parámetros: X = 0,3 ETH, `plazoAvales` 600 s, `ventanaImpugnacion` 120 s, `plazoEvaluacionMin` 60 s, `plazoEvaluacionMax` 30 días. Tras desplegar, financia el pool con 3 ETH desde #0.
- Sepolia: parámetros desde `.env` (`ARBITRO_ADDRESS`, `FONDO_COMPENSACION_ADDRESS`, `VERIFICADOR_ADDRESS`, `MONTO_GARANTIA_ETH` default 0.03, `PLAZO_AVALES_S`, `VENTANA_IMPUGNACION_S`; min evaluación 60 s, max 30 días). No financia pool automáticamente. Imprime el comando `npx hardhat verify --network sepolia <address> <args...>`.
- Escribe `../deployments/<network>.json` con el formato de interfaces §4 (ABI tomada de `artifacts`, `deployBlock` del receipt). Crea la carpeta si no existe.

## Criterios de aceptación
- [ ] T-00: `git init` hecho, `.gitignore` incluye `.playwright-mcp/`, `node_modules/`, `.env`, `artifacts`, `cache`, `deployments/localhost.json`, `backend/data/`; estructura de carpetas y README raíz presentes.
- [ ] `HojasDeVida.sol` compila con 0.8.24 y expone exactamente la interfaz de §6 (los 12 estados en ese orden, las 14 funciones mínimas, los eventos y errores listados).
- [ ] Escenario 3 (depósito inicial): registrar + depositar X → `GarantiaDepositada`, balance del contrato +X; monto distinto revierte `MontoIncorrecto`; wallet no verificada revierte `NoVerificado`; depositar dos veces revierte `EstadoInvalido`.
- [ ] Escenario 4 (tres garantes): 3 invitaciones + certificar + aval → `Certificada`, 3 eventos `AvalRegistrado`, contrato custodia 2X, `validarCertificacion` = true.
- [ ] Escenario 5 (solo dos): queda `PendienteAvales`, `validarCertificacion` = false, `contratarProfesional` revierte `EstadoInvalido`.
- [ ] Escenario 6 (doble aval): segundo `depositarAval` y segundo `certificarCompetencias` del mismo garante revierten `AvalDuplicado`; postulante como garante revierte `GaranteInvalido`; no invitado revierte `GaranteNoInvitado`; aval sin certificar revierte `SinCertificar`.
- [ ] Escenario 7 (modificación): `actualizarHojaVida` sobre una HV `Certificada` → `PendienteAvales`, versión 2, `validarCertificacion` false, `saldos` de cada garante anterior = 0,1 ETH; certificar con el hash viejo revierte `HashNoCoincide`; con el hash nuevo y 3 avales vuelve a `Certificada`.
- [ ] Escenario 8 (satisfactoria): saldos finales según tabla; `retirarFondos` cambia balances (`changeEtherBalances`); estado final `Liquidada`.
- [ ] Escenario 9 (no apta): saldos según tabla; `poolReservado` vuelve a 0 y `poolRecompensas` recupera la reserva.
- [ ] Escenario 10 (fraude): (a) sin impugnación, `ejecutarPenalizacion` antes de `finImpugnacion` revierte `PlazoNoVencido`, después liquida con fondo = 0,6 y contratante = 0,1; (b) con impugnación y árbitro confirmando, mismo resultado; eventos `PenalizacionEjecutada` emitidos.
- [ ] Escenario 11 (retiro no autorizado): cuenta sin saldo revierte `SinSaldo`; no-árbitro en `resolverControversia` revierte (`AccessControlUnauthorizedAccount`); otro contratante en `evaluarProfesional` revierte `NoAutorizado`; el admin no tiene vía para mover fondos (el balance del contrato no cambia tras sus intentos).
- [ ] Escenario 12 (doble retiro): segundo `retirarFondos` revierte `SinSaldo`; segundo `liberarGarantias` / `ejecutarPenalizacion` revierten `EstadoInvalido`.
- [ ] Escenario 13 (denuncia falsa): impugnación + árbitro `false` → `Aprobada` con `denunciaFalsa`; saldos según tabla (postulante 0,4; garantes 0,2; contratante 0); árbitro que es parte revierte `ParteInvolucrada` (probar dando ARBITRO_ROLE a una parte).
- [ ] Escenario 14 (recompensa > saldo): con pool vacío `contratarProfesional` revierte `RecompensaSinFondos`; tras `financiarPoolRecompensas` (o enviando `msg.value` suficiente) funciona.
- [ ] Escenario 17 (vencimiento): (a) avales incompletos: `liberarGarantias` antes del plazo revierte `PlazoNoVencido`; después (`time.increase`) → `Cancelada` con reembolsos; (b) contratada sin evaluar: `evaluarProfesional` tras `finEvaluacion` revierte `PlazoVencido`; `liberarGarantias` → `Liquidada` con reembolsos sin recompensa.
- [ ] Anti-sybil: `registrarIdentidad` de una wallet ya registrada revierte `WalletYaRegistrada`; de una identidad ya usada revierte `IdentidadYaRegistrada`; solo VERIFICADOR puede llamarla.
- [ ] `consultarHistorial` devuelve la secuencia de estados en orden en al menos un escenario completo (8).
- [ ] Invariante de balance comprobada al final de los escenarios 8, 10 y 13.
- [ ] Deseable: `AtacanteReentrancy.sol` (contrato registrado como identidad que, siendo postulante, cancela su HV y en `receive()` reintenta `retirarFondos`) → el retiro revierte y el saldo no se duplica.
- [ ] Deseable: `npm run coverage` con ≥ 90% de líneas en `HojasDeVida.sol` (reportar el número aunque no llegue).
- [ ] `npm run nodo` levanta el nodo en 8545 con bloques cada 2 s; en otra terminal `npm run deploy:local` escribe `deployments/localhost.json` con `chainId 31337`, `address`, `deployBlock`, `params` y `abi`, y el pool queda con 3 ETH.
- [ ] `deploy:sepolia` sin variables de entorno falla con un mensaje claro (no con un stack trace críptico); no se exige ejecutarlo.

## Cómo probar
```
cd "D:\Universidad\2-2026\Distribuidos\practica 6\contracts"
npm install
npx hardhat test
npx hardhat coverage        # deseable, reportar % de líneas
```
Comando de aceptación: `npx hardhat test` termina con 0 fallos y un `describe` por escenario nombrado "Escenario N - ..." (3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17, más "Anti-sybil"). Prueba de humo del deploy: `npm run nodo` (terminal 1) + `npm run deploy:local` (terminal 2) y mostrar el JSON generado (sin la ABI completa).

Usar `loadFixture` con una fixture base que despliega y registra identidades de las cuentas #1..#9 (con `identidadHash = keccak256("sal-test:" + CI)`), y fixtures derivadas: `hvCertificada` (postulante #3, garantes #4 #5 #6) y `hvContratada` (pool financiado, contratante #7, periodo 1 día).

## Fuera de alcance
- Multifirma de árbitros, SBT, IPFS, EIP-712 en cadena, upgradeability, Ignition, gas reporter.
- Cualquier código en `backend/` o `frontend/`.
- Ejecutar el deploy real en Sepolia (solo dejar el script listo).
- Cambiar nombres o firmas de la interfaz §6. Si algo no es implementable, devolver al tech-lead.

---

## Entrega del coder (la llena el coder al terminar)
- Archivos cambiados: raiz (.gitignore, package.json, README.md, deployments/.gitkeep, git init main); contracts/ (package.json, hardhat.config.js, .env.example, contracts/HojasDeVida.sol, contracts/test/AtacanteReentrancy.sol, test/helpers.js, test/HojasDeVida.test.js, scripts/deploy.js, scripts/nodo.js).
- Comando de prueba ejecutado y salida (resumen): `npx hardhat test` -> 39 passing, 0 failing. `npx hardhat coverage` -> HojasDeVida.sol 99.51% lineas/sentencias, 85.29% ramas. Deploy local con `npm run nodo` + `npm run deploy:local` genero deployments/localhost.json (chainId 31337, deployBlock, params, abi de 92 entradas) y financio el pool con 3 ETH.
- Criterios cumplidos / pendientes: todos cumplidos. `deploy:sepolia` sin variables falla con HH100 "Network sepolia doesn't exist" (la red solo se define si existen las variables, segun contrato); con variables, deploy.js valida las demas y da mensaje claro.
- Dudas para el tech-lead: ver desviaciones (EnControversia con plazo; Resultado.Ninguno).
