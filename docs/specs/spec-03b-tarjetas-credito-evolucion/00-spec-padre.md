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
3. **Bug en `Próximo Vencimiento` (Tarjetas, Dashboard y Pagar tarjeta):** en `backend/src/credit-cards/application/credit-card-mapper.ts`, `activeStatement` solo priorizaba `PENDING_CLOSE` / `NEEDS_REVIEW`. Apenas un extracto quedaba `CLOSED` (aun estando **impago**), los KPIs de Tarjetas, _Próximos Vencimientos_ del Dashboard y el monto sugerido de _Pagar tarjeta_ saltaban al ciclo siguiente (`OPEN`), ocultando el pago real más cercano.
4. **Bloqueo prematuro de `Eliminar tarjeta` (`canDelete`):** al auto-cerrarse el extracto de apertura en el alta, `hasClosedStatements` pasaba a `true` de inmediato e impedía borrar la tarjeta aunque el usuario no hubiera registrado ningún movimiento.
5. **Fricción y doble conteo en cuotas previas:**
   - En la realidad bancaria de Paraguay y LatAm, la **Deuda total hoy** (o _Línea utilizada_) que muestra la app del banco **ya incluye el capital de las compras en cuotas**. El alta anterior y el modal `PreexistingInstallmentModal` **sumaban** las cuotas encima del saldo inicial, duplicando pasivo y rompiendo la Línea Disponible.
   - Además, el modal viejo exigía `"Capital por cuota"` e `"Interés por cuota"`, datos que el usuario no tiene a mano (especialmente en cuotificaciones bancarias / sistema francés), y no permitía editar un plan de cuotas ya creado ni reacomodarlo con una calculadora/preview como en _Préstamos_.
6. **Imposibilidad de editar el saldo de la tarjeta en el día a día:**
   - En `/accounts`, las cuentas de tarjeta bloquean el ajuste de saldo (`allowManualBalanceAdjustment: false`), y en `/credit-cards/[id]`, el modal **`Configurar`** solo permitía cambiar nombre/días/límite y expulsaba al usuario a la pantalla de **cierre de extracto**. No existía una forma directa de editar `Deuda total hoy` a mitad de ciclo (por consumos olvidados, comisiones o errores de carga) sin cerrar un extracto.

### 1.2 Filosofía de la solución

- **De menos a más (Progressive Disclosure):** el alta de tarjeta pide únicamente los **4 datos reales que cualquier banco muestra en su pantalla principal** (`Línea de crédito`, `Deuda total hoy`, `Próximo cierre`, `Próximo vencimiento`) + Nombre y Moneda. Quien no tiene deuda o no tiene cuotas termina en 10 segundos.
- **Un único formulario reutilizable (DRY):** el mismo componente `CreditCardOnboardingForm` (incluyendo el desglose opcional de cuotas) se reutiliza tanto en el **Wizard `/onboarding`** como en el **Modal `Nueva tarjeta`**.
- **Un único motor de cuotas con preview editable (inspirado en _Préstamos_):** sin importar si el usuario parte del **valor de cuota mensual** o del **capital/monto total**, ni si es **sin interés** o **con interés (sistema francés / tasa % / cuota aproximada)**, todo converge en una **tabla de cronograma editable** donde las cuotas facturadas están protegidas (🔒) y las pendientes se pueden revisar, recalcular con un _Wizard Helper_ o ajustar fila por fila.
- **Unificación en «Editar» (inspirado en _Editar Préstamo_):** editar metadatos o corregir la **`Deuda total hoy`** viven juntos en un único flujo **`Editar tarjeta`** (accesible desde `/credit-cards/[id]` y desde `/accounts`), mostrando las 3 opciones de contrapartida contable únicamente cuando el usuario modifica el saldo.
- **Migración mínima y quirúrgica (solo en Sub-Spec 02):** la arquitectura aprovecha las 6 tablas existentes de Spec 03 y requiere únicamente 1 migración TypeORM mínima en Sub-Spec 02 para relajar el check `installments_count >= 2` a `>= 1` (soportando compras previas a las que les resta 1 sola cuota).

---

## 2. Invariantes Contables y de Dominio (Innegociables)

Toda implementación en las Sub-Specs `01`, `02` y `03` debe cumplir estrictamente estos 8 invariantes:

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
2. **Capital cerrado (no exceder ni mutar pasivo) y cuotas con capital positivo:** en las cuotas pendientes (`isLocked = false`), el usuario tiene libertad total para mover cuotas de mes, **saltear meses** (períodos ascendentes no necesariamente contiguos), cambiar montos entre cuotas, agregar o quitar cuotas pendientes (siempre conservando al menos 1 cuota pendiente con `principalAmount > 0` mientras el plan esté `ACTIVE`) o recalcular con el _Wizard Helper_, **pero la suma de `principalAmount` de las cuotas pendientes DEBE igualar exactamente al `pendingPrincipal` original del plan** (tolerancia `CREDIT_CARD_BALANCE_TOLERANCE`):
   $$\left|\sum_{i \in \text{pendientes}} \text{principal}_i - \text{pendingPrincipal}_{\text{original}}\right| < 0.0001$$
   Jamás se puede exceder el capital, dejar capital `0` ni crear pasivo huérfano. Los cambios de capital real siguen ocurriendo únicamente por sus verbos explícitos (_Adelantar cuotas_, _Devolución / Anulación_, _Editar saldo_ o _Eliminar plan_).
3. **Interés estimado (`A1`) libre en cuotas pendientes:** mientras `interestTransactionId === null` y el extracto siga abierto, `interestAmount` es una proyección para el Forecast y puede ajustarse libremente por fila o con el _Wizard Helper_ sin alterar el Balance General.
4. **Respeto a extractos cerrados:** ninguna cuota pendiente nueva o editada puede asignarse a un `targetStatementPeriod` cuyo extracto ya tenga `closedAt !== null`.

### 2.5 Invariante de `Próximo Vencimiento` (`nextPaymentDue`)

El vencimiento próximo real de una tarjeta (`computeCreditCardNextPaymentDue`) evalúa primero si el extracto inmediato anterior al ciclo `OPEN` tiene saldo impago:

$$\text{remainingPrev} = \max\big(0,\; \text{prevCycle.forecastPayable} - |\min(0, \text{openCycle.paymentsRealized})|\big)$$

- Si `remainingPrev > tolerance`, ese extracto anterior (`dueDate`, `amount = remainingPrev`, `paidAmount`) es el **`nextPaymentDue`** oficial en: KPI de `/credit-cards`, KPI de `/credit-cards/[id]`, _Próximos Vencimientos_ de `/dashboard` y monto precargado de `RecordCardPaymentModal`.
- Solo cuando `remainingPrev <= tolerance` (pagado completo) o no existe saldo anterior impago, `nextPaymentDue` avanza al ciclo `OPEN` actual.

### 2.6 Invariante de `canDelete` Post-Onboarding

Un extracto cerrado **exclusivamente por el auto-cierre de onboarding** (mismo período de apertura, sin cargos de cierre, sin ajuste de saldo, sin pago mínimo, sin `nextClosingDate`/`nextDueDate` editados manualmente, sin `closedByCatchup`, sin `needsReview`, cerrado junto a la creación de la tarjeta) **no** bloquea `canDelete`. Mientras la tarjeta no tenga movimientos adicionales, planes nuevos ni extractos cerrados/editados por el usuario, puede eliminarse limpiamente.

### 2.7 Invariante de Edición Unificada de Tarjeta y Saldo (`Editar tarjeta`)

Toda modificación de una tarjeta —metadatos o **`Deuda total hoy`**— se realiza mediante `PATCH /api/credit-cards/:id` (`UpdateCreditCardUseCase`) en una única transacción `SERIALIZABLE`:

- **Sin cambios de saldo, cero ruido contable:** si el usuario edita solo nombre, límite, días habituales o **fechas exactas del extracto en curso** (o `|delta| < CREDIT_CARD_BALANCE_TOLERANCE`), **no** se genera ningún asiento.
- **Edición anticipada del extracto abierto (sin cerrarlo):** `PATCH /api/credit-cards/:id` acepta `openCycleDates?: { closingDate, dueDate }` para fijar de antemano las fechas exactas del ciclo `OPEN` actual (persistiendo `credit_card_statements` con `closedAt: null`), reflejando la realidad mensual de bancos que mueven el cierre/vencimiento mes a mes sin obligar al usuario a cerrar el extracto.
- **Comparación estricta contra saldo real del Libro Diario:** `delta` se calcula siempre contra `card.totalDebt` (= saldo real del Libro Diario, **sin** intereses `A1` no devengados; ver Invariante 2.8).
- **Partida doble y contrapartida estricta:** si `|delta| >= CREDIT_CARD_BALANCE_TOLERANCE`:
  - **`CASH_TRANSFER` con `delta < 0` (_"Pagué desde mi cuenta"_):** se asienta y clasifica **exactamente igual que un pago normal de tarjeta** (`originModule: 'MANUAL'`, `Dr Pasivo Tarjeta / Cr Caja-Banco`), de modo que descuenta automáticamente en `paymentsRealized`, `nextPaymentDue` y el Flujo de Caja Proyectado (`cashPayments`) sin duplicar egresos.
  - **Resto de contrapartidas** (`CAPITAL_ADJUSTMENT`, `CATEGORY` con dirección estricta `delta > 0 → EXPENSE` / `delta < 0 → INCOME`, o `CASH_TRANSFER` con `delta > 0` _"Adelanto a mi cuenta"_): se registra con `originModule: 'BALANCE_ADJUSTMENT'` y `originEntityId: card.id`, entrando en el ciclo abierto actual (`OPEN`) con `kind: 'BALANCE_ADJUSTMENT'` sin afectar `plannedUsage` ni mostrar badge de diferido.
- **Aislamiento de extractos cerrados y cuotas:** el ajuste entra siempre en el **ciclo abierto actual (`OPEN`)**, jamás modifica extractos ya cerrados ni activa `needsReview` en períodos pasados, y nunca altera el capital de planes de cuotas vigentes (si `targetTotalDebt < futureInstallments`, se muestra aviso no bloqueante y el ciclo abierto refleja saldo a favor).
- **Ownership de sub-ledger preservado:** `POST /api/accounts/:id/adjust-balance` mantiene el bloqueo para cuentas `CREDIT_CARD`; el acceso **`Editar saldo`** desde `/accounts` abre directamente el modal unificado `EditCreditCardModal` respaldado por `PATCH /api/credit-cards/:id`.

### 2.8 Invariante de Separación Estricta: Deuda Real (Libro Diario) vs. Intereses Proyectados (`A1`)

Exactamente igual que en el módulo _Préstamos_, los intereses futuros o estimados de compras en cuotas **que aún no se devengaron** (`interestTransactionId === null`) **JAMÁS forman parte de la Deuda Total contabilizada**:

- **`card.totalDebt` (y `availableCredit` / `utilizationPct`):** representa **100% deuda real del Libro Diario** (capital + cargos/intereses ya devengados al cierre). Garantiza igualdad exacta al guaraní entre **Balance General**, **`/accounts`**, **KPI `Deuda Total`**, **`Editar saldo`** y la línea utilizada reportada por el banco.
- **Proyección de pago al cierre (`totalStatement` / `forecastPayable` del ciclo `OPEN` y Flujo de Caja Proyectado):** es el único lugar donde se incluyen los intereses estimados `A1` aún no cerrados (`unpostedInstallmentInterest`) para proyectar cuánto necesitará pagar el usuario al cierre.
- **Test guardián permanente:** la suite de tests de `credit-cards` debe verificar siempre que `card.totalDebt === saldo real en Libro Diario de liabilityAccountId`, incluso cuando existan planes activos con intereses estimados pendientes de cierre.

---

## 3. Directrices de UX, Diseño Visual y Copy (Cero AI Smell / Cero Slop)

Toda UI nueva o refactorizada debe cumplir `AGENTS.md §3`, [`docs/Manual de Marca y Sistema de Diseño UI.md`](../../Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md) y los criterios de la skill `ux-copy-humanizer`:

- **Fidelidad de diseño:** usar exclusivamente tokens semánticos (`bg-card`, `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`, etc.), `Plus Jakarta Sans`, `font-bold tracking-tight tabular-nums` en importes/KPIs, `<KpiCard />`, `<MoneyInput />`, radios `rounded-xl` / `rounded-lg` / `rounded-full`, touch targets `>= 44px` (`min-h-11`), cero brackets arbitrarios y cero scroll horizontal en móvil.
- **Sin banners redundantes en la Ficha:** no agregar banners promocionales arriba de `/credit-cards/[id]`; toda la gestión de cuotas vive dentro de la **Tab `Cuotas`** existente.
- **Terminología oficial (y copy prohibido):**

| Usar (humano, directo, sin slop)                                                          | Evitar (AI smell, jerga técnica o redundancia)                                                              |
| :---------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| `Deuda total hoy`                                                                         | `Saldo actual / último cierre`, `Deuda actual sin contar cuotas futuras por vencer`                         |
| `Próximo cierre` / `Próximo vencimiento`                                                  | `Día aprox. de cierre` / `Día aprox. de vencimiento` (en alta y en `Editar tarjeta`), `Fecha de referencia` |
| `Una parte de esta deuda está en cuotas`                                                  | `Compras en cuotas vigentes (cada compra se programará automáticamente...)`                                 |
| `Cuotas ya existentes`                                                                    | `Descontar de mi saldo inicial`, `Cargar cuotas previas`                                                    |
| `Nueva compra en cuotas`                                                                  | `Sumar como deuda adicional`, `Compra en cuotas` (ambiguo)                                                  |
| `No, sin interés` / `Sí, con interés`                                                     | Mezclar `Sin interés \| Francés \| Por valor de cuota` en un mismo toggle                                   |
| `Valor de cada cuota` / `Capital pendiente` / `Tasa anual aprox.`                         | `Capital por cuota`, `Interés por cuota`                                                                    |
| `¿Cuándo pagás la próxima cuota?` (cuotas existentes) / `Primera cuota en` (compra nueva) | `Primera cuota` al cargar cuotas ya existentes (confunde con la cuota 1 pagada hace meses)                  |
| `Editar` / `Editar tarjeta` / `Editar saldo`                                              | `Configurar` (en header de tarjeta), `Conciliar`, `Conciliar saldo`                                         |
| Mensajes cortos de 1 línea y sin relleno                                                  | Párrafos largos explicando cómo funciona el sistema o repitiendo títulos                                    |

---

## 4. Mapa de Sub-Specs y Orden de Ejecución

Cada Sub-Spec es **vertical, auto-contenida y desplegable en verde** (`npm run shared:build && npm run validate && npm run format:check` con 0 errores y 0 warnings):

|   #    | Archivo                                                                                                                        | Alcance principal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | ¿Migración BD?  |      Estado      |
| :----: | :----------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------: | :--------------: |
| **01** | [`01-onboarding-4-datos-vencimientos-y-can-delete.md`](./01-onboarding-4-datos-vencimientos-y-can-delete.md)                   | Motor de 2 fechas reales (`resolveCreditCardOnboardingSchedule`), fix definitivo del bug de vencimientos/Forecast en todos los escenarios del calendario, propagación de `timezoneOffset` en `/onboarding`, separación `totalDebt` (Libro Diario puro) vs. intereses proyectados `A1`, `computeCreditCardNextPaymentDue` (Tarjetas, Dashboard, Pagar), fix exacto de `canDelete`, `openingBalanceRemaining`, y formulario compartido `CreditCardOnboardingForm` (usado en `/onboarding` y `NewCreditCardModal`) con los 4 datos del banco.                                                                                                                                                                                                                                                     |     **No**      | `[x] Completada` |
| **02** | [`02-mini-wizard-cuotas-reclasificacion-y-pantalla-detalle.md`](./02-mini-wizard-cuotas-reclasificacion-y-pantalla-detalle.md) | Migración mínima (`installments_count >= 1`), motor puro de cuotas (sin interés, francés directo, francés inverso PV desde valor de cuota, bisección), desglose por resta en alta (`CreditCardOnboardingForm`) con selector explícito **`¿Cuándo pagás la próxima cuota?`** (cero magia oculta), reclasificación atómica multi-moneda fiel a fecha/tasa original (`Cuotas ya existentes`), `UpdateInstallmentPlanUseCase` (`PATCH` con cuotas facturadas 🔒, libertad de mover/saltear meses y capital cerrado con `principalAmount > 0`), `CreditCardInstallmentWizard` (2 pasos), refactor de Tab `Cuotas`, nueva pantalla dedicada `/credit-cards/[id]/installments/[planId]` (con Wizard Helper / Calculadora + tabla editable estilo _Préstamos_) y alineación en `QuickTransactionForm`. | **Sí (mínima)** | `[x] Completada` |
| **03** | [`03-editar-tarjeta-y-saldo-unificado.md`](./03-editar-tarjeta-y-saldo-unificado.md)                                           | Edición unificada en **`Editar`** (`PATCH /api/credit-cards/:id` con `balanceAdjustment` opcional contra saldo real del Libro Diario + **`openCycleDates`** para editar fechas del extracto en curso sin cerrarlo), tratamiento de `CASH_TRANSFER` negativo como pago normal de tarjeta (Forecast + `nextPaymentDue`), aislamiento de `BALANCE_ADJUSTMENT` en `plannedUsage` y `isOverridden`, refactor de `CreditCardConfigModal` → `EditCreditCardModal` con divulgación progresiva (3 contrapartidas estilo _Editar Préstamo_), acción `Editar saldo` en KPI `Deuda Total`, acción `Editar fechas` en extracto abierto, `Fechas del próximo mes` visible y autocompletado en `Cerrar extracto`, y acceso directo desde `/accounts`.                                                         |     **No**      | `[x] Completada` |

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

---

## 6. Checklist Maestro de Verificación (Al Finalizar la Spec 03B)

Además de `npm run shared:build && npm run validate && npm run format:check` en verde (0 errores, 0 warnings), antes de dar por cerrada la Spec 03B se deben corroborar obligatoriamente todos estos escenarios (automatizados + verificación manual en navegador):

### 6.1 Onboarding, Fechas Reales y Vencimientos (Sub-Spec 01)

- [ ] **Alta post-cierre (19/12, cierre 18/01, vencimiento 06/01, deuda `₲ 1.500.000`):** crea extracto `2026-12` (`CLOSED`, vence `06/01`), `nextPaymentDue` muestra `₲ 1.500.000` el `06/01` en Tarjetas, Dashboard (_Próximos Vencimientos_) y `RecordCardPaymentModal`, el Flujo de Caja Proyectado emite `OUTFLOW` en **Enero 2027** (no Febrero), y el Balance General no contamina meses previos.
- [ ] **Alta pre-vencimiento (03/12, cierre 24/12, vencimiento 10/12):** el `OUTFLOW` cae en **Diciembre 2026 (`10/12`)**, no en Enero.
- [ ] **Alta nocturna en `UTC-3` (22:30 hora local, `Próximo cierre = hoy`):** vía `/onboarding` con `timezoneOffset`, no corre la fecha al día siguiente ni auto-cierra el ciclo de hoy.
- [ ] **Pago total del extracto cerrado impago:** al pagar `₲ 1.500.000`, `nextPaymentDue` pasa a `Al día`, desaparece de _Próximos Vencimientos_ del Dashboard y el `OUTFLOW` del mes baja a `0`.
- [ ] **Separación estricta `totalDebt` vs. intereses `A1` (Invariante 2.8):** con un plan con interés estimado sin cerrar, `card.totalDebt` en `/credit-cards`, `/credit-cards/[id]`, `/accounts` y Balance General coinciden al guaraní (sin sumar interés no devengado), mientras el estimado del próximo extracto / Forecast sí proyecta el interés del cierre.
- [ ] **`canDelete` post-onboarding:** una tarjeta recién creada con extracto de apertura auto-cerrado permite eliminarse limpiamente (restaurando `Capital` a `0`); apenas se cierra/edita manualmente un extracto o se agrega un movimiento, `canDelete` pasa a `false`.

### 6.2 Mini-Wizard de Cuotas, Migración y Pantalla de Detalle (Sub-Spec 02)

- [ ] **Migración TypeORM aplicada y reversible:** `npm run migration:run --workspace=backend` aplica el check `installments_count >= 1`; crear/editar un plan preexistente con **1 sola cuota restante** persiste sin errores de PostgreSQL, mientras `principalAmount <= 0` es rechazado.
- [ ] **Desglose por resta en alta con `¿Cuándo pagás la próxima cuota?`:**
  - Con deuda mixta (`₲ 2.500.000` = `₲ 1.000.000` súper + 3 cuotas de `₲ 500.000`) eligiendo `Vence 06/01` → extracto `2026-12` suma exactamente `₲ 1.500.000` (y si tiene interés `A1`, la cuota de `2026-12` queda `absorbedByCatchup = true`), Feb y Mar proyectan `₲ 500.000`, y Pasivo Tarjeta en Ledger = `₲ 2.500.000`.
  - Con 100% deuda en cuotas (`₲ 1.500.000` = 3 × `₲ 500.000`) eligiendo `Vence 06/01` → persiste extracto `2026-12` en `₲ 500.000`, Feb `₲ 500.000`, Mar `₲ 500.000`, y `openingTransactionId = null`.
  - Si `sum(capitalCuotas) > Deuda total hoy`, bloquea con error claro.
- [ ] **Reclasificación `Cuotas ya existentes` multi-moneda (`USD`) y cambio de mes:** reclasificar cuotas semanas después en una tarjeta USD con otro tipo de cambio preserva fecha y tasa del asiento de apertura original ($\Delta \text{Pasivo} \equiv 0$, $\Delta \text{Capital} \equiv 0$ en moneda nativa y base, sin alterar el Balance del mes pasado).
- [ ] **Edición libre en `/credit-cards/[id]/installments/[planId]`:**
  - Cuotas de extractos cerrados aparecen bloqueadas (🔒) y no mutan.
  - Mover cuotas de mes, **saltear un mes** (ej. Feb → Abr), cambiar montos y recalcular con _Wizard Helper_ funciona y actualiza el Forecast inmediatamente.
  - Plan preexistente (`cuota 4/12`, 0 cerradas) tras editar y guardar sigue mostrando `Cuota 10/12` (nunca `10/9`).
  - No permite guardar si la suma de capital pendiente difiere del capital original (ofrece `Cuadrar en última cuota`) ni si alguna cuota tiene capital `0` o apunta a un extracto cerrado.

### 6.3 Edición Unificada de Tarjeta, Saldo y Fechas (Sub-Spec 03)

- [ ] **Edición de solo metadatos o fechas:** editar nombre, límite o **`Próximo cierre` / `Próximo vencimiento`** del extracto en curso no genera ningún asiento contable, **no cierra el extracto**, no bloquea `canDelete`, reubica compras en vivo en la ventana del extracto y actualiza inmediatamente el Flujo de Caja Proyectado.
- [ ] **Acceso a `Editar fechas` desde extracto abierto (`StatementCompactBar`):** abre `EditCreditCardModal` con foco en `Próximo cierre`.
- [ ] **`Fechas del próximo mes (opcional)` en `Cerrar extracto`:** aparece visible por defecto, autocompletado con las fechas proyectadas al mes siguiente; editarlas fija las fechas exactas del ciclo siguiente y no tocarlas mantiene herencia dinámica.
- [ ] **`Editar saldo` desde `/credit-cards/[id]` y desde `/accounts`:**
  - Muestra exactamente el saldo real del Libro Diario (coincide con `/accounts`, sin intereses `A1` no devengados).
  - Bajar deuda con **`CASH_TRANSFER` (_"Pagué desde mi cuenta"_)** se comporta idéntico a un pago normal: descuenta `nextPaymentDue` y el `OUTFLOW` del Forecast sin duplicar egresos.
  - Subir o bajar deuda con `CAPITAL_ADJUSTMENT` o `CATEGORY` asienta `BALANCE_ADJUSTMENT` en el ciclo abierto, sin aparecer como compra en `plannedUsage`, sin mostrar badge `"Pasado al extracto"` en cierre anticipado del mismo día y sin alterar extractos cerrados previos.
  - El endpoint genérico `POST /api/accounts/:id/adjust-balance` sigue bloqueado para tarjetas.
