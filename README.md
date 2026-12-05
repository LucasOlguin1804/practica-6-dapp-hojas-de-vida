# Practica 6 - DApp de Hojas de Vida

DApp (Sistemas Distribuidos, UNIVALLE) para registrar hojas de vida con garantias en ETH,
avales de garantes, contratacion, evaluacion, controversia con arbitro y liquidacion por
pull payments.

Piezas: `contracts/` (Hardhat 2 + Solidity 0.8.24), `backend/` (Express, IdP simulado e
indexador), `frontend/` (React + Vite), `deployments/` (ABI y direccion), `docs/` (contratos
de tarea e interfaces compartidas).

## Requisitos
Node.js 24, npm. Instalar dependencias en cada paquete (`npm --prefix contracts install`,
`npm --prefix backend install`, `npm --prefix frontend install`).

## Ejecucion (4 terminales, desde la raiz)

| Terminal | Comando | Puerto |
|---|---|---|
| 1. Nodo Hardhat (bloques cada 2 s) | `npm run nodo` | 8545 |
| 2. Deploy local (escribe `deployments/localhost.json`, financia el pool con 3 ETH) | `npm run deploy:local` | - |
| 3. Backend (API, IdP simulado, indexador) | `npm run backend` | 4000 |
| 4. Frontend | `npm run frontend` | 5173 |

El deploy debe correrse cada vez que se reinicia el nodo.

## Pruebas
- Contratos: `npm run test:contracts` (cobertura: `npm --prefix contracts run coverage`)
- Backend: `npm run test:backend` (incluye documentos, filtros del buscador y la prueba del escenario 15: fallback de RPC con la primera URL caida)

## Sepolia
Copiar `contracts/.env.example` a `contracts/.env`, completar variables y ejecutar
`npm --prefix contracts run deploy:sepolia`.

## Como correr la demo

Requisitos: Node.js 24 y dependencias instaladas (`npm --prefix contracts install`, `npm --prefix backend install`, `npm --prefix frontend install`). Todos los comandos se ejecutan desde la raiz del repositorio.

| Terminal | Comando | Notas |
|---|---|---|
| 1 | `npm run nodo` | Nodo Hardhat en http://127.0.0.1:8545 (chainId 31337, bloques cada 2 s). Dejarlo abierto. |
| 2 | `npm run deploy:local` | Despliega el contrato, financia el pool con 3 ETH y escribe `deployments/localhost.json`. Terminar y cerrar; repetir cada vez que se reinicia el nodo (y borrar `backend/data/` si el backend ya tenia datos de un deploy anterior). |
| 3 | `npm run backend` | API en http://localhost:4000/api, IdP simulado en http://localhost:4000/idp, indexador. |
| 4 | `npm run frontend` | App en http://localhost:5173 (proxy `/api` hacia el puerto 4000). |

Reinicio limpio de la demo: detener backend, `npm run demo:reset` (vacia `backend/data/`: BD, indexador y sal de identidad local), reiniciar el nodo y repetir `npm run deploy:local`, luego arrancar el backend. Si se reinicia el nodo sin limpiar, el indexador detecta que la cadena es mas corta y reinicia su proyeccion (aviso en `/api/salud`), pero las billeteras ya vinculadas en la BD no existirian en la cadena nueva; por eso conviene limpiar siempre.

Prueba de humo del flujo completo (HTTP + ethers contra el nodo; requiere 1 a 3 en marcha): `node scripts/e2e-humo.mjs` (termina con exit 0 e imprime cada paso).

### Hoja de vida completa, documentos y buscador
- El editor del postulante cubre toda la seccion 6.2: datos personales, especialidad, formacion, experiencia, conocimientos tecnicos (lenguajes y tecnologias), competencias, certificaciones, pretension salarial (BOB o USD) y documentacion de respaldo. Todo entra en el JSON canonico, asi que cualquier cambio (incluido un documento) cambia el hash que se publica en cadena.
- Documentos de respaldo (PDF, PNG o JPG, maximo 2 MB): se suben desde el editor y se guardan fuera de la cadena en `backend/data/documentos/<sha256>` (se vacian con `npm run demo:reset`). Solo se ve el archivo quien lo subio, un garante invitado a esa hoja de vida o el contratante cuando la hoja de vida esta publicada. Al descargarlo, el navegador recalcula el SHA-256 y muestra "verificado" si coincide.
- Buscador del contratante: ademas de texto, competencia y estado, filtra por profesion o especialidad, tecnologia, competencia avalada por garantes, experiencia minima (anios), certificaciones minimas, contrataciones minimas y garantia minima en ETH (deposito + avales en custodia). Los resultados muestran esos datos.

### Credenciales del IdP simulado (Ciudadania Digital)
Contrasena de todos: `demo123`. El usuario es la CI. En el navegador, usar el modo "cuenta de desarrollo" y elegir la cuenta Hardhat indicada (el frontend la lista).

| Rol | CI | Nombre | Cuenta Hardhat |
|---|---|---|---|
| Postulante | 1000001 | Ana Postulante | #3 `0x90F79bf6EB2c4f870365E785982E1f101E93b906` |
| Garante 1 | 1000002 | Bruno Garante | #4 `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` |
| Garante 2 | 1000003 | Carla Garante | #5 `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` |
| Garante 3 | 1000004 | Diego Garante | #6 `0x976EA74026E726554dB657fA54763abd0C3a0aa9` |
| Contratante | 1000005 | Elena Contratante | #7 `0x14dC79964da2C08b23698B3D3cc7Ca32193d9955` |
| Arbitro | 1000006 | Fernando Arbitro | #1 `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` |
| Garante extra | 1000007 | Gabriela Garante | #8 `0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f` |
| Intruso (pruebas de rechazo) | 1000008 | Hugo Intruso | #9 `0xa0Ee7A142d267C1f36714E4a8F75612F20a79720` |

Cada CI debe vincularse a su cuenta (firma de un mensaje); la vinculacion es unica y no puede cambiarse. Si ya corrio `scripts/e2e-humo.mjs`, las CI 1000001 a 1000006 quedan vinculadas, por lo que para una demo limpia conviene reiniciar nodo, repetir el deploy y borrar `backend/data/`.
