# 02 · Arquitectura de la DApp

> Diseño fuente: `docs/contratos/00-interfaces-compartidas.md` (interfaces) y `docs/contratos/T-05-06-07-contrato-solidity.md` (contrato y liquidación). Diagramas en Mermaid.

## 1. Visión general

DApp **híbrida**: la identidad y los documentos viven off-chain (Ciudadanía Digital + backend con SQLite); las garantías, los avales, los estados y la liquidación viven on-chain (contrato `HojasDeVida.sol`). El hash SHA-256 del JSON canónico de la hoja de vida (HV) une ambos mundos.

Parámetros de la demo local: **X = 0,3 ETH** (depósito del postulante), aval = fianza de denuncia = recompensa por garante = **X/3 = 0,1 ETH**, custodia de una HV certificada **T = 2X = 0,6 ETH**.

## 2. Casos de uso

```mermaid
flowchart LR
    P(["Postulante"])
    G(["Garante (x3)"])
    C(["Contratante"])
    A(["Árbitro"])
    Q(["Cualquiera"])
    IDP[["Ciudadanía Digital (IdP)"]]

    subgraph DApp["DApp Hojas de Vida"]
        UC1["Iniciar sesión (OIDC + PKCE)"]
        UC2["Vincular wallet (firma de desafío)"]
        UC3["Crear / versionar HV y calcular SHA-256"]
        UC4["Registrar HV on-chain y depositar X"]
        UC5["Invitar garantes"]
        UC6["Revisar HV, firmar declaración de competencias"]
        UC7["Depositar aval X/3"]
        UC8["Buscar profesionales certificados"]
        UC9["Contratar con periodo de evaluación"]
        UC10["Evaluar: satisfactoria / no apta / fraude"]
        UC11["Impugnar acusación de fraude"]
        UC12["Resolver controversia"]
        UC13["Liquidar: liberar garantías / ejecutar penalización / vencimiento"]
        UC14["Retirar fondos (pull payment)"]
        UC15["Consultar historial y auditoría"]
        UC16["Recibir notificaciones"]
        UC17["Financiar pool de recompensas"]
    end

    P --- UC1 & UC2 & UC3 & UC4 & UC5 & UC11 & UC14 & UC16
    G --- UC1 & UC2 & UC6 & UC7 & UC11 & UC14 & UC16
    C --- UC1 & UC2 & UC8 & UC9 & UC10 & UC14 & UC17
    A --- UC1 & UC12
    Q --- UC13 & UC15 & UC17
    UC1 -.-> IDP
```

## 3. Componentes

```mermaid
flowchart TB
    subgraph Navegador
        FE["Frontend React + Vite<br/>vistas por rol, PKCE, useTx()"]
        MM["MetaMask o cuenta Hardhat de desarrollo"]
    end

    subgraph Backend["Proceso Node/Express :4000"]
        IDP["IdP simulado /idp<br/>claves RS256 y usuarios propios<br/>sin acceso a la BD"]
        API["API REST /api<br/>auth, wallet, hv, invitaciones,<br/>buscar, notificaciones, auditoría"]
        IDX["Indexador de eventos<br/>confirmaciones, reorgs, idempotencia"]
        CH["Servicio de cadena<br/>FallbackProvider + firmante VERIFICADOR"]
    end

    DB[("SQLite node:sqlite<br/>usuarios, HV, versiones,<br/>eventos_chain, hv_onchain")]
    RPC1["RPC 1"]
    RPC2["RPC 2"]
    SC["Contrato HojasDeVida.sol<br/>AccessControl + ReentrancyGuard"]
    DEP["deployments/network.json<br/>ABI + dirección"]

    FE -- "login (redirección)" --> IDP
    FE -- "REST + JWT de sesión" --> API
    FE --> MM
    MM -- "tx firmadas por el usuario" --> SC
    API -- "token, jwks (HTTP)" --> IDP
    API --> DB
    IDX --> DB
    API --> CH
    IDX --> CH
    CH --> RPC1 & RPC2
    RPC1 & RPC2 --> SC
    API -. "GET /api/config" .-> DEP
```

Principio: **el backend solo escribe en cadena `registrarIdentidad`**. Todas las demás transacciones las firma el usuario con su wallet; el backend no custodia fondos ni claves de usuarios.

## 4. Secuencias

### 4.1 Registro y vinculación de wallet (escenarios 1 y 2)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant F as Frontend
    participant I as IdP
    participant B as Backend
    participant D as SQLite
    participant S as Contrato

    U->>F: Ingresar con Ciudadanía Digital
    F->>I: /authorize (PKCE S256, state, nonce)
    I-->>F: redirect con code
    F->>B: POST /api/auth/callback {code, code_verifier, nonce}
    B->>I: POST /token + verificación del id_token con /jwks
    B->>D: upsert usuario por sub (ci UNIQUE)
    B-->>F: JWT de sesión + usuario
    F->>B: POST /api/wallet/nonce {address}
    B->>D: guarda nonce (5 min, un uso)
    B-->>F: mensaje a firmar
    U->>F: firma con la wallet (personal_sign)
    F->>B: POST /api/wallet/vincular {address, firma}
    B->>B: verifyMessage == address, wallet libre, usuario sin wallet
    B->>S: registrarIdentidad(wallet, keccak256(sal:CI))
    S-->>B: IdentidadRegistrada (1 confirmación)
    B->>D: COMMIT usuario.wallet (si la tx falla: ROLLBACK y 503)
    B-->>F: usuario con wallet vinculada
```

### 4.2 Publicación y avales (escenarios 3 a 7)

```mermaid
sequenceDiagram
    autonumber
    actor P as Postulante
    actor G as Garante (x3)
    participant B as Backend
    participant S as Contrato
    participant X as Indexador

    P->>B: POST /api/hv {contenido}
    B-->>P: versión 1 + hash SHA-256 del JSON canónico
    P->>S: registrarHojaVida(hash)
    S-->>P: HojaVidaRegistrada(id)
    P->>S: depositarGarantia(id) con X
    Note over S: Estado GarantiaDepositada
    loop por cada garante (máx. 5 invitados)
        P->>B: POST /api/hv/:id/invitaciones {ciGarante}
        B-->>P: garanteWallet (y notificación al garante)
        P->>S: invitarGarante(id, garanteWallet)
    end
    Note over S: Estado PendienteAvales
    loop cada garante
        G->>B: GET /api/hv/:id/canonico (recalcula hash en el navegador)
        G->>B: preparar + firmar declaración de competencias
        G->>S: certificarCompetencias(id, hashDoc, hashComp)
        G->>S: depositarAval(id) con X/3
        S-->>X: AvalRegistrado(avalesValidos)
    end
    Note over S: 3 avales válidos: Certificada (custodia 2X)
    X->>B: proyecta hv_onchain y notifica al postulante
    opt Escenario 7: cambia la HV
        P->>S: actualizarHojaVida(id, nuevoHash)
        Note over S: versión+1, avales previos devueltos a saldos, vuelve a PendienteAvales
    end
```

### 4.3 Contratación, evaluación, impugnación, arbitraje y liquidación (escenarios 8 a 14 y 17)

```mermaid
sequenceDiagram
    autonumber
    actor C as Contratante
    actor P as Postulante o garante
    actor A as Árbitro
    actor Q as Cualquiera
    participant S as Contrato

    C->>S: contratarProfesional(id, periodo) (+ aporte opcional al pool)
    Note over S: reserva 3 x X/3 del pool o revierte RecompensaSinFondos
    Note over S: Contratada hasta finEvaluacion
    alt Satisfactoria
        C->>S: evaluarProfesional(id, Satisfactoria)
        Note over S: Aprobada
    else No apta sin fraude
        C->>S: evaluarProfesional(id, NoApta)
        Note over S: NoApta
    else Acusa fraude
        C->>S: evaluarProfesional(id, Fraude) con fianza X/3
        Note over S: EnEvaluacion hasta finImpugnacion
        alt Nadie impugna y vence la ventana
            Q->>S: ejecutarPenalizacion(id)
            Note over S: Fraudulenta y luego Liquidada
        else Impugnan
            P->>S: impugnarEvaluacion(id, hashEvidencia)
            Note over S: EnControversia
            A->>S: resolverControversia(id, fraudeConfirmado)
            Note over S: true = Fraudulenta, false = Aprobada con denunciaFalsa
        end
    else Nadie evalúa antes de finEvaluacion
        Q->>S: liberarGarantias(id) (vencimiento 17b)
    end
    Q->>S: liberarGarantias(id) o ejecutarPenalizacion(id)
    Note over S: acredita saldos, estado Liquidada
    P->>S: retirarFondos() (nonReentrant, saldo a 0 antes de transferir)
    C->>S: retirarFondos()
```

## 5. Despliegue

```mermaid
flowchart LR
    subgraph PC["Equipo de desarrollo / demo"]
        subgraph T1["Terminal 1"]
            HN["Nodo Hardhat :8545<br/>chainId 31337, bloque cada 2 s"]
        end
        subgraph T2["Terminal 2"]
            DP["deploy:local<br/>escribe deployments/localhost.json<br/>financia pool con 3 ETH"]
        end
        subgraph T3["Terminal 3"]
            BE["Backend Express :4000<br/>/api + /idp + indexador"]
            SQL[("backend/data/app.db")]
        end
        subgraph T4["Terminal 4"]
            VT["Vite dev server :5173<br/>proxy /api a :4000"]
        end
        BR["Navegador + MetaMask"]
    end
    SEP["Ethereum Sepolia<br/>(script listo, opcional)"]
    ETH["Etherscan (verificación)"]

    DP --> HN
    BE --> SQL
    BE -- "JSON-RPC (fallback)" --> HN
    BR --> VT
    BR -- "login directo" --> BE
    BR -- "tx" --> HN
    DP -. "deploy:sepolia" .-> SEP
    SEP -.-> ETH
```

## 6. Modelo de datos

### 6.1 Base de datos off-chain (SQLite)

```mermaid
erDiagram
    usuarios ||--o{ nonces_wallet : solicita
    usuarios ||--o{ hojas_vida : posee
    hojas_vida ||--|{ hv_versiones : versiona
    hojas_vida ||--o{ invitaciones : tiene
    usuarios ||--o{ invitaciones : "es garante en"
    hojas_vida ||--o{ declaraciones : recibe
    usuarios ||--o{ declaraciones : firma
    usuarios ||--o{ notificaciones : recibe
    usuarios ||--o{ auditoria : genera
    hojas_vida ||--o| hv_onchain : "se proyecta en"
    hv_onchain ||--o{ eventos_chain : "se deriva de"

    usuarios {
        int id PK
        string sub UK
        string ci UK
        string nombres
        string apellidos
        string email
        string rol
        bool es_arbitro
        string wallet UK "NULL hasta vincular"
        string identidad_hash
        string wallet_vinculada_en
    }
    nonces_wallet {
        string nonce PK
        int usuario_id FK
        string address
        string mensaje
        string expira
        bool usado
    }
    hojas_vida {
        int id PK
        int usuario_id FK
        int onchain_id UK "NULL hasta registrar"
        int version_actual
    }
    hv_versiones {
        int hv_id FK
        int version
        string contenido_canonico
        string hash "0x + SHA-256"
    }
    invitaciones {
        int hv_id FK
        int garante_id FK
        string creado_en
    }
    declaraciones {
        int hv_id FK
        int garante_id FK
        int version
        string hash_documento
        string hash_competencias
        string firma
    }
    notificaciones {
        int id PK
        int usuario_id FK
        string tipo
        string mensaje
        bool leida
    }
    auditoria {
        int id PK
        int usuario_id FK
        string accion
        string entidad
        string detalle_json
    }
    eventos_chain {
        int block_number
        string block_hash
        string tx_hash
        int log_index "UNIQUE(tx_hash, log_index)"
        string nombre
        int hv_onchain_id
        string args_json
    }
    hv_onchain {
        int onchain_id PK
        string postulante
        string hash_documento
        int version
        int estado
        int avales_validos
        string contratante
        int bloque
    }
```

`indexer_estado(clave PK, valor)` guarda el cursor (último bloque procesado) y el hash de ese bloque.

### 6.2 Estructuras on-chain

```mermaid
classDiagram
    class HojaVida {
        uint256 id
        address postulante
        bytes32 hashDocumento
        uint32 version
        EstadoHojaVida estado
        uint8 avalesValidos
        uint8 totalInvitados
        uint256 deposito
        uint64 vencimientoAvales
        address contratante
        uint64 finEvaluacion
        uint64 finImpugnacion
        Resultado resultado
        bool denunciaFalsa
        uint256 fianzaDenuncia
        uint256 recompensaReservada
    }
    class Aval {
        address garante
        bool certificado
        bool depositado
        uint32 version
        bytes32 hashCompetencias
        uint256 monto
    }
    class RegistroHistorial {
        EstadoHojaVida estado
        address actor
        uint64 timestamp
    }
    class HojasDeVida {
        mapping_uint256_HojaVida hojas
        mapping_id_garante_Aval avales
        mapping_id_RegistroHistorial historial
        mapping_address_uint256 saldos
        mapping_address_bytes32 identidadDe
        mapping_bytes32_address walletDe
        uint256 poolRecompensas
        uint256 poolReservado
    }
    HojasDeVida "1" --> "*" HojaVida
    HojaVida "1" --> "0..5" Aval
    HojaVida "1" --> "*" RegistroHistorial
```

Un aval es **válido** solo si `depositado && version == hoja.version`: los avales quedan atados a una versión concreta del documento.

## 7. Máquina de estados del contrato

```mermaid
stateDiagram-v2
    [*] --> Registrada: registrarHojaVida(hash)
    Registrada --> GarantiaDepositada: depositarGarantia (X)
    Registrada --> Cancelada: cancelarHojaVida
    GarantiaDepositada --> PendienteAvales: invitarGarante
    GarantiaDepositada --> Cancelada: cancelarHojaVida o liberarGarantias tras vencimientoAvales
    PendienteAvales --> PendienteAvales: invitar, certificar, aval 1 y 2, actualizarHojaVida
    PendienteAvales --> Certificada: tercer depositarAval válido
    PendienteAvales --> Cancelada: cancelarHojaVida o liberarGarantias tras vencimientoAvales
    Certificada --> PendienteAvales: actualizarHojaVida (nuevo hash, avales devueltos)
    Certificada --> Contratada: contratarProfesional (reserva 3 recompensas)
    Contratada --> Aprobada: evaluar Satisfactoria
    Contratada --> NoApta: evaluar NoApta
    Contratada --> EnEvaluacion: evaluar Fraude (+ fianza X/3)
    Contratada --> Liquidada: liberarGarantias tras finEvaluacion (17b)
    EnEvaluacion --> EnControversia: impugnarEvaluacion antes de finImpugnacion
    EnEvaluacion --> Fraudulenta: ejecutarPenalizacion tras finImpugnacion
    EnControversia --> Fraudulenta: resolverControversia(true)
    EnControversia --> Aprobada: resolverControversia(false), denunciaFalsa
    Aprobada --> Liquidada: liberarGarantias
    NoApta --> Liquidada: liberarGarantias
    Fraudulenta --> Liquidada: ejecutarPenalizacion
    Liquidada --> [*]
    Cancelada --> [*]
```

Notas:
- `Registrada` y `GarantiaDepositada` también admiten `actualizarHojaVida` sin cambiar de estado.
- `ejecutarPenalizacion` desde `EnEvaluacion` pasa por `Fraudulenta` y termina en `Liquidada` en la misma transacción (dos eventos `EstadoCambiado`).
- Toda transición pasa por `_cambiarEstado`, que emite `EstadoCambiado` y agrega una entrada al historial (`consultarHistorial`).
- Estados terminales: `Liquidada` y `Cancelada`. Desde ellos cualquier liquidación revierte `EstadoInvalido` (sin doble liquidación).

## 8. On-chain vs off-chain

| Dato o lógica | Dónde | Por qué |
|---|---|---|
| Hash SHA-256 de la HV y su versión | On-chain | Prueba de integridad pública e inmutable; cualquiera recalcula el hash desde el JSON canónico. |
| Contenido de la HV (experiencia, educación, datos personales) | Off-chain (SQLite) | Privacidad, tamaño, costo de gas y derecho a corregir datos. |
| CI, nombres, correo | Off-chain | Datos personales; en cadena solo `identidadHash = keccak256(sal:CI)`. |
| Vínculo wallet ↔ identidad | Ambos | BD (`UNIQUE`) para la app; contrato (`identidadDe` / `walletDe`) para que la regla anti-sybil la haga cumplir la cadena. |
| Garantías, avales, fianza, pool, saldos | On-chain | Custodia sin intermediario; nadie (ni el admin) puede moverlos fuera de las reglas. |
| Estado de la HV y transiciones | On-chain | Fuente de verdad; el backend solo proyecta (`hv_onchain`). |
| Declaración firmada del garante y lista de competencias | Off-chain (firma) + on-chain (`hashCompetencias`) | El texto es largo; el hash lo ancla. |
| Evidencia de impugnación | Off-chain + on-chain (`hashEvidencia`) | Igual: documento fuera, compromiso dentro. |
| Invitaciones, notificaciones, búsqueda | Off-chain | Consultas flexibles (LIKE, filtros) y comunicación; no requieren consenso. |
| Historial de estados | On-chain (`historial`) + réplica off-chain (`eventos_chain`) | Auditoría verificable y consulta rápida. |
| Autenticación | Off-chain (IdP OIDC) | Identidad legal, no criptográfica. |

## 9. Sincronización por eventos

El backend mantiene una **réplica de lectura** del estado del contrato a partir de sus eventos.

| Problema | Solución en el indexador |
|---|---|
| **Finalidad / confirmaciones** | Solo procesa hasta `seguro = head - CONFIRMATIONS` (2 en local). Un evento en un bloque muy reciente puede desaparecer; se espera a que tenga bloques encima. |
| **Reorgs** | Guarda el hash del último bloque procesado. En cada vuelta lo compara con `getBlock(cursor).hash`; si difiere, borra `eventos_chain` con `block_number > cursor - 2*CONFIRMATIONS`, retrocede el cursor y reprocesa. |
| **Idempotencia** | `UNIQUE(tx_hash, log_index)` + `INSERT OR IGNORE`, todo en una transacción de BD con la actualización del cursor. Reprocesar un rango o reiniciar el backend no duplica eventos ni notificaciones. |
| **Fuente de verdad** | Los efectos no se calculan sumando eventos: por cada evento con `id` se relee `obtenerHojaVida(id, {blockTag: hasta})`. Si la proyección se corrompe, se reconstruye desde el contrato. |
| **Lotes** | Rangos de hasta 500 bloques por consulta (`queryFilter`), para no exceder límites de los RPC. |
| **Fallo de RPC** | `FallbackProvider` con varias URL (prioridad, `stallTimeout` 1,5 s, quórum 1). Si todas fallan, se registra el error, el cursor no avanza y se reintenta; el servidor no se cae. `/api/salud` muestra cada RPC por separado (escenario 15). |
| **Escrituras cruzadas (BD + cadena)** | En la vinculación de wallet se espera la confirmación de `registrarIdentidad` antes del `COMMIT`; si falla, `ROLLBACK`. |
| **Transacciones del usuario** | El frontend muestra `firmando → pendiente (hash) → confirmada (bloque) / fallida (error decodificado)` (escenario 16). La UI no da por hecho nada hasta el recibo. |

## 10. Relación con conceptos de sistemas distribuidos

| Concepto | Dónde aparece en el proyecto |
|---|---|
| **Descentralización** | La custodia y la liquidación las ejecuta el contrato en todos los nodos de Ethereum; no hay un servidor que decida pagos. La identidad sigue centralizada (IdP), por eso el sistema es híbrido. |
| **Replicación** | Cada nodo de Ethereum replica el estado completo; el backend mantiene además una réplica de lectura (`hv_onchain`, `eventos_chain`) para búsquedas. |
| **Consenso (PoS)** | Ethereum ordena las transacciones con Proof of Stake (Gasper: LMD-GHOST + Casper FFG). En local, Hardhat simula un único productor de bloques. Las confirmaciones aproximan la finalidad. |
| **Inmutabilidad** | Hash, avales, eventos e historial no se pueden reescribir. Por eso la HV no se edita on-chain: se crea una versión nueva y los avales anteriores dejan de valer. |
| **Tolerancia a fallos** | Fallback de RPC; indexador que reintenta sin avanzar el cursor; servidor que arranca sin RPC ni deployment; pull payments (un receptor que falla no bloquea a los demás). |
| **Consistencia eventual** | La BD alcanza al contrato con retraso (confirmaciones + intervalo de sondeo). La UI distingue "pendiente" de "confirmado". |
| **Comunicación asíncrona** | Eventos del contrato consumidos por sondeo; notificaciones en la app; transacciones que se envían y se confirman después. |
| **Identidad federada** | OIDC: la DApp confía en un IdP externo (Ciudadanía Digital) en vez de gestionar contraseñas propias. |
| **Transacciones atómicas** | Cada función del contrato es todo o nada (revert deshace todo). En el backend, transacciones SQLite para evento + cursor y para la vinculación de wallet. |
| **Teoría de juegos** | Garantías y fianzas hacen que mentir cueste: el garante arriesga X/3, el postulante X, el contratante que acusa fraude arriesga X/3 y no gana nada con la penalización. Ver `03-modelo-economico.md`. |
| **Oráculos** | El contrato no ve el mundo real: la calidad del trabajo la informa el contratante y el fraude lo decide el árbitro. Son oráculos humanos, mitigados con fianzas y plazos. |
| **Idempotencia** | `(txHash, logIndex)` único; nonces de un solo uso; `code` OIDC de un solo uso; estados terminales que impiden liquidar dos veces; `retirarFondos` deja el saldo en 0 antes de transferir. |
