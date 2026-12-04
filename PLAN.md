# Plan de desarrollo — Práctica 6: DApp de Hojas de Vida (Ciudadanía Digital + Ethereum)

> Fuente: "Practica 6 Implementación de DApp en Ethereum - Caso Hojas de vida.pdf" (UNIVALLE).
> Estado: **borrador para aprobar**. El stack definitivo lo confirma el tech-lead con el usuario.

## 1. Qué hay que construir (resumen)

Una DApp híbrida donde:

1. Un **postulante** inicia sesión con Ciudadanía Digital (simulada si no hay credenciales AGETIC), vincula su wallet firmando un desafío, carga su hoja de vida (off-chain), calcula su **SHA-256** y lo registra on-chain junto con un depósito de **X ETH**.
2. Invita a **exactamente 3 garantes**. Cada uno se autentica, vincula su wallet, revisa la HV, elige competencias, **firma** su declaración y deposita **X/3 ETH**. Con 3 avales la HV queda **Certificada** (custodia total T = 2X).
3. Un **contratante** busca profesionales, inicia una contratación on-chain con periodo de evaluación y luego evalúa: satisfactoria / no apto / fraude.
4. Si acusa fraude, los involucrados pueden **impugnar** y un **árbitro** resuelve. Nadie (ni el admin) puede retirar fondos de forma unilateral.
5. El contrato **liquida**: devuelve, penaliza (a un fondo de compensación que no beneficia al evaluador) o aplica vencimiento automático.

### Puntos de diseño que el enunciado exige y no hay que olvidar
| Requisito | Cómo se resuelve |
|---|---|
| Avales ligados a una versión de la HV (escenario 7) | Cada aval guarda el `hashDocumento`; si la HV cambia de hash, los avales anteriores dejan de contar. |
| Sin doble liquidación / reentrancy (escenarios 11, 12) | Patrón *pull payment*: el contrato acredita saldos y cada quien llama `retirarFondos()`; `ReentrancyGuard` + checks-effects-interactions. |
| Contratante no decide solo el fraude | Estado `EnEvaluacion` → ventana de impugnación → `EnControversia` → resuelve el árbitro. |
| Recompensas "al doble" (7.3) solo si están financiadas (escenario 14) | Pool de recompensas financiado por una tarifa del contratante (y opcionalmente parte del fondo de compensación). Si no alcanza, revierte. |
| Anti-sybil (una identidad = una wallet) | El backend asocia CI ↔ wallet 1:1; el contrato solo acepta wallets registradas por el verificador de identidad (firma del backend o rol `VERIFICADOR`). Un garante no puede ser el propio postulante. |
| Vencimiento (RF17, escenario 17) | Plazos (`deadline`) por fase; cualquiera puede llamar la liquidación por vencimiento. |
| Sincronización (Parte 6) | Indexador de eventos en backend con N confirmaciones, manejo de reorgs, idempotencia por `(txHash, logIndex)`. |
| Disponibilidad (escenario 15) | Varios RPC configurados con fallback (p. ej. `FallbackProvider` de ethers o `fallback` transport de viem). |
| Privacidad | On-chain solo hashes, direcciones, estados y montos. Datos personales en la base de datos. |

## 2. Stack propuesto (a confirmar con el tech-lead)

| Capa | Propuesta | Alternativa del enunciado |
|---|---|---|
| Smart contracts | Solidity 0.8.x + Hardhat + OpenZeppelin (AccessControl, ReentrancyGuard) | — |
| Red | Hardhat local → Ethereum Sepolia | — |
| Librería web3 | viem + wagmi (frontend), ethers v6 o viem (backend) | Ethers.js |
| Frontend | React + Vite + TypeScript | Angular, Vue |
| Backend | Node.js + TypeScript (NestJS o Express) | — |
| Base de datos | PostgreSQL (Prisma) | MongoDB |
| Identidad | IdP simulado OIDC (`oidc-provider` de Node) que imita los endpoints y claims de Ciudadanía Digital | Integración real con AGETIC si hay credenciales |
| Vinculación de wallet | Sign-In with Ethereum (EIP-4361) / firma `personal_sign` de un nonce | — |
| Firma de avales | EIP-712 (datos tipados: idHV, hash, competencias, garante) | — |
| Orquestación | Docker Compose (Postgres + IdP + backend + frontend + nodo Hardhat) | — |
| Pruebas | Hardhat tests (Mocha/Chai) + cobertura; Playwright para E2E | — |

## 3. Estructura del repositorio propuesta

```
practica-6/
├── contracts/        # Hardhat: contratos, scripts de deploy, tests
├── backend/          # API, indexador de eventos, auth OIDC, DB
├── idp-mock/         # Proveedor de identidad simulado (Ciudadanía Digital)
├── frontend/         # React DApp
├── docs/             # Investigación, diagramas, modelo económico, informe
├── docker-compose.yml
├── PLAN.md  handoff.md  tasks.md
```

## 4. Fases y entregables

Orden pensado para atacar primero lo de más riesgo y más peso en la nota (contrato 20% + garantías 15% + Ciudadanía Digital 20%).

### Fase 0 — Preparación (0,5 día)
- Inicializar git, estructura de carpetas, `.gitignore`, README.
- Instalar MetaMask, crear cuentas de prueba, conseguir RPC (Alchemy/Infura) y ETH de Sepolia desde un faucet.

### Fase 1 — Investigación y diseño (Partes 1 y 2) (1–2 días)
- `docs/01-ciudadania-digital.md`: OAuth 2.0 / OIDC, flujo Authorization Code + PKCE, tokens, claims, aprobación de documentos, notificaciones; cómo el mock respeta la especificación.
- `docs/02-arquitectura.md` con diagramas (Mermaid/PlantUML): casos de uso, componentes, secuencia (registro, aval, contratación, controversia), despliegue, modelo de datos, **máquina de estados** del contrato.
- `docs/03-modelo-economico.md`: tabla de liquidación por escenario, respuesta a las 4 preguntas de 7.3, vulnerabilidades (colusión, griefing, árbitro corrupto).
- **Decisión de stack** del tech-lead registrada en handoff.md.

### Fase 2 — Smart contract + pruebas (Parte 4) (3–4 días)
- Contrato `HojasDeVida.sol` con las 14 funciones mínimas, el `enum EstadoHojaVida` y los 5 eventos del enunciado (más los que hagan falta).
- Parámetros: X, plazos, árbitro(s), dirección del fondo de compensación, tarifa de recompensa.
- Pruebas automatizadas que cubran los escenarios 3–14 y 17 del enunciado, más transiciones inválidas.
- Script de deploy local y a Sepolia.
- **Criterio de salida:** `npx hardhat test` pasa y la cobertura del contrato ≥ 90%.

### Fase 3 — Identidad (Parte 3) (2–3 días)
- IdP simulado OIDC con usuarios de prueba (CI, nombres, etc.).
- Backend: login OIDC, sesión/JWT, roles (postulante, garante, contratante, árbitro).
- Vinculación de wallet por firma de nonce; rechazar wallet ya vinculada a otra identidad (escenario 2); una identidad = una wallet.
- **Criterio de salida:** escenarios 1 y 2 pasan con prueba automatizada.

### Fase 4 — Backend de negocio + indexador (Parte 6, parte 1) (3 días)
- CRUD de hoja de vida, generación de JSON canónico y SHA-256; versionado.
- Invitaciones a garantes y notificaciones (RF16; en app o correo simulado).
- Buscador con filtros (RF10).
- Indexador de eventos: confirmaciones, reorgs, idempotencia; RPC con fallback.
- Endpoints de auditoría (RF15).

### Fase 5 — Frontend (Parte 5) (3–4 días)
- Login, perfil, editor de HV, publicación con hash + depósito, panel del garante (revisar, firmar EIP-712, depositar), buscador, contratación, evaluación, impugnación, panel del árbitro, historial de transacciones y retiros.
- Estados de transacción: pendiente, confirmada, fallida (escenario 16).

### Fase 6 — Integración y resiliencia (Parte 6, parte 2) (2 días)
- Flujo completo extremo a extremo en Hardhat local con Docker Compose.
- Pruebas de caída de RPC (escenario 15) y de transacciones pendientes/fallidas (escenario 16).

### Fase 7 — Sepolia, pruebas finales y QA (Parte 7) (1–2 días)
- Deploy y verificación en Sepolia (Etherscan), evidencias de transacciones.
- E2E con Playwright de los 17 escenarios donde aplique.
- QA independiente (Codex o agente qa).

### Fase 8 — Entregables (2 días)
- Informe técnico, respuestas a las 5 preguntas teóricas, análisis económico.
- Video demostrativo, presentación para la defensa.
- Opcionales si sobra tiempo: Soulbound Tokens, arbitraje multifirma, IPFS cifrado.

## 5. Matriz de escenarios obligatorios → dónde se prueban
| # | Escenario | Prueba |
|---|---|---|
| 1 | Registro de postulante | Backend (integración OIDC) + E2E |
| 2 | Vinculación de billetera ajena | Backend |
| 3 | Depósito inicial | Hardhat |
| 4 | Tres garantes | Hardhat |
| 5 | Solo dos garantes | Hardhat |
| 6 | Garante avala dos veces | Hardhat |
| 7 | Modificación posterior de la HV | Hardhat + backend |
| 8 | Contratación satisfactoria | Hardhat |
| 9 | Negativa sin fraude | Hardhat |
| 10 | Fraude demostrado | Hardhat |
| 11 | Retiro no autorizado | Hardhat |
| 12 | Doble retiro | Hardhat |
| 13 | Denuncia falsa | Hardhat (impugnación + árbitro) |
| 14 | Recompensa > saldo | Hardhat |
| 15 | Caída de RPC | Backend/frontend (fallback) |
| 16 | Tx pendiente o fallida | Frontend + indexador |
| 17 | Vencimiento | Hardhat (`time.increase`) |

## 6. Rúbrica (para priorizar)
Ciudadanía Digital 20% · Smart Contracts 20% · Arquitectura distribuida 15% · Garantías y transacciones 15% · Seguridad y pruebas 15% · Frontend/UX 10% · Documentación y defensa 5%.

## 7. Decisiones abiertas para el usuario
- Fecha de entrega y si el trabajo es individual o en grupo.
- Preferencia de frontend (React propuesto) y base de datos (PostgreSQL propuesto).
- ¿Hay credenciales de AGETIC? (si no, IdP simulado).
- Valor de X para la demo (sugerido 0,03 ETH en Sepolia para no agotar el faucet).
- Modelo de árbitro: uno solo (simple) o multifirma 2 de 3 (opcional, suma puntos).
