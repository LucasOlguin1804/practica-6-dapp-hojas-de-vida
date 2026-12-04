# Backend (Express + IdP simulado + indexador)

Un solo proceso en el puerto 4000: API `/api/*`, IdP simulado de Ciudadanía Digital `/idp/*` e indexador de eventos.
Almacenamiento: `node:sqlite` (`DB_PATH`, por defecto `./data/app.db`). Contrato de interfaces: `docs/contratos/00-interfaces-compartidas.md`.

## Uso
```
cd backend
npm install
copy .env.example .env     # opcional: los valores por defecto coinciden con .env.example
npm run dev                # o: npm start
npm test                   # sin nodo Hardhat (cadena simulada, BD :memory:)
```
Comprobaciones: `curl http://localhost:4000/api/salud`, `curl http://localhost:4000/idp/.well-known/openid-configuration`.
Si `deployments/localhost.json` no existe, el servidor arranca igual: `/api/config` devuelve `contractAddress: null` y el
indexador espera (aviso en consola) hasta que aparezca el archivo.

## Escenario 15: RPC con fallback
1. Nodo Hardhat en 8545 y contrato desplegado.
2. En `.env`: `RPC_URLS=http://127.0.0.1:1,http://127.0.0.1:8545`.
3. `npm run dev`. `GET /api/salud` marca la primera URL con `ok:false` y la segunda con `ok:true` y `blockNumber`;
   el indexador sigue avanzando (`FallbackProvider`, quorum 1, prioridad por orden de URL).

## Indexador (resumen)
- Cada `INDEXER_POLL_MS`: procesa hasta 500 bloques con al menos `CONFIRMATIONS` confirmaciones.
- Idempotente: `eventos_chain UNIQUE(tx_hash, log_index)` + `INSERT OR IGNORE`; las notificaciones solo se crean la primera vez.
- Reorg: si el hash guardado del bloque cursor difiere del de la cadena, borra eventos con `block_number > cursor - 2*CONFIRMATIONS`, retrocede y reprocesa.
- Si el contrato cambia (redeploy), reinicia la proyección (`eventos_chain`, `hv_onchain`, `hojas_vida.onchain_id`).
- Fallo de RPC: se registra en `indexer_estado.ultimo_error` (visible en `/api/salud`), el cursor no avanza y se reintenta.
