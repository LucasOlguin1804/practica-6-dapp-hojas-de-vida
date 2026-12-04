# 03 · Modelo económico

> Diseño fuente: `docs/contratos/T-05-06-07-contrato-solidity.md`. Montos de la demo local.

## 1. Parámetros

| Símbolo | Significado | Valor local | Valor Sepolia |
|---|---|---|---|
| X | Depósito del postulante (`montoGarantia`) | 0,3 ETH | 0,03 ETH |
| X/3 | Aval de cada garante (`montoAval`) | 0,1 ETH | 0,01 ETH |
| X/3 | Fianza del contratante al acusar fraude (`fianzaDenuncia`) | 0,1 ETH | 0,01 ETH |
| X/3 | Recompensa por garante si la contratación es satisfactoria (`recompensaPorGarante`) | 0,1 ETH | 0,01 ETH |
| T = 2X | Custodia de una HV certificada (X + 3 · X/3) | 0,6 ETH | 0,06 ETH |
| R = X | Reserva de recompensas por contratación (3 · X/3), sale del pool | 0,3 ETH | 0,03 ETH |

El constructor exige `X > 0` y `X % 3 == 0` (los tercios son exactos en wei, sin restos). Los montos son inmutables tras el despliegue.

**Tres bolsas de dinero, separadas:**
1. **Custodia por HV:** depósito, avales y fianza de cada hoja de vida.
2. **Pool de recompensas** (`poolRecompensas` + `poolReservado`): financia el "pago al doble" de los garantes. Lo alimentan `financiarPoolRecompensas()` (cualquiera; el deploy local aporta 3 ETH) y el `msg.value` opcional de `contratarProfesional`.
3. **Fondo de compensación:** dirección fija que recibe las penalizaciones. No puede ser el contratante ni el árbitro, así que acusar fraude no enriquece a quien acusa.

Los pagos nunca se envían directamente: se acreditan en `saldos[cuenta]` y cada uno llama `retirarFondos()` (pull payment).

## 2. Tabla de liquidación (X = 0,3 ETH)

Montos que cada parte puede retirar al final. "Aportó" es lo que depositó al entrar.

| Escenario | Postulante (aportó 0,3) | Cada garante (aportó 0,1) | Contratante | Fondo de compensación | Pool de recompensas |
|---|---|---|---|---|---|
| **8** Satisfactoria | 0,3 | **0,2** (0,1 + 0,1 de recompensa) | 0 | 0 | −0,3 |
| **9** No apta sin fraude | 0,3 | 0,1 | 0 | 0 | 0 (reserva liberada) |
| **10** Fraude (sin impugnación, o el árbitro lo confirma) | **0** | **0** | 0,1 (recupera su fianza) | **+0,6** | 0 (reserva liberada) |
| **13** Denuncia falsa (el árbitro la rechaza) | **0,4** (0,3 + fianza 0,1) | 0,2 | **−0,1** (pierde la fianza) | 0 | −0,3 |
| **5 / 17a** Avales incompletos al vencer el plazo | 0,3 | 0,1 (solo quienes depositaron) | — | 0 | — |
| **17b** Contratada y no evaluada a tiempo | 0,3 | 0,1 (sin recompensa) | 0 | 0 | 0 (reserva liberada) |
| **7** Cambio de hash de la HV | sigue en custodia | 0,1 devuelto de inmediato (avales de la versión anterior) | — | — | — |
| Cancelación por el postulante (antes de certificar) | 0,3 | 0,1 (quienes depositaron) | — | — | — |

Conservación (ejemplo escenario 10): entran 0,6 (custodia) + 0,1 (fianza) = 0,7; salen 0,6 al fondo + 0,1 al contratante = 0,7. La reserva de 0,3 vuelve al pool. Las pruebas verifican el invariante:

`balance del contrato = Σ saldos + custodias + fianzas + poolRecompensas + poolReservado`

## 3. Preguntas del desafío 7.3

### 3.1 ¿De dónde salen los fondos adicionales para pagar "al doble"?

Del **pool de recompensas**, nunca de la custodia de otras HV ni de las penalizaciones de forma automática. Fuentes:
- **Tarifa del contratante:** `msg.value` al llamar `contratarProfesional`. Es la fuente natural: quien se beneficia de contratar a alguien avalado paga el "seguro".
- **Patrocinio:** cualquiera puede llamar `financiarPoolRecompensas()` (la universidad, una bolsa de empleo, el deployer en la demo con 3 ETH).
- **Reciclaje del fondo de compensación (mejora):** quien controla el fondo puede devolver parte de las penalizaciones al pool; el contrato no lo hace solo.

### 3.2 ¿Qué pasa si no hay Ether suficiente?

La recompensa se **reserva al contratar**, no al liquidar. Si `poolRecompensas < 3 · X/3`, `contratarProfesional` revierte con `RecompensaSinFondos(requerido, disponible)` (escenario 14) y la contratación no ocurre. Así:
- nunca se promete una recompensa sin respaldo;
- una contratación ya iniciada siempre puede liquidarse (la reserva está apartada en `poolReservado`);
- si la evaluación no es satisfactoria, la reserva vuelve al pool.

El sistema puede quedarse sin capacidad de **nuevas** contrataciones, pero nunca queda insolvente con las existentes.

### 3.3 ¿Cómo evitar la colusión entre postulante, garantes y contratante?

| Colusión | Qué ganarían | Defensa del diseño | Riesgo residual |
|---|---|---|---|
| Postulante + garantes (avalar una HV falsa) | Certificación sin mérito | Cada garante arriesga 0,1 y el postulante 0,3; si se prueba fraude pierden todo (0,6 al fondo). Avales atados al hash: no se puede cambiar la HV después de avalar. Anti-sybil: el postulante no puede avalarse con wallets propias (una CI = una wallet, `GaranteInvalido`). | Si nunca hay contratación con fraude, no hay castigo. La garantía disuade, no prueba competencias. |
| Contratante + postulante + garantes (contratación ficticia "satisfactoria") | Las recompensas del pool: 0,3 por ciclo | El contratante no puede ser parte (`ParteInvolucrada`); cada rol exige una identidad distinta de Ciudadanía Digital. | **Vulnerabilidad real:** con el pool prefinanciado por terceros, un contratante cómplice podría vaciarlo de a 0,3 por ciclo. **Mitigación recomendada:** tarifa obligatoria del contratante ≥ 3 · X/3; así la colusión tiene ganancia neta cero (se pagan a sí mismos). |
| Contratante + fondo de compensación (acusar fraude falso para cobrar 0,6) | 0,6 | El fondo no puede ser el contratante; el acusador arriesga la fianza; postulante y garantes pueden impugnar y decide un árbitro que no es parte. | Si el dueño del fondo, el contratante y el árbitro se coluden, funciona. Mitigación: fondo y árbitro como multifirma o contrato sin dueño. |
| Contratante + árbitro | Fraude falso confirmado | El árbitro no puede ser parte de la HV. | El árbitro único es un punto de confianza (ver §4). |

### 3.4 ¿Cómo garantizar la sostenibilidad?

1. **Solvencia por construcción:** reserva previa, revert si no alcanza, pull payments e invariante de balance probado.
2. **Autofinanciación:** tarifa del contratante que cubra 3 · X/3 por contratación; el pool deja de depender de patrocinios.
3. **Sin incentivos a acusar:** el contratante no recibe penalizaciones y arriesga una fianza.
4. **Sin fondos bloqueados para siempre (en la mayoría de los casos):** vencimientos con liquidación que cualquiera puede ejecutar (escenario 17).
5. **Sin extracción del admin:** ningún rol tiene una función para mover saldos ajenos.

## 4. Vulnerabilidades y mitigaciones

| Vulnerabilidad | Descripción en este diseño | Severidad | Mitigación actual | Mejora futura |
|---|---|---|---|---|
| Drenaje del pool por colusión | Ver 3.3: contratación ficticia satisfactoria cobra 0,3 del pool. | Alta si el pool lo financian terceros | Anti-sybil por CI; contratante ≠ partes. | Tarifa obligatoria = 3 · X/3; límite de contrataciones por identidad y período; reputación del contratante. |
| Árbitro único | Puede decidir mal o coludirse. **No hay plazo en `EnControversia`**: si el árbitro no actúa, los fondos quedan bloqueados. | Alta | Árbitro ≠ partes (`ParteInvolucrada`); solo decide fraude sí/no, no puede mover fondos. | Multifirma 2 de 3 o panel tipo Kleros; plazo de arbitraje con resultado por defecto; rotación y fianza del árbitro. |
| Admin (`DEFAULT_ADMIN_ROLE`) | Puede otorgar `ARBITRO_ROLE` y `VERIFICADOR_ROLE`: podría nombrar un árbitro cómplice o registrar identidades falsas. | Media | No puede mover fondos ni saldos. | Multifirma + timelock para cambios de rol, o renunciar al rol tras el despliegue. |
| Verificador (backend) | Si se compromete su clave, puede registrar wallets sybil. | Media | Clave solo en el backend; cada identidad una sola vez en cadena. | HSM / multifirma; registro con la firma del IdP verificable on-chain. |
| Griefing del contratante | Contrata y no evalúa: bloquea 0,6 + reserva 0,3 hasta `finEvaluacion` (máx. 30 días). O acusa fraude falso para retrasar. | Media | Plazos; liquidación por vencimiento sin recompensa; la denuncia falsa le cuesta 0,1. | Tarifa no reembolsable al contratar; fianza proporcional al tiempo bloqueado. |
| Griefing del postulante sobre garantes | En `Certificada` no hay plazo ni cancelación: los avales quedan bloqueados mientras el postulante no actualice la HV ni sea contratado. | Media | El postulante puede actualizar la HV (devuelve avales). | Plazo de vigencia de la certificación; retiro voluntario del garante con aviso previo. |
| Denuncias falsas | Acusar fraude sin fundamento. | Media | Fianza X/3 que pasa al postulante si el árbitro rechaza; ventana de impugnación. | Fianza mayor o escalonada según historial; reputación del contratante. |
| Fraude no impugnado | Si nadie impugna dentro de la ventana, el fraude se ejecuta aunque sea falso. | Media | Notificaciones a postulante y garantes; cualquiera de ellos puede impugnar. | Ventana más larga en producción (120 s es solo para la demo). |
| Front-running | Las tx son públicas antes de minarse. Ej.: el postulante ve un `contratarProfesional` pendiente y adelanta `actualizarHojaVida`: la contratación revierte (`EstadoInvalido`). Copiar el hash de otra HV y registrarlo primero. | Baja | No hay ganancia económica: las liquidaciones acreditan a beneficiarios fijos, sin importar quién llama. El backend vincula la HV on-chain solo si el hash coincide **y** el postulante es la wallet del dueño. | Commit-reveal en contratación; incluir la versión esperada como parámetro. |
| Reentrancy y doble retiro | Un receptor malicioso reintenta retirar. | Mitigada | `nonReentrant`, checks-effects-interactions, saldo a 0 antes de `call`, estados terminales. Prueba con `AtacanteReentrancy.sol`. | — |
| Costos de gas | Cada participante paga sus tx (registro, depósito, invitaciones, certificación, aval, liquidación y retiro). El pull payment agrega una tx por receptor. | Baja en L2/testnet, relevante en mainnet | Bucles acotados (máx. 5 garantes); en cadena solo hashes y montos. | Desplegar en un L2; agrupar operaciones; firmas EIP-712 off-chain verificadas una vez. |
| Privacidad | Direcciones y montos son públicos; el `identidadHash` es atacable por fuerza bruta si se filtra la sal. | Media | CI nunca en cadena; sal secreta. | Pruebas de conocimiento cero de identidad; HMAC con clave en HSM. |

## 5. Mejoras futuras

- **Arbitraje multifirma (2 de 3)** o descentralizado, con plazo y fianza del árbitro.
- **Soulbound Tokens (SBT, no transferibles)** como credencial de "HV certificada" y como historial de avales del garante.
- **Reputación on-chain:** garantes con historial de avales exitosos podrían avalar con menor depósito; contratantes con denuncias falsas pagan fianzas mayores.
- **Tarifa obligatoria del contratante** y reciclaje automático de parte del fondo de compensación al pool.
- **Fondo de compensación como contrato** con reglas de reparto (p. ej. compensar a víctimas de fraude) en lugar de una dirección externa.
- **IPFS cifrado** para el documento, con el CID anclado junto al hash.
