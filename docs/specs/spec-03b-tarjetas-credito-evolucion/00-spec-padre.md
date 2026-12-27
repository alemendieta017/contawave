# Spec Padre 03B: Evolución de Tarjetas de Crédito — Onboarding en 4 Datos, Vencimientos Exactos, Mini-Wizard de Cuotas, Pantalla Dedicada y Edición Unificada de Saldo

> **Estado:** Listo para ejecución secuencial por agente (Sub-Specs `01` → `02` → `03`)  
> **Spec base que extiende:** [`docs/specs/spec-03-tarjetas-credito/00-spec-padre.md`](../spec-03-tarjetas-credito/00-spec-padre.md)  
> **Inspiración de arquitectura UX/Edición:** [`docs/specs/spec-02b-prestamos-evolucion/00-spec-padre.md`](../spec-02b-prestamos-evolucion/00-spec-padre.md) y `frontend/src/components/loans/LoanPlanForm.tsx`  
> **Rama de trabajo:** `credit_card_onboarding_closing`

---

## 1. Origen, Diagnóstico y Propósito

Esta especificación nació a partir de un bug concreto de fechas en el alta de tarjetas de crédito y escaló a una refactorización coherente de dos áreas acopladas: **el onboarding de tarjetas** y **la carga/edición de compras en cuotas**.

### 1.1 El bug raíz de vencimientos (que NUNCA puede repetirse)

Con el modelo anterior (`defaultClosingDay`, `defaultDueDay`, `openingBalance` y `openingDate = "Fecha de referencia"`):

1. **Corrimiento de 1 mes al dar de alta después del cierre:** si un usuario registraba su tarjeta el **19/12/2026** con cierre día **18** y vencimiento día **6**, el backend evaluaba `2026-12-19 <= 2026-12-18` (`false`), **salteaba por completo el extracto `2026-12`** (vence `06/01/2027`) y asignaba la deuda al ciclo `2027-01` (vence recién **`06/02/2027`**). Las cuotas preexistentes se empujaban hasta **`2027-02`** (marzo 2027).
2. **Desaparición del vencimiento de este mes al dar de alta antes del vencimiento:** si un usuario registraba su tarjeta el **03/12/2026** con cierre día **24** y vencimiento día **10**, el backend evaluaba `2026-12-03 <= 2026-12-24` (`true`), ignoraba el extracto cerrado de noviembre (que vencía en 7 días el **`10/12/2026`**) y empujaba el pago a **`10/01/2027`**.
3. **Bug en `Próximo Vencimiento` (Tarjetas, Dashboard y Pagar tarjeta):** en `backend/src/credit-cards/application/credit-card-mapper.ts`, `activeStatement` solo priorizaba `PENDING_CLOSE` / `NEEDS_REVIEW`. Apenas un extracto quedaba `CLOSED` (aun estando **impago**), los KPIs de Tarjetas, *Próximos Vencimientos* del Dashboard y el monto sugerido de *Pagar tarjeta* saltaban al ciclo siguiente (`OPEN`), ocultando el pago real más cercano.
4. **Bloqueo prematuro de `Eliminar tarjeta` (`canDelete`):** al auto-cerrarse el extracto de apertura en el alta, `hasClosedStatements` pasaba a `true` de inmediato e impedía borrar la tarjeta aunque el usuario no hubiera registrado ningún movimiento.
5. **Fricción y doble conteo en cuotas previas:**
   - En la realidad bancaria de Paraguay y LatAm, la **Deuda total hoy** (o *Línea utilizada*) que muestra la app del banco **ya incluye el capital de las compras en cuotas**. El alta anterior y el modal `PreexistingInstallmentModal` **sumaban** las cuotas encima del saldo inicial, duplicando pasivo y rompiendo la Línea Disponible.
   - Además, el modal viejo exigía `"Capital por cuota"` e `"Interés por cuota"`, datos que el usuario no tiene a mano (especialmente en cuotificaciones bancarias / sistema francés), y no permitía editar un plan de cuotas ya creado ni reacomodarlo con una calculadora/preview como en *Préstamos*.
6. **Imposibilidad de editar el saldo de la tarjeta en el día a día:**
   - En `/accounts`, las cuentas de tarjeta bloquean el ajuste de saldo (`allowManualBalanceAdjustment: false`), y en `/credit-cards/[id]`, el modal **`Configurar`** solo permitía cambiar nombre/días/límite y expulsaba al usuario a la pantalla de **cierre de extracto**. No existía una forma directa de editar `Deuda total hoy` a mitad de ciclo (por consumos olvidados, comisiones o errores de carga) sin cerrar un extracto.

### 1.2 Filosofía de la solución

- **De menos a más (Progressive Disclosure):** el alta de tarjeta pide únicamente los **4 datos reales que cualquier banco muestra en su pantalla principal** (`Línea de crédito`, `Deuda total hoy`, `Próximo cierre`, `Próximo vencimiento`) + Nombre y Moneda. Quien no tiene deuda o no tiene cuotas termina en 10 segundos.
- **Un único formulario reutilizable (DRY):** el mismo componente `CreditCardOnboardingForm` (incluyendo el desglose opcional de cuotas) se reutiliza tanto en el **Wizard `/onboarding`** como en el **Modal `Nueva tarjeta`**.
- **Un único motor de cuotas con preview editable (inspirado en *Préstamos*):** sin importar si el usuario parte del **valor de cuota mensual** o del **capital/monto total**, ni si es **sin interés** o **con interés (sistema francés / tasa % / cuota aproximada)**, todo converge en una **tabla de cronograma editable** donde las cuotas facturadas están protegidas (🔒) y las pendientes se pueden revisar, recalcular con un *Wizard Helper* o ajustar fila por fila.
- **Unificación en «Editar» (inspirado en *Editar Préstamo*):** editar metadatos o corregir la **`Deuda total hoy`** viven juntos en un único flujo **`Editar tarjeta`** (accesible desde `/credit-cards/[id]` y desde `/accounts`), mostrando las 3 opciones de contrapartida contable únicamente cuando el usuario modifica el saldo.
- **Cero migración de BD necesaria:** la arquitectura aprovecha las 6 tablas existentes de Spec 03 (`credit_card_statements`, `credit_card_transaction_cycle_overrides`, `credit_card_installment_plans`, `credit_card_installments`, que ya almacenan `principal_amount` e `interest_amount` por cuota individual).

---

## 2. Invariantes Contables y de Dominio (Innegociables)

Toda implementación en las Sub-Specs `01`, `02` y `03` debe cumplir estrictamente estos 7 invariantes:

### 2.1 Invariante de Vencimientos Sin Corrimiento (Regla de las 2 Fechas Reales)

Dadas las fechas reales `nextClosingDate` (`YYYY-MM-DD`), `nextDueDate` (`YYYY-MM-DD`), `todayIso` (`YYYY-MM-DD`) y `totalDebtToday >= 0`:

- Los días aproximados recurrentes para ciclos futuros se derivan automáticamente:
  `defaultClosingDay = day(nextClosingDate)`, `defaultDueDay = day(nextDueDate)`.
- Sea `openPeriod = nextClosingDate.substring(0, 7)`:
  1. **Rama A — Extracto cerrado impago (`totalDebtToday > 0 && nextDueDate < nextClosingDate`):**
     - Es matemáticamente imposible que un ciclo que cierra en `nextClosingDate` venza antes en `nextDueDate`.
     - Existe un **extracto ya cerrado pendiente de pago** en `closedPeriod = addMonthsToPeriod(openPeriod, -1)` con `closingDate = clampDay(closedPeriod, defaultClosingDay)` y **`dueDate = nextDueDate`** (fecha exacta ingresada por el usuario), `nextClosingDate = nextClosingDate`, `nextDueDate = computeCycleDatesForPeriod(openPeriod, defaultClosingDay, defaultDueDay).dueDate`.
     - El saldo no asignado a cuotas (`openingStatementBalance`) se aloja en `closedPeriod` (`CLOSED`, vence en `nextDueDate`), y las compras futuras o cuotas pendientes arrancan en `openPeriod` (`OPEN`, cierra en `nextClosingDate`).
  2. **Rama B1 — Fecha de cierre ya pasada (`totalDebtToday > 0 && nextClosingDate <= nextDueDate && todayIso > nextClosingDate`):**
     - A prueba de confusiones (ej. el 19/12 el usuario pone `18/12` como cierre y `06/01` como vencimiento): `closedPeriod = openPeriod` (`closingDate = nextClosingDate`, `dueDate = nextDueDate`, `CLOSED`), y el ciclo abierto pasa a `addMonthsToPeriod(openPeriod, 1)`.
  3. **Rama B2 — Ciclo actual aún abierto (`nextClosingDate <= nextDueDate && todayIso <= nextClosingDate`, o `totalDebtToday === 0`):**
     - No se crea ningún extracto cerrado previo. Se persiste (o resuelve) `openPeriod` con `closedAt = null`, `closingDate = nextClosingDate` y `dueDate = nextDueDate` (`OPEN`).

### 2.2 Invariante de Contabilidad Limpia (Cero Deuda Fantasma en Meses Pasados)

- El asiento de apertura (`Dr Capital / Cr Pasivo Tarjeta`) se registra **siempre con `accountingDate = todayIso`** (en el alta desde UI, sin pedir `Fecha de referencia`; la API conserva `openingDate` opcional solo por compatibilidad con tests existentes).
- Si el saldo de apertura corresponde a un extracto cerrado anterior (`closedPeriod`), el vínculo entre el asiento de apertura y ese extracto se realiza mediante **`credit_card_transaction_cycle_overrides`** (ocultando el badge `"Pasado al extracto"` cuando `mv.kind === 'OPENING_BALANCE'`). Así nunca se contamina el Balance General ni la Evolución Patrimonial de meses o años anteriores al inicio del usuario.

### 2.3 Invariante de Deuda Total Única (Desglose por Resta / Reclasificación)

- `Deuda total hoy` es la verdad exacta de la app del banco.
- **Al crear la tarjeta:** para un conjunto de planes preexistentes con capital total $\sum C_i$, se exige:
  $$\sum C_i \le \text{Deuda total hoy}$$
  El saldo del extracto inicial es $\text{openingStatementBalance} = \text{Deuda total hoy} - \sum C_i$. La suma total acreditada al Pasivo de la tarjeta en el Libro Diario es **exactamente** `Deuda total hoy`. Si $\sum C_i > \text{Deuda total hoy}$, se rechaza con `DomainValidationException`.
- **Al cargar `Cuotas ya existentes` a posteriori (en Tab `Cuotas`):** el capital del plan ($C$) se **reclasifica atómicamente** desde el saldo inicial aún no desglosado (`openingBalanceRemaining`) en una transacción `SERIALIZABLE`:
  - Exige $C \le \text{openingBalanceRemaining}$.
  - Reduce (o elimina si llega a `0`) el `openingTransaction` por $C$, actualiza `lastClosedTotal` del statement de apertura si fue auto-cerrado, y crea `purchaseTransaction` del plan por $C$.
  - **Resultado neto en Balance General:** $\Delta \text{Pasivo Tarjeta} \equiv 0$, $\Delta \text{Capital} \equiv 0$, $\Delta \text{Patrimonio Neto} \equiv 0$.

### 2.4 Invariante de Protección de Cuotas Facturadas y Capital Cerrado en Edición

En la edición de un plan de cuotas existente (`PATCH /api/credit-cards/:id/installment-plans/:planId`):

1. **Cuotas bloqueadas (`isLocked = true`):** toda cuota con `status !== 'SCHEDULED'`, o con `interestTransactionId !== null`, o cuyo `targetStatementPeriod` corresponda a un extracto con `closedAt !== null` es **estrictamente inmutable** (no se puede editar su capital, su interés, su período ni eliminarla).
2. **Capital cerrado (no exceder ni mutar pasivo):** en las cuotas pendientes (`isLocked = false`), el usuario puede redistribuir capital, agregar o quitar cuotas pendientes (siempre conservando al menos 1 cuota pendiente mientras el plan esté `ACTIVE`) o recalcular con el *Wizard Helper*, **pero la suma de `principalAmount` de las cuotas pendientes DEBE igualar exactamente al `pendingPrincipal` original del plan** (tolerancia `CREDIT_CARD_BALANCE_TOLERANCE`):
   $$\left|\sum_{i \in \text{pendientes}} \text{principal}_i - \text{pendingPrincipal}_{\text{original}}\right| < 0.0001$$
   Jamás se puede exceder el capital ni crear pasivo fantasma. Los cambios de capital real siguen ocurriendo únicamente por sus verbos explícitos (*Adelantar cuotas*, *Devolución / Anulación* o *Eliminar plan*).
3. **Interés estimado (`A1`) libre en cuotas pendientes:** mientras `interestTransactionId === null` y el extracto siga abierto, `interestAmount` es una proyección para el Forecast y puede ajustarse libremente por fila o con el *Wizard Helper* sin alterar el Balance General.
4. **Respeto a extractos cerrados:** ninguna cuota pendiente nueva o editada puede asignarse a un `targetStatementPeriod` cuyo extracto ya tenga `closedAt !== null`.

### 2.5 Invariante de `Próximo Vencimiento` (`nextPaymentDue`)

El vencimiento próximo real de una tarjeta (`computeCreditCardNextPaymentDue`) evalúa primero si el extracto inmediato anterior al ciclo `OPEN` tiene saldo impago:

$$\text{remainingPrev} = \max\big(0,\; \text{prevCycle.forecastPayable} - |\min(0, \text{openCycle.paymentsRealized})|\big)$$

- Si `remainingPrev > tolerance`, ese extracto anterior (`dueDate`, `amount = remainingPrev`, `paidAmount`) es el **`nextPaymentDue`** oficial en: KPI de `/credit-cards`, KPI de `/credit-cards/[id]`, *Próximos Vencimientos* de `/dashboard` y monto precargado de `RecordCardPaymentModal`.
- Solo cuando `remainingPrev <= tolerance` (pagado completo) o no existe saldo anterior impago, `nextPaymentDue` avanza al ciclo `OPEN` actual.

### 2.6 Invariante de `canDelete` Post-Onboarding

Un extracto cerrado **exclusivamente por el auto-cierre de onboarding** (mismo período de apertura, sin cargos de cierre, sin ajuste de saldo, sin pago mínimo, sin `nextClosingDate`/`nextDueDate` editados manualmente, sin `closedByCatchup`, sin `needsReview`, cerrado junto a la creación de la tarjeta) **no** bloquea `canDelete`. Mientras la tarjeta no tenga movimientos adicionales, planes nuevos ni extractos cerrados/editados por el usuario, puede eliminarse limpiamente.

### 2.7 Invariante de Edición Unificada de Tarjeta y Saldo (`Editar tarjeta`)

Toda modificación de una tarjeta —metadatos o **`Deuda total hoy`**— se realiza mediante `PATCH /api/credit-cards/:id` (`UpdateCreditCardUseCase`) en una única transacción `SERIALIZABLE`:

- **Sin cambios de saldo, cero ruido contable:** si el usuario edita solo nombre, límite o días (o `|delta| < CREDIT_CARD_BALANCE_TOLERANCE`), **no** se genera ningún asiento.
- **Partida doble y contrapartida estricta:** si `|delta| >= CREDIT_CARD_BALANCE_TOLERANCE`, se registra un asiento con `originModule: 'BALANCE_ADJUSTMENT'` y `originEntityId: card.id` eligiendo una de las 3 contrapartidas de `CreditCardCounterpartType` (`CAPITAL_ADJUSTMENT`, `CATEGORY` con dirección estricta `delta > 0 → EXPENSE` / `delta < 0 → INCOME`, o `CASH_TRANSFER` contra cuenta `isCashOrBank`).
- **Aislamiento de extractos cerrados y cuotas:** el ajuste entra siempre en el **ciclo abierto actual (`OPEN`)** con `kind: 'BALANCE_ADJUSTMENT'`, jamás modifica extractos ya cerrados ni activa `needsReview` en períodos pasados, y nunca altera el capital de planes de cuotas vigentes (si `targetTotalDebt < futureInstallments`, se muestra aviso no bloqueante y el ciclo abierto refleja saldo a favor).
- **Ownership de sub-ledger preservado:** `POST /api/accounts/:id/adjust-balance` mantiene el bloqueo para cuentas `CREDIT_CARD`; el acceso **`Editar saldo`** desde `/accounts` abre directamente el modal unificado `EditCreditCardModal` respaldado por `PATCH /api/credit-cards/:id`.

---

## 3. Directrices de UX, Diseño Visual y Copy (Cero AI Smell / Cero Slop)

Toda UI nueva o refactorizada debe cumplir `AGENTS.md §3`, [`docs/Manual de Marca y Sistema de Diseño UI.md`](../../Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md) y los criterios de la skill `ux-copy-humanizer`:

- **Fidelidad de diseño:** usar exclusivamente tokens semánticos (`bg-card`, `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`, etc.), `Plus Jakarta Sans`, `font-bold tracking-tight tabular-nums` en importes/KPIs, `<KpiCard />`, `<MoneyInput />`, radios `rounded-xl` / `rounded-lg` / `rounded-full`, touch targets `>= 44px` (`min-h-11`), cero brackets arbitrarios y cero scroll horizontal en móvil.
- **Sin banners redundantes en la Ficha:** no agregar banners promocionales arriba de `/credit-cards/[id]`; toda la gestión de cuotas vive dentro de la **Tab `Cuotas`** existente.
- **Terminología oficial (y copy prohibido):**

| Usar (humano, directo, sin slop) | Evitar (AI smell, jerga técnica o redundancia) |
| :--- | :--- |
| `Deuda total hoy` | `Saldo actual / último cierre`, `Deuda actual sin contar cuotas futuras por vencer` |
| `Próximo cierre` / `Próximo vencimiento` | `Día aprox. de cierre` (en alta), `Fecha de referencia` |
| `Una parte de esta deuda está en cuotas` | `Compras en cuotas vigentes (cada compra se programará automáticamente...)` |
| `Cuotas ya existentes` | `Descontar de mi saldo inicial`, `Cargar cuotas previas` |
| `Nueva compra en cuotas` | `Sumar como deuda adicional`, `Compra en cuotas` (ambiguo) |
| `No, sin interés` / `Sí, con interés` | Mezclar `Sin interés \| Francés \| Por valor de cuota` en un mismo toggle |
| `Valor de cada cuota` / `Capital pendiente` / `Tasa anual aprox.` | `Capital por cuota`, `Interés por cuota` |
| `Editar` / `Editar tarjeta` / `Editar saldo` | `Configurar` (en header de tarjeta), `Conciliar`, `Conciliar saldo` |
| Mensajes cortos de 1 línea y sin relleno | Párrafos largos explicando cómo funciona el sistema o repitiendo títulos |

---

## 4. Mapa de Sub-Specs y Orden de Ejecución

Cada Sub-Spec es **vertical, auto-contenida y desplegable en verde** (`npm run shared:build && npm run validate && npm run format:check` con 0 errores y 0 warnings):

| # | Archivo | Alcance principal | ¿Migración BD? | Estado |
| :-: | :--- | :--- | :-: | :-: |
| **01** | [`01-onboarding-4-datos-vencimientos-y-can-delete.md`](./01-onboarding-4-datos-vencimientos-y-can-delete.md) | Motor de 2 fechas reales (`resolveCreditCardOnboardingSchedule`), fix definitivo del bug de vencimientos/Forecast en todos los escenarios del calendario, `computeCreditCardNextPaymentDue` (Tarjetas, Dashboard, Pagar), fix de `canDelete`, `openingBalanceRemaining`, y formulario compartido `CreditCardOnboardingForm` (usado en `/onboarding` y `NewCreditCardModal`) con los 4 datos del banco (sin `Fecha de referencia`, sin switch Nueva/Existente, sin 3 cuadritos). | **No** | `[ ] Pendiente` |
| **02** | [`02-mini-wizard-cuotas-reclasificacion-y-pantalla-detalle.md`](./02-mini-wizard-cuotas-reclasificacion-y-pantalla-detalle.md) | Motor puro de cuotas (sin interés, francés directo, francés inverso PV desde valor de cuota, tasa implícita por bisección), desglose por resta en alta (`CreditCardOnboardingForm`), reclasificación atómica `Cuotas ya existentes` en `CreateInstallmentPlanUseCase`, `UpdateInstallmentPlanUseCase` (`PATCH` con cuotas facturadas 🔒 e invariante de capital cerrado), `CreditCardInstallmentWizard` (2 pasos), refactor de Tab `Cuotas`, nueva pantalla dedicada `/credit-cards/[id]/installments/[planId]` (con Wizard Helper / Calculadora + tabla editable estilo *Préstamos*) y alineación en `QuickTransactionForm`. | **No** | `[ ] Pendiente` |
| **03** | [`03-editar-tarjeta-y-saldo-unificado.md`](./03-editar-tarjeta-y-saldo-unificado.md) | Edición unificada en **`Editar`** (`PATCH /api/credit-cards/:id` con `balanceAdjustment` opcional), clasificación nativa `BALANCE_ADJUSTMENT` en el ciclo abierto sin alterar extractos cerrados ni cuotas, refactor de `CreditCardConfigModal` → `EditCreditCardModal` con divulgación progresiva (3 contrapartidas estilo *Editar Préstamo*), acción `Editar saldo` en KPI `Deuda Total` y acceso directo desde `/accounts`. | **No** | `[ ] Pendiente` |

---

## 5. Protocolo de Ejecución para el Agente

1. Leer este Spec Padre + la Sub-Spec asignada + [`AGENTS.md`](../../../AGENTS.md).
2. Respetar Clean Architecture (3 capas acíclicas `domain/` ← `application/` ← `infrastructure/`, imports relativos en `backend/src/`, alias `@/*` solo en `backend/test/`, espejo 1:1 de tests en `backend/test/`).
3. Compilar `@sistema-contable/shared` (`npm run shared:build`) tras cada cambio en `shared/`.
4. Al cerrar cada Sub-Spec, ejecutar obligatoriamente y verificar 100% en verde:
   ```bash
   npm run shared:build
   npm run validate
   npm run format:check
   ```
5. Actualizar el estado en la Sección 4 de este documento al completar cada Sub-Spec.
