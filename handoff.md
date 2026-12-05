# handoff.md — Estado del proyecto

> Documento vivo. Se actualiza después de cada implementación, cada decisión y cada sesión de trabajo. Léelo completo antes de empezar cualquier tarea.

**Proyecto:** Práctica 6 — DApp de Hojas de Vida con Ciudadanía Digital, Ethereum y Smart Contracts
**Repositorio:** https://github.com/LucasOlguin1804/practica-6-dapp-hojas-de-vida (público, rama main, commit inicial 4180674)
**Última actualización:** 2026-12-04 · sin commits · sesión 1
**Estado general:** en pruebas — MVP funcional y con QA aprobado para la defensa del 2026-12-05

## 1. Resumen
DApp híbrida: identidad (Ciudadanía Digital, simulada) y documentos off-chain; hash de la HV, avales firmados de 3 garantes, garantías en ETH (T = 2X), contratación, evaluación, controversias con árbitro y liquidación on-chain.
Fase actual: MVP implementado e integrado (contrato, backend + IdP simulado, frontend, docs). QA aprobado en contrato y en backend/frontend.
Siguiente hito: defensa 2026-12-05 — commit, video y presentación.

## 2. Stack y arquitectura vigente
Decidido por el tech-lead el 2026-12-04 (detalle e interfaces en `docs/contratos/00-interfaces-compartidas.md`).
- **Contratos:** Solidity 0.8.24 + Hardhat 2.30.0 + `@nomicfoundation/hardhat-toolbox@hh2` (ethers v6, mocha/chai, network-helpers, coverage, verify) + OpenZeppelin ^5.6 (AccessControl, ReentrancyGuard). JavaScript CommonJS. HH3 descartado (ESM-only, otro runner, más fricción).
- **Red:** nodo Hardhat local (8545, chainId 31337, bloques cada 2 s vía `scripts/nodo.js`); script de deploy a Sepolia listo, no exigido.
- **Backend:** un solo proceso Node 24 + Express 4 (ESM, JS) en :4000 que sirve la API (`/api/*`), el IdP simulado de Ciudadanía Digital (`/idp/*`, OIDC Authorization Code + PKCE, id_token RS256 con `jose`, router aislado sin acceso a la BD) y el indexador de eventos (confirmaciones, idempotencia `(txHash, logIndex)`, detección de reorg, `FallbackProvider` con varias RPC).
- **Almacenamiento off-chain:** `node:sqlite` incorporado (sin instalación ni compilación). PostgreSQL descartado (no disponible), JSON descartado (sin UNIQUE ni transacciones para anti-sybil).
- **Frontend:** React + Vite (template oficial, JS) + react-router-dom 7 + ethers v6 directo (sin wagmi/viem). MetaMask + modo "cuenta Hardhat de desarrollo" para pruebas con Playwright sin extensión. ABI/dirección vía `GET /api/config`.
- **Pruebas:** `npx hardhat test` (escenarios 3–14, 17), `node --test` + supertest en backend (escenarios 1, 2, 7), `npm run build` + Playwright MCP en frontend.
- **Contrato:** `HojasDeVida.sol`, 12 estados, árbitro único, pull payments + ReentrancyGuard, avales ligados a versión/hash, ventana de impugnación con fianza del contratante (X/3), vencimientos, fondo de compensación (dirección fija que no puede ser el contratante), pool de recompensas prefinanciado reservado al contratar (insuficiente → revert). X = 0,3 ETH local / 0,03 ETH Sepolia. Tabla de liquidación en `docs/contratos/T-05-06-07-contrato-solidity.md`.
- **Descartado para el MVP:** Docker, PostgreSQL, TypeScript, NestJS, `oidc-provider`, wagmi/viem, EIP-712 en cadena, multifirma, SBT, IPFS.

## 3. Cómo correr y probar
- Instalar: `npm install` en contracts/, backend/ y frontend/.
- Demo (4 terminales, ver README "Como correr la demo"): `npm run nodo` · `npm run deploy:local` · `npm run dev` en backend · `npm run dev` en frontend → http://localhost:5173. IdP: CI 1000001..1000008, contraseña demo123.
- Reinicio limpio: detener los procesos, reiniciar el nodo, `npm run deploy:local`, `npm run demo:reset` (con backend detenido), arrancar backend y frontend.
- Pruebas (2026-12-04, todas pasan, verificadas por QA): `cd contracts && npx hardhat test` → 41 passing · `cd backend && npm test` → 67/67 · `cd frontend && npm run build` → OK · `node scripts/e2e-humo.mjs` → TODO OK (68 pasos).

## 4. Estado de tareas
Ver tasks.md.

## 5. Bitácora
### 2026-12-04 · sesión 1
- **Qué pasó:** lectura del enunciado (PDF, 22 páginas). Redacción de PLAN.md, handoff.md y tasks.md.
- **Decisiones:** ninguna confirmada todavía.
- **Archivos cambiados:** PLAN.md, handoff.md, tasks.md (nuevos).
- **Pruebas:** N/A.
- **QA:** N/A.
- **Pendiente:** respuestas del usuario a las decisiones abiertas.

### 2026-12-04 · sesión 1 (tech-lead)
- **Qué pasó:** el tech-lead fijó stack, arquitectura y diseño del contrato; redactó los contratos de tarea.
- **Decisiones:** ver sección 2 (Hardhat 2 + node:sqlite + Express único con IdP en /idp + React/Vite + ethers v6; árbitro único; X = 0,3 ETH local). T-00 se fusiona en T-05+06+07; T-08..12 y T-13..15 fusionadas.
- **Archivos cambiados:** docs/contratos/00-interfaces-compartidas.md, docs/contratos/T-05-06-07-contrato-solidity.md, docs/contratos/T-08-12-backend.md, docs/contratos/T-13-15-frontend.md (nuevos); handoff.md (sección 2 y bitácora).
- **Pruebas:** N/A (sin código aún).
- **QA:** N/A.
- **Pendiente:** el chairman asigna T-05+06+07 al coder (primero T-00), luego backend en paralelo y frontend al final; actualizar tasks.md (T-01 hecha).

### 2026-12-04 · sesión 1 (implementación, integración y QA)
- **Qué pasó:** tres coders en paralelo (contracts/, backend/, frontend/) + agente de docs (docs/01–04). Coder de integración creó scripts/e2e-humo.mjs y corrigió desajustes (nonce duplicado por FallbackProvider, montos en deployment, campos de invitaciones).
- **Decisiones:** plazo de 7 días en EnControversia (si el árbitro no actúa se devuelve todo); identidadHash = HMAC-SHA256(sal secreta, CI) en vez de keccak256(sal:CI).
- **Pruebas:** contracts 41 passing; backend 44/44; frontend build OK; e2e 64 pasos OK.
- **Navegador (chairman):** login OIDC OK; vinculación de wallet OK; escenario 2 (wallet ajena) rechazado OK; publicar HV + depósito 0,3 ETH confirmado y verificación SHA-256 OK; sin errores de consola/red. Bug: filtro "Todos" del buscador → corregido y verificado. Publicar con localStorage de demo previa → OK. No se recorrió a mano avales/contratación/arbitraje (cubiertos por el e2e).
- **QA:** contrato APROBADO (2 correcciones aplicadas). Backend/frontend RECHAZADO vuelta 1 (sal pública reversible; oid en localStorage tras reset; 6 medias) → corregido → APROBADO vuelta 2.
- **Pendiente:** commit, Sepolia opcional, video y presentación.

### 2026-12-04 · sesión 1 (T-19: completar requisitos del enunciado)
- **Qué pasó:** auditoría contra el enunciado encontró huecos (campos 6.2, filtros 6.5, escenario 15 sin prueba automática). Coder implementó: especialidad, conocimientos técnicos, certificaciones, pretensión salarial, documentos de respaldo (subida base64, SHA-256 dentro del hash de la HV, acceso solo dueño/garante invitado/contratante con versión publicada, cuota 20 archivos/20 MB); 8 filtros del buscador sobre la versión publicada; ficha del contratante con la versión publicada; prueba automática del escenario 15.
- **Pruebas:** backend 67/67; contracts 41 passing; frontend build OK; e2e 68 pasos OK (reportado por coder). Verificado por el chairman: backend y contracts.
- **Navegador (chairman):** editor muestra todos los campos nuevos y la subida de documentos; buscador muestra los 7 filtros nuevos; sin errores de consola. No se subió un archivo ni se usaron los filtros con datos en pantalla (cubierto por pruebas y e2e).
- **QA:** APROBADO; 2 medias (buscador y ficha usaban la versión actual en vez de la publicada) corregidas.
- **Pendiente:** commit y push; Sepolia (requiere RPC y ETH de prueba del usuario).

### 2026-12-04 · sesión 1 (T-20: rediseño visual)
- **Qué pasó:** coder rediseñó el frontend (sistema visual con variables CSS, fuente Inter, header sticky con menú móvil, portada con "Cómo funciona", componente LineaTiempo de estados, Copiable para hashes, TxEstado con íconos, badges por estado). Dependencia nueva: lucide-react.
- **Pruebas:** frontend build OK.
- **Navegador (chairman):** portada, perfil y postulante revisados; línea de tiempo correcta con HV publicada (GarantiaDepositada); móvil 375 px sin desborde horizontal; sin errores de consola propios. Detalle: a ~800 px el último paso de la línea de tiempo requiere scroll horizontal.
- **QA:** APROBADO (7 hallazgos bajos: contraste del anillo de foco, aria del menú, estado desconocido en timeline, timer de Copiable, reduced-motion, fuente externa, textos de estados vacíos).
- **Pendiente:** Sepolia (el usuario debe completar SEPOLIA_RPC_URL y DEPLOYER_PRIVATE_KEY en contracts/.env); reiniciar demo en limpio antes de grabar.

### 2026-12-04 · sesión 1 (despliegue en Sepolia)
- **Contrato:** `0x8F208cc410564Fe0b19D4A913cd7894Ec3c08F20` (Sepolia, bloque 12273530). Artefacto en `deployments/sepolia.json`.
- **Parámetros:** árbitro y verificador = cuenta de prueba del usuario `0x92DBe310DF613544bD6005f5F8d5c2537B8Be589`; fondo de compensación = `0xd80073c6a1f05fDfd3E5389ac6C2962A48cE4Fd3` (clave generada y guardada en contracts/.env); X = 0,003 ETH; plazo avales 3600 s; ventana impugnación 600 s.
- **Evidencias (tx):** deploy 0x9a3ed4c2…e6a9; registrarIdentidad 0x932d522a…4ff9; registrarHojaVida 0x6dccecac…8b04; depositarGarantia 0x7ac47fc6…007a; cancelarHojaVida 0xf9ab2936…6a1c; retirarFondos 0xb3b7570b…a7d (garantía devuelta).
- **Costo:** deploy 0,0231 ETH de prueba (Hardhat usó ~1 gwei aunque la red estaba en ~0,001 gwei; la estimación previa del chairman subestimó); transacciones de evidencia 0,0000009 ETH. Saldo restante 0,0269 ETH. Si se redespliega: fijar gasPrice/maxPriorityFeePerGas bajo en hardhat.config.js.

## 6. Pendientes y preguntas abiertas
- Resuelto: entrega 2026-12-05; React + node:sqlite; IdP simulado; árbitro único; X = 0,3 ETH local.
- [ ] Commit inicial (lo decide el usuario).
- [ ] Sepolia (opcional): requiere RPC y clave de una cuenta de prueba del usuario.
- [ ] Video demostrativo y presentación.
- Mejoras bajas pendientes (QA vuelta 2): `demo:reset` falla si no existe backend/data o si el backend corre; el aviso de /api/salud no se limpia; redeploy en misma dirección puede no detectarse si la cadena alcanza el cursor.

## 7. Riesgos conocidos
- Ciudadanía Digital vale 20% y la integración real requiere habilitación de AGETIC: el mock debe estar bien documentado y fiel a la especificación OIDC.
- Faucets de Sepolia con poco ETH: usar montos pequeños.
- El enunciado tiene secciones con numeración rara (7.x después de 6.6) y el "simulador" del PDF es estático: interpretar el modelo económico y dejarlo documentado.

- Supuestos de confianza a defender: el admin puede otorgar ARBITRO/VERIFICADOR; los garantes no tienen salida propia si una HV Certificada nunca se contrata; el pool de recompensas es drenable por colusión sin tarifa del contratante (docs/03-modelo-economico.md).
- UI del garante sin mensaje específico para 409 HV_NO_PUBLICADA durante ~5 s tras publicar.

## 8. Próximo paso exacto
Hacer el commit inicial y grabar el video recorriendo el flujo completo (postulante → 3 garantes → contratante → árbitro) desde un reinicio limpio.
