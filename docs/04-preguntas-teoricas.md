# 04 · Preguntas teóricas

> Respuestas basadas en el diseño concreto del proyecto (`HojasDeVida.sol`, backend Express + IdP simulado, SQLite, indexador). X = 0,3 ETH en la demo local.

## 1. Autenticar con Ciudadanía Digital vs. con una wallet. ¿Cómo vincularlas de forma segura?

| | Ciudadanía Digital (OIDC) | Wallet (Ethereum) |
|---|---|---|
| Qué prueba | **Quién es** la persona (identidad legal: CI, nombres). | **Quién controla** una clave privada (una dirección). |
| Quién responde | Un tercero de confianza (IdP de AGETIC) firma un `id_token`. | Nadie: la firma se verifica con matemática (ECDSA secp256k1). |
| Identidades por persona | Una (atada al CI). | Ilimitadas: cualquiera crea wallets gratis (riesgo sybil). |
| Recuperación | Por el Estado (trámite). | Si se pierde la clave, se pierde la cuenta. |
| Dónde sirve | Sistemas web (sesión). | Contratos inteligentes (`msg.sender`). |
| Privacidad | Datos personales en el IdP. | Seudónima pero pública. |

Ninguna basta sola: el contrato no entiende un `id_token`, y una wallet no dice quién es la persona.

**Vinculación segura en el proyecto:**
1. El usuario se autentica con OIDC Authorization Code + PKCE (state, nonce, `id_token` RS256 verificado con el `jwks`).
2. Con esa sesión pide un **nonce** (aleatorio, 5 minutos, un solo uso).
3. Firma con la wallet un mensaje que incluye su id de usuario, la dirección, el nonce y la fecha. El backend recupera el firmante (`verifyMessage`) y exige que sea esa dirección: prueba de control de la clave, sin replay.
4. Reglas 1:1: `ci UNIQUE` y `wallet UNIQUE` en BD; en cadena, `identidadDe[wallet]` y `walletDe[identidadHash]` revierten si se repiten.
5. El backend (rol `VERIFICADOR`) registra `registrarIdentidad(wallet, keccak256(sal:CI))` y solo hace `COMMIT` si la tx se confirma.
6. El contrato exige `soloVerificado` en toda acción de participante y prohíbe auto-avales (`GaranteInvalido`) y partes como contratante o árbitro (`ParteInvolucrada`).

Resultado: una persona = una wallet habilitada, sin publicar el CI.

## 2. ¿Por qué un smart contract puede administrar garantías sin intermediario? ¿Cuáles son sus límites?

**Por qué puede:**
- **El código es la custodia.** El ETH depositado queda en la dirección del contrato; solo sale por sus funciones. En `HojasDeVida.sol` ningún rol (ni el admin) tiene una función para retirar fondos ajenos.
- **Ejecución determinista y replicada.** Todos los nodos ejecutan las mismas reglas; el consenso PoS impide que uno solo cambie el resultado.
- **Reglas públicas y verificables.** La tabla de liquidación está en el código: cualquiera puede comprobar cuánto recibirá cada parte en cada escenario.
- **Atomicidad.** Cada función es todo o nada; si falla una validación (monto, estado, plazo), revierte sin efectos.
- **Sin depender de que alguien "pague".** Las liquidaciones las puede disparar cualquiera (`liberarGarantias`, `ejecutarPenalizacion`), los vencimientos evitan bloqueos y el pull payment (`retirarFondos`) evita que un receptor bloquee a otro.

**Limitaciones:**
- **No conoce el mundo real** (pregunta 4): necesita que el contratante informe la evaluación y un árbitro decida el fraude.
- **Sigue habiendo confianza:** en el árbitro (punto único; además `EnControversia` no tiene plazo), en el admin que asigna roles y en el verificador que registra identidades.
- **Inmutabilidad de doble filo:** un bug no se corrige sin desplegar otro contrato y migrar.
- **Costo y latencia:** cada acción cuesta gas y espera confirmaciones.
- **Transparencia:** montos y direcciones son públicos.
- **Solo garantiza lo que custodia:** puede penalizar hasta X + 3 · X/3. Si el daño real es mayor, el contrato no puede cobrar más.
- **Valor del ETH volátil:** la garantía cambia de valor en moneda local.

## 3. Problemas de consistencia, sincronización y tolerancia a fallos entre una BD tradicional y Ethereum

Son dos sistemas con modelos distintos: SQLite es local, con transacciones ACID e inmediatas; Ethereum es replicado, con finalidad probabilística a corto plazo y latencia de bloques. No hay transacción distribuida entre ambos.

| Problema | Ejemplo en el proyecto | Solución aplicada |
|---|---|---|
| **Escritura doble no atómica** | Vincular wallet: se guarda en BD y se registra en cadena. Si uno falla, quedan distintos. | Orden fijo: validar, enviar `registrarIdentidad`, esperar 1 confirmación y recién `COMMIT`; si falla, `ROLLBACK` y 503 `CHAIN_NO_DISPONIBLE`. |
| **Consistencia eventual** | La HV pasa a `Certificada` en cadena, pero el buscador aún no la muestra. | Indexador con sondeo cada 2 s; la UI muestra pendiente/confirmada; la cadena es la fuente de verdad. |
| **Reorgs** | Un bloque reciente se reemplaza y un evento desaparece. | Procesar solo hasta `head - CONFIRMATIONS`; guardar el hash del bloque cursor; si cambia, borrar y reprocesar los últimos `2·CONFIRMATIONS` bloques. |
| **Duplicados** | Reiniciar el backend o reprocesar un rango. | `UNIQUE(tx_hash, log_index)` + `INSERT OR IGNORE`, evento y cursor en la misma transacción de BD. |
| **Divergencia de datos** | La proyección acumula un error. | No se calcula el estado sumando eventos: se relee `obtenerHojaVida(id)` en el bloque procesado. La proyección se puede reconstruir desde cero. |
| **Documento vs hash** | La HV cambia en BD pero el hash on-chain es el viejo. | Versionado (nunca se sobrescribe), JSON canónico guardado byte a byte, `GET /canonico` para recalcular; los avales valen solo para la versión con ese hash. |
| **Caída del RPC** | Escenario 15. | `FallbackProvider` con varias URL; si todas caen, el indexador no avanza y reintenta; el servidor sigue en pie; `/api/salud` informa cada RPC. |
| **Tx pendientes o fallidas** | Escenario 16: gas insuficiente, revert, tx atascada. | El frontend no da nada por hecho hasta el recibo; decodifica errores personalizados (`parseError`) y muestra el motivo. |
| **Relojes distintos** | Plazos en BD vs `block.timestamp`. | Todos los plazos que mueven dinero los evalúa el contrato con `block.timestamp`. |

En términos de CAP: ante una partición con la cadena, el backend elige **disponibilidad** para lecturas (sirve la última proyección) y **consistencia** para escrituras críticas (rechaza la vinculación si no puede confirmar en cadena).

## 4. ¿Por qué el contrato no puede determinar si el profesional tiene las competencias? El problema de los oráculos

Un contrato solo puede leer **datos que ya están en la cadena** y ejecutar cálculos deterministas sobre ellos. No puede abrir una URL, leer un título, observar a una persona trabajando ni juzgar la calidad de un trabajo: si cada nodo consultara una fuente externa, podría obtener respuestas distintas y se rompería el consenso.

Además, "tener competencias" es un **juicio subjetivo** del mundo físico, no un hecho verificable criptográficamente. El hash SHA-256 prueba que la HV **no cambió**, no que sea **verdadera**.

El **problema de los oráculos**: para que el contrato actúe sobre el mundo real, alguien debe introducir esa información en la cadena, y el contrato no puede comprobar si ese alguien dice la verdad. La seguridad del sistema queda limitada por la del oráculo.

En el proyecto los oráculos son **humanos**, y el diseño los vuelve costosos de corromper:

| Oráculo | Qué informa | Incentivo para ser honesto |
|---|---|---|
| Garantes | "Avalo estas competencias" (firma + `hashCompetencias`) | Arriesgan X/3 cada uno; ganan X/3 si la contratación sale bien. |
| Contratante | Satisfactoria / no apta / fraude | No gana nada con el fraude (va al fondo); arriesga una fianza X/3; no puede ser parte. |
| Postulante y garantes | Impugnación con `hashEvidencia` | Evitan perder X y X/3. |
| Árbitro | Fraude sí/no | No puede ser parte. Es el punto más débil (único, sin plazo). |

Mejoras: varios árbitros (multifirma), arbitraje descentralizado con jurados que apuestan (estilo Kleros), oráculos institucionales para hechos verificables (p. ej. que una universidad firme digitalmente el título) y reputación acumulada.

## 5. Mecanismo sostenible de recompensas, devoluciones y penalizaciones con X y X/3

**Objetivos:** (a) solvencia: nunca prometer más de lo que hay; (b) mentir debe costar más de lo que rinde; (c) nadie debe ganar acusando; (d) los fondos no deben quedar bloqueados.

**Diseño (el implementado, más una mejora):**

| Elemento | Monto | Regla |
|---|---|---|
| Depósito del postulante | X | Se devuelve si no hay fraude; se pierde (al fondo) si hay fraude. |
| Aval de cada garante | X/3 | Se devuelve si no hay fraude; se pierde si hay fraude; se devuelve de inmediato si la HV cambia de hash. |
| Recompensa por garante | X/3 | Solo si la evaluación es satisfactoria (o la denuncia resultó falsa). Sale del pool, **reservada al contratar**. |
| Fianza del contratante | X/3 | Solo al acusar fraude. Se devuelve si el fraude se confirma; pasa al postulante si es denuncia falsa. |
| Tarifa del contratante (mejora recomendada) | ≥ X (= 3 · X/3) | Alimenta el pool; hace el sistema autofinanciado y anula la colusión para vaciarlo. |
| Penalizaciones | 2X | Van al fondo de compensación, que no puede ser el contratante ni el árbitro. |

**Por qué es solvente:**
- Cada pago sale de una bolsa ya depositada: custodia (2X + fianza) o reserva del pool (X). Si el pool no alcanza, `contratarProfesional` revierte (`RecompensaSinFondos`).
- Pull payments: el contrato solo acredita saldos; cada retiro pone el saldo en 0 antes de transferir (`nonReentrant`).
- Estados terminales (`Liquidada`, `Cancelada`) impiden liquidar dos veces.
- Invariante probado: balance = saldos + custodias + fianzas + pool + reserva.

**Por qué desalienta el fraude (balance de cada actor, X = 0,3):**

| Actor | Si es honesto | Si hace trampa y lo descubren |
|---|---|---|
| Postulante | Recupera 0,3 (+0,1 si lo acusaron en falso) | Pierde 0,3 |
| Garante | Recupera 0,1 + 0,1 de recompensa | Pierde 0,1 |
| Contratante | Recupera la fianza si el fraude es real | Pierde 0,1 si acusa en falso; nunca cobra las penalizaciones |
| Colusión para vaciar el pool | — | Con tarifa obligatoria ≥ X, el contratante paga 0,3 para que los garantes cobren 0,3: ganancia neta 0 menos gas |

**Por qué no bloquea fondos:** vencimiento de avales (cancelación con reembolso), vencimiento de evaluación (liquidación sin recompensa), ventana de impugnación (si nadie impugna, se ejecuta) y liquidación invocable por cualquiera. Pendiente para producción: plazo de arbitraje con resultado por defecto y vigencia máxima de la certificación.

**Condición de sostenibilidad del pool:** entradas ≥ salidas, es decir, `tarifas + patrocinios + reciclaje del fondo ≥ (contrataciones satisfactorias + denuncias falsas) · X`. Con tarifa = X por contratación, el pool nunca decrece en promedio; lo que sobra (contrataciones no aptas o con fraude liberan su reserva) crece como colchón.
