# tasks.md — Fuente de verdad de tareas (sin Linear)

Formato por tarea: plantilla issue-linear. Estados: Pendiente · En curso · En QA · Hecha.

| ID | Título | Fase | Estado |
|---|---|---|---|
| T-00 | Inicializar repositorio y estructura de carpetas (fusionada en T-05) | 0 | Hecha |
| T-01 | Fijar stack y arquitectura (tech-lead) | 1 | Hecha |
| T-02 | Documentar investigación de Ciudadanía Digital (OIDC) | 1 | Hecha |
| T-03 | Diagramas: casos de uso, componentes, secuencia, despliegue, datos, estados | 1 | Hecha |
| T-04 | Documento del modelo económico (liquidación + 7.3) | 1 | Hecha |
| T-05 | Implementar contrato HojasDeVida.sol (máquina de estados, depósitos, avales) | 2 | Hecha |
| T-06 | Implementar contratación, evaluación, controversia, liquidación, retiros | 2 | Hecha |
| T-07 | Pruebas Hardhat de escenarios 3–14 y 17 | 2 | Hecha |
| T-08 | IdP simulado OIDC + login en backend + roles | 3 | Hecha |
| T-09 | Vinculación de wallet por firma de nonce (escenarios 1–2) | 3 | Hecha |
| T-10 | Backend: hoja de vida, JSON canónico, SHA-256, versionado | 4 | Hecha |
| T-11 | Backend: invitaciones, notificaciones, buscador, auditoría | 4 | Hecha |
| T-12 | Indexador de eventos (confirmaciones, reorgs, idempotencia) + RPC fallback | 4 | Hecha |
| T-13 | Frontend: login, perfil, HV, publicación y depósito | 5 | Hecha |
| T-14 | Frontend: garantes (EIP-712 + depósito), buscador, contratación | 5 | Hecha |
| T-15 | Frontend: evaluación, impugnación, árbitro, historial y retiros | 5 | Hecha |
| T-16 | Integración (sin Docker) + e2e + escenario 15 | 6 | Hecha |
| T-17 | Deploy en Sepolia + evidencias | 7 | Pendiente (opcional, requiere RPC y ETH de prueba) |
| T-18 | Informe, preguntas teóricas, análisis económico, video, presentación | 8 | Docs hechas; falta video y presentación |
| T-19 | Completar requisitos: campos 6.2, documentos, filtros 6.5, escenario 15 | 6 | Hecha (QA aprobado) |

## Detalle

### T-00 · Inicializar repositorio y estructura de carpetas
**Qué y por qué:** base del monorepo para que todos los roles trabajen sobre la misma estructura.
**Criterios de aceptación:**
- [ ] `git init`, `.gitignore` (node_modules, .env, artifacts, cache, .playwright-mcp/).
- [ ] Carpetas contracts/, backend/, idp-mock/, frontend/, docs/.
- [ ] README con descripción y cómo correr.

(El resto de tareas se detallará con su contrato cuando el tech-lead fije el stack.)
