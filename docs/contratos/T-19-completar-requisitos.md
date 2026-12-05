# Contrato de tarea

**Proyecto:** Práctica 6 — DApp de Hojas de Vida
**Issue de Linear / tasks.md:** T-19
**Objetivo (una frase):** Completar los requisitos del enunciado que faltan: campos de la hoja de vida (6.2), documentos de respaldo, filtros del buscador (6.5 / RF10) y prueba automatizada del escenario 15.

## Contexto
Auditoría contra el enunciado (sección 6.2: "Información personal, formación académica, experiencia laboral, conocimientos técnicos, habilidades y competencias, certificaciones, documentación de respaldo, pretensión salarial"; sección 6.5: buscar por "profesión y especialidad, experiencia laboral, lenguajes de programación, tecnologías y conocimientos técnicos, competencias avaladas, cantidad de certificaciones, historial de contrataciones, garantías económicas constituidas"). Hoy el editor solo tiene nombres, profesión, resumen, experiencia, educación y competencias; el buscador solo texto, competencia y estado. El resto del sistema está aprobado por QA y debe seguir funcionando.

## Stack y restricciones
- Mismo stack: backend Express ESM + node:sqlite; frontend React + Vite + ethers v6. Sin dependencias nuevas salvo que sean imprescindibles (no multer: subir archivos como JSON base64).
- No se cambia el smart contract (ni firmas ni ABI).
- Datos personales y archivos SOLO off-chain. En cadena sigue yendo solo el hash de la HV.

## Archivos
- A modificar: `backend/src/hv/*`, `backend/src/buscar/router.js`, `backend/src/db.js` (migración idempotente si hace falta), `backend/src/app.js`, `backend/test/*`, `frontend/src/views/Postulante.jsx`, `frontend/src/views/Contratante.jsx`, `frontend/src/views/Garante.jsx` (mostrar los campos nuevos), `frontend/src/api.js`, `scripts/e2e-humo.mjs` (incluir campos nuevos), `docs/contratos/00-interfaces-compartidas.md` (documentar campos/endpoints nuevos y que identidadHash es HMAC-SHA256), `README.md` si cambia el uso.
- A crear: endpoint y almacenamiento de documentos en `backend/data/documentos/` (gitignored por estar en backend/data); prueba del escenario 15.
- No tocar: `contracts/` (salvo nada), `.gitignore` salvo necesidad.

## Interfaces y contratos
Contenido de la HV (entra en el JSON canónico y por tanto en el hash):
- Existentes: `nombres, profesion, resumen, experiencia[], educacion[], competencias[]`.
- Nuevos:
  - `especialidad: string`
  - `conocimientosTecnicos: string[]` (lenguajes y tecnologías, p. ej. "Solidity", "React")
  - `certificaciones: [{nombre, institucion, anio}]`
  - `pretensionSalarial: {monto: number, moneda: "BOB"|"USD"}`
  - `documentos: [{nombre, tipo, sha256}]` — referencia a archivos subidos; el sha256 del archivo queda dentro del hash de la HV, así la integridad de los respaldos queda anclada en cadena.
- Si `experiencia[]` no tiene años calculables, agregar `desde`/`hasta` (año) a cada entrada para poder filtrar por años de experiencia.
- Compatibilidad: HV antiguas sin los campos nuevos deben seguir leyéndose (tratar como vacíos).

Documentos:
- `POST /api/documentos` (sesión, dueño) body `{nombre, tipo, contenidoBase64}`; tipos permitidos pdf/png/jpg; máx 2 MB; responde `{sha256, nombre, tipo}`. Guardar como `backend/data/documentos/<sha256>`.
- `GET /api/documentos/:sha256` (sesión; dueño, garante invitado a una HV que lo referencia, o contratante cuando la HV está publicada). Nunca listado público.
- Frontend: en el editor, subir archivo → se agrega a `documentos[]`; mostrar "verificado" recalculando el SHA-256 en el navegador al descargarlo.

Buscador `GET /api/buscar` — nuevos parámetros (todos opcionales, combinables con los existentes):
- `profesion` (coincide con profesion o especialidad), `tecnologia` (en conocimientosTecnicos), `competenciaAvalada` (competencia presente en declaraciones vigentes de garantes de la versión publicada), `experienciaMin` (años totales), `certificacionesMin` (número), `contratacionesMin` (número de veces que el postulante fue contratado, desde eventos ProfesionalContratado indexados, en todas sus HV), `garantiaMinEth` (depósito + avales en custodia según estado en cadena).
- Cada resultado agrega: `especialidad, conocimientosTecnicos, aniosExperiencia, numCertificaciones, competenciasAvaladas, numContrataciones, garantiaEth, pretensionSalarial`.
- Frontend Contratante: controles para estos filtros y columnas/ficha con esos datos.

Escenario 15:
- Prueba automatizada en backend (`node --test`) que demuestre el fallback de RPC: primera URL caída (p. ej. `http://127.0.0.1:1`) y la segunda funcional (servidor JSON-RPC mínimo levantado en la propia prueba o el stub existente), verificando que lecturas siguen funcionando y que `estadoRpc` marca la caída. No requiere nodo Hardhat real.

## Criterios de aceptación
- [ ] El editor permite cargar todos los campos de 6.2, incluida la subida de documentos; el hash de la HV cambia si cambia cualquier campo o documento.
- [ ] El garante y el contratante ven los campos nuevos y pueden abrir los documentos; la integridad del documento se verifica en el navegador.
- [ ] Un usuario sin permiso recibe 403 al pedir un documento; tipos o tamaños inválidos dan 400.
- [ ] El buscador filtra por los 8 criterios de 6.5 y muestra los datos en los resultados.
- [ ] HV previas sin campos nuevos no rompen nada.
- [ ] Prueba del escenario 15 automatizada y pasando.
- [ ] Siguen pasando: `npx hardhat test` (contracts), `npm test` (backend, con pruebas nuevas de documentos, filtros y escenario 15), `npm run build` (frontend) y `node scripts/e2e-humo.mjs` contra una demo reiniciada.
- [ ] Al terminar, la demo queda corriendo en estado limpio (nodo nuevo + deploy + backend/data vacío + backend y frontend arrancados).

## Cómo probar
`cd backend && npm test` · `cd frontend && npm run build` · `cd contracts && npx hardhat test` · reiniciar demo y `node scripts/e2e-humo.mjs`.

## Fuera de alcance
Cambios al smart contract, IPFS, Sepolia, nuevas vistas no pedidas, rediseño visual.

---

## Entrega del coder (la llena el coder al terminar)
- Archivos cambiados:
  - Backend: `src/hv/servicio.js` (validación de campos nuevos, lectura tolerante de HV antiguas, `aniosExperiencia`, `exigirDocumentosSubidos`), `src/hv/router.js`, `src/documentos/router.js` (nuevo), `src/buscar/router.js`, `src/chain/indexador.js` (garantía en custodia), `src/db.js` (tabla `documentos` y migración idempotente `hv_onchain.garantia_wei`), `src/config.js` (`documentosDir`, env `DOCUMENTOS_DIR`), `src/app.js` (monta documentos; parser JSON propio de 4 MB solo en `/documentos`).
  - Pruebas: `test/t19-documentos.test.js`, `test/t19-buscador.test.js`, `test/escenario15-fallback-rpc.test.js` (nuevos); `test/indexador.test.js` (garantía y migración), `test/helpers.js` (`contenidoCompleto`, archivos de ejemplo), `test/escenario7-hv.test.js` (un INSERT posicional pasó a lista de columnas por la columna nueva).
  - Frontend: `src/api.js`, `src/util.js`, `src/views/Postulante.jsx` (editor completo + subida), `src/views/Contratante.jsx` (7 filtros, columnas y ficha), `src/views/Garante.jsx` (ficha), `src/components/HvFicha.jsx` (nuevo: documentos con verificación SHA-256 y campos de solo lectura), `src/estilos.css`.
  - Otros: `scripts/e2e-humo.mjs`, `docs/contratos/00-interfaces-compartidas.md`, `README.md`.
- Comando de prueba ejecutado y salida (resumen):
  - `cd contracts && npx hardhat test`: 41 passing.
  - `cd backend && npm test`: 65 tests, 65 pass, 0 fail (44 previos + 21 nuevos).
  - `cd frontend && npm run build`: built OK.
  - `node scripts/e2e-humo.mjs` contra demo reiniciada: "E2E HUMO: TODO OK (68 pasos)".
  - Demo reiniciada limpia al final (nodo nuevo + deploy + `backend/data` vacío + backend y frontend arriba).
- Criterios cumplidos / pendientes: todos cumplidos a nivel de API, pruebas y build. Pendiente para el chairman: verificación visual en navegador (editor, subida, "verificado", filtros del contratante), no ejecutada por el coder.
- Dudas para el tech-lead: (1) el árbitro con billetera también puede leer documentos de HV publicadas (igual que `puedeVer`); (2) `competenciasAvaladas` exige declaración firmada + evento `CompetenciasCertificadas` indexado sobre el hash publicado; (3) un documento solo puede referenciarlo quien lo subió.
