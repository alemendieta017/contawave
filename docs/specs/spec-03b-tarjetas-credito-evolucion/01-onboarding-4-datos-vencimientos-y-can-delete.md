# Sub-Spec 01: Onboarding Unificado en 4 Datos, Motor de Vencimientos Exactos, `nextPaymentDue` y Fix de `canDelete`

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** Spec 03 (`01`–`03`) completada. **No requiere migración de BD.**  
> **Objetivo de entrega:** Eliminar por completo el bug de corrimiento de vencimientos en el alta de tarjetas y Forecast, corregir `Próximo Vencimiento` en toda la app (Tarjetas, Dashboard y Pagar), corregir `canDelete` post-onboarding y unificar `/onboarding` + `Nueva tarjeta` sobre un único componente compartido (`CreditCardOnboardingForm`) listo para enchufar el Mini-Wizard de cuotas en la Sub-Spec 02.

---

## 1. Cambios en `@sistema-contable/shared`

### 1.1 Extensión de Contratos Zod (`shared/src/credit-cards.ts` y `shared/src/index.ts`)

1. En **`CreateCreditCardRequestSchema`** (`shared/src/credit-cards.ts`):
   - Agregar dos campos opcionales de fecha real (`YYYY-MM-DD`):
     - `nextClosingDate?: string`
     - `nextDueDate?: string`
   - Hacer `defaultClosingDay` y `defaultDueDay` **opcionales** cuando se proveen `nextClosingDate` y `nextDueDate` (y derivarlos automáticamente en `.superRefine` o en `resolveCreditCardOnboardingSchedule` a partir del día de cada fecha), manteniendo validación estricta de que **o bien** vienen `(nextClosingDate, nextDueDate)` **o bien** vienen `(defaultClosingDay, defaultDueDay)` (para 100% retrocompatibilidad con tests existentes de Spec 03).
   - Validación de sanidad en `.superRefine`: si se proveen `nextClosingDate` y `nextDueDate`, verificar que la distancia absoluta entre ambas fechas sea `<= 45` días (evita errores de año como poner 2026 vs 2028) y exigir ambos si viene uno solo.
2. En **`OnboardingCreditCardInputSchema`** (`shared/src/index.ts`):
   - Agregar `nextClosingDate?: string`, `nextDueDate?: string` y `preexistingInstallments?: PreexistingInstallmentInput[]` (opcional, default `[]`, preparando el contrato compartido para la Sub-Spec 02).
   - Hacer `defaultClosingDay` y `defaultDueDay` opcionales cuando se envían `nextClosingDate` y `nextDueDate` (con la misma validación de par completo).
3. En **`CreditCardListItemDto`** (`shared/src/credit-cards.ts`):
   - Agregar `CreditCardNextPaymentDueDto`:
     ```typescript
     export interface CreditCardNextPaymentDueDto {
       period: string;
       label: string;
       closingDate: string;
       dueDate: string;
       amount: number;
       amountBase: number;
       statementTotal: number;
       paidAmount: number;
       minimumPayment: number | null;
       derivedStatus: CreditCardStatementDerivedStatus;
       isOverdue: boolean;
     }
     ```
   - Agregar a `CreditCardListItemDto`:
     - `nextPaymentDue?: CreditCardNextPaymentDueDto | null;`
     - `openingBalanceRemaining?: number;` _(monto nativo actual de `openingTransactionId`, o `0` si no existe — sirve a la Sub-Spec 02 para reclasificación sin duplicar deuda)_.

### 1.2 Motor Puro de Resolución de Ciclo de Alta (`resolveCreditCardOnboardingSchedule`)

Crear función pura exportada en `shared/src/credit-cards.ts`:

```typescript
export interface CreditCardOnboardingScheduleResolution {
  defaultClosingDay: number;
  defaultDueDay: number;
  openingStatementPeriod: string;
  openingStatementClosingDate: string;
  openingStatementDueDate: string;
  shouldPersistClosedOpeningStatement: boolean;
  shouldPersistOpenStatementDates: boolean;
  openCyclePeriod: string;
  openCycleClosingDate: string;
  openCycleDueDate: string;
  requiresOpeningCycleOverride: boolean;
}

export function resolveCreditCardOnboardingSchedule(params: {
  todayIso: string;
  openingDate: string;
  openingBalance: number;
  nextClosingDate?: string;
  nextDueDate?: string;
  defaultClosingDay?: number;
  defaultDueDay?: number;
}): CreditCardOnboardingScheduleResolution;
```

**Reglas deterministas exactas (100% cobertura obligatoria):**

1. **Cuando se reciben `nextClosingDate` y `nextDueDate` (flujo oficial de UI):**
   - `defaultClosingDay = Number(nextClosingDate.slice(8, 10))`
   - `defaultDueDay = Number(nextDueDate.slice(8, 10))`
   - `nextClosingPeriod = nextClosingDate.substring(0, 7)`
   - **Caso A — `openingBalance > 0 && nextDueDate < nextClosingDate` (extracto ya cerrado pendiente de pago):**
     - `closedPeriod = addMonthsToPeriod(nextClosingPeriod, -1)`
     - `[cy, cm] = closedPeriod.split('-').map(Number)`
     - `closedClosingDate = clampDayToMonth(cy, cm, defaultClosingDay)` _(guard defensivo: si `closedClosingDate > nextDueDate`, usar `nextDueDate`)_.
     - `openCycleDates = computeCycleDatesForPeriod(nextClosingPeriod, defaultClosingDay, defaultDueDay)`
     - Retornar:
       - `openingStatementPeriod = closedPeriod`
       - `openingStatementClosingDate = closedClosingDate`
       - `openingStatementDueDate = nextDueDate`
       - `shouldPersistClosedOpeningStatement = true`
       - `shouldPersistOpenStatementDates = false` _(el statement cerrado guarda `nextClosingDate` y `nextDueDate: openCycleDates.dueDate`, que `buildCreditCardCycleWindows` hereda automáticamente al ciclo abierto!)_
       - `openCyclePeriod = nextClosingPeriod`
       - `openCycleClosingDate = nextClosingDate`
       - `openCycleDueDate = openCycleDates.dueDate`
       - `requiresOpeningCycleOverride = openingDate > closedClosingDate`
   - **Caso B1 — `openingBalance > 0 && nextClosingDate <= nextDueDate && todayIso > nextClosingDate` (usuario ingresó fecha de cierre ya pasada):**
     - `nextOpenPeriod = addMonthsToPeriod(nextClosingPeriod, 1)`
     - `nextOpenDates = computeCycleDatesForPeriod(nextOpenPeriod, defaultClosingDay, defaultDueDay)`
     - Retornar:
       - `openingStatementPeriod = nextClosingPeriod`
       - `openingStatementClosingDate = nextClosingDate`
       - `openingStatementDueDate = nextDueDate`
       - `shouldPersistClosedOpeningStatement = true`
       - `shouldPersistOpenStatementDates = false`
       - `openCyclePeriod = nextOpenPeriod`
       - `openCycleClosingDate = nextOpenDates.closingDate`
       - `openCycleDueDate = nextOpenDates.dueDate`
       - `requiresOpeningCycleOverride = openingDate > nextClosingDate`
   - **Caso B2 — Ciclo en curso (`nextClosingDate <= nextDueDate && todayIso <= nextClosingDate`) o `openingBalance === 0`:**
     - `effectiveOpenDue = nextDueDate < nextClosingDate ? computeCycleDatesForPeriod(nextClosingPeriod, defaultClosingDay, defaultDueDay).dueDate : nextDueDate`
     - Retornar:
       - `openingStatementPeriod = nextClosingPeriod`
       - `openingStatementClosingDate = nextClosingDate`
       - `openingStatementDueDate = effectiveOpenDue`
       - `shouldPersistClosedOpeningStatement = false`
       - `shouldPersistOpenStatementDates = true` _(persiste fila con `closedAt: null`, `closingDate: nextClosingDate`, `dueDate: effectiveOpenDue` para fijar exacto el primer ciclo sin marcarlo cerrado)_
       - `openCyclePeriod = nextClosingPeriod`
       - `openCycleClosingDate = nextClosingDate`
       - `openCycleDueDate = effectiveOpenDue`
       - `requiresOpeningCycleOverride = openingDate > nextClosingDate`
2. **Fallback legacy (solo cuando la API recibe `defaultClosingDay`/`defaultDueDay` sin `nextClosingDate`/`nextDueDate`):**
   - Calcular `rawMonth = openingDate.substring(0, 7)` y `rawDates = computeCycleDatesForPeriod(rawMonth, defaultClosingDay, defaultDueDay)`.
   - `openPeriod = openingDate <= rawDates.closingDate ? rawMonth : addMonthsToPeriod(rawMonth, 1)`.
   - `lastClosedPeriod = addMonthsToPeriod(openPeriod, -1)`.
   - `lastClosedDates = computeCycleDatesForPeriod(lastClosedPeriod, defaultClosingDay, defaultDueDay)`.
   - Si `openingBalance > 0 && openingDate <= lastClosedDates.dueDate`: resolver como extracto cerrado `lastClosedPeriod` (`shouldPersistClosedOpeningStatement = true`, `requiresOpeningCycleOverride = openingDate > lastClosedDates.closingDate`).
   - En caso contrario: resolver sobre `openPeriod` (`shouldPersistClosedOpeningStatement = todayIso > openDates.closingDate`).

#### Tabla de Verificación de Escenarios Críticos (MUST PASS en tests)

| Escenario                                         |  `todayIso`  | `nextClosingDate` | `nextDueDate` | `openingBalance` |    Extracto de apertura     | Estado extracto |         Mes de pago en Forecast         |
| :------------------------------------------------ | :----------: | :---------------: | :-----------: | :--------------: | :-------------------------: | :-------------: | :-------------------------------------: |
| **1. Caso reportado (19 Dic)**                    | `2026-12-19` |   `2027-01-18`    | `2027-01-06`  |   `1.500.000`    | `2026-12` (`18/12 → 06/01`) |    `CLOSED`     |      **Enero 2027 (`2027-01-06`)**      |
| **2. Inicio de mes antes de vencer (03 Dic)**     | `2026-12-03` |   `2026-12-24`    | `2026-12-10`  |   `1.500.000`    | `2026-11` (`24/11 → 10/12`) |    `CLOSED`     |    **Diciembre 2026 (`2026-12-10`)**    |
| **3. Aún no cerró (12 Dic)**                      | `2026-12-12` |   `2026-12-18`    | `2027-01-06`  |   `1.500.000`    | `2026-12` (`18/12 → 06/01`) |     `OPEN`      |      **Enero 2027 (`2027-01-06`)**      |
| **4. Ya pagó dic, solo consumos nuevos (19 Dic)** | `2026-12-19` |   `2027-01-18`    | `2027-02-06`  |    `400.000`     | `2027-01` (`18/01 → 06/02`) |     `OPEN`      |     **Febrero 2027 (`2027-02-06`)**     |
| **5. Mismo mes cierre/vencimiento (10 Dic)**      | `2026-12-10` |   `2027-01-05`    | `2026-12-20`  |   `1.000.000`    | `2026-12` (`05/12 → 20/12`) |    `CLOSED`     |    **Diciembre 2026 (`2026-12-20`)**    |
| **6. Usuario puso cierre pasado (19 Dic)**        | `2026-12-19` |   `2026-12-18`    | `2027-01-06`  |   `1.500.000`    | `2026-12` (`18/12 → 06/01`) |    `CLOSED`     |      **Enero 2027 (`2027-01-06`)**      |
| **7. Sin deuda (`₲ 0`)**                          | `2026-12-19` |   `2027-01-18`    | `2027-01-06`  |       `0`        | `2027-01` (`18/01 → 06/02`) |     `OPEN`      | `₲ 0` (no crea `2026-12` cerrado vacío) |

### 1.3 Fix `isOverridden` para `OPENING_BALANCE`, Separación `totalDebt` (Libro Diario Puro) y Motor `computeCreditCardNextPaymentDue`

1. En `computeCreditCardStatementChain` (`shared/src/credit-cards.ts`):
   - Cambiar `const isOverridden = effectivePeriod !== naturalPeriod;` a:
     ```typescript
     const isOverridden = mv.kind !== 'OPENING_BALANCE' && effectivePeriod !== naturalPeriod;
     ```
   - Mantiene la ubicación del movimiento en `effectivePeriod` (respetando `cycleOverrides`), pero evita sumar `deferredOutByPeriod` y evita mostrar el tag visual `"Pasado al extracto"` en la fila `Saldo inicial`.
   - **Separación estricta de `totalDebt` vs. intereses `A1` no devengados (Invariante 2.8):**
     - Calcular `unpostedInstallmentInterest` primero y descontarlo de `totalDebt`:
       ```typescript
       const totalDebt = roundCreditCardMoney(
         totalStatement - unpostedInstallmentInterest + futureInstallments,
         decimalPlaces,
       );
       ```
     - De esta manera, `totalDebt` (y por consecuencia `availableCredit` y `utilizationPct`) refleja **exactamente el saldo contable real del Libro Diario** (capital + cargos/intereses ya devengados al cierre), nunca inflado por intereses estimados de cuotas que todavía no cerraron.
     - `totalStatement` y `forecastPayable` continúan proyectando el interés estimado `A1` del ciclo en curso para el Flujo de Caja Proyectado y el estimado a pagar al cierre.
2. Crear función pura `computeCreditCardNextPaymentDue({ cycles, todayIso, decimalPlaces, rateToBase }): CreditCardNextPaymentDueDto | null`:
   - Localizar `openIdx = cycles.findIndex((c) => c.derivedStatus === 'OPEN')` (si es `-1`, usar `cycles.length - 1`).
   - `currentOpenCycle = cycles[openIdx]`, `prevCycle = openIdx > 0 ? cycles[openIdx - 1] : null`.
   - Si `prevCycle && prevCycle.forecastPayable > CREDIT_CARD_BALANCE_TOLERANCE && currentOpenCycle`:
     - `paidTowardPrev = roundCreditCardMoney(Math.abs(Math.min(0, currentOpenCycle.paymentsRealized)), decimalPlaces)`
     - `remainingPrev = roundCreditCardMoney(Math.max(0, prevCycle.forecastPayable - paidTowardPrev), decimalPlaces)`
     - Si `remainingPrev > CREDIT_CARD_BALANCE_TOLERANCE`: retornar `prevCycle` con `amount = remainingPrev`, `statementTotal = prevCycle.forecastPayable`, `paidAmount = Math.min(prevCycle.forecastPayable, paidTowardPrev)`, `isOverdue = prevCycle.dueDate < todayIso`.
   - Si no, y `currentOpenCycle.forecastPayable > CREDIT_CARD_BALANCE_TOLERANCE`: retornar `currentOpenCycle` con `amount = currentOpenCycle.forecastPayable`, `paidAmount = 0`, `isOverdue = currentOpenCycle.dueDate < todayIso`.
   - Si no, retornar `null`.
3. Actualizar `computeCreditCardsPortfolioKpis`: usar `card.nextPaymentDue` cuando está definido (`!== undefined`), con fallback a `card.activeStatement` solo si `undefined` (compatibilidad con fixtures de tests antiguos).

---

## 2. Cambios en Backend (`credit-cards`, `onboarding`, `dashboard`)

### 2.1 `CreateCreditCardUseCase` (`backend/src/credit-cards/application/create-credit-card.use-case.ts`)

1. Resolver la programación inicial vía `resolveCreditCardOnboardingSchedule(...)` pasando `todayIso`, `openingDate = parsed.openingDate || todayIso`, `openingBalance`, `nextClosingDate`, `nextDueDate`, `defaultClosingDay`, `defaultDueDay`.
2. Persistir `card` usando `schedule.defaultClosingDay` y `schedule.defaultDueDay`.
3. Tratar la tarjeta como existente si `openingBalance > 0 || preexisting.length > 0 || parsed.openingMode === 'EXISTING'` (aunque desde la nueva UI `openingMode` ya no se elige por switch; se deriva automáticamente según haya saldo o cuotas).
4. Si `openingBalance > 0`:
   - Registrar asiento de apertura en `accountingDate: openingDate` (`originModule: 'CREDIT_CARD'`, `originEntityId: card.id`).
   - Si `schedule.requiresOpeningCycleOverride` es `true`: guardar `cycleOverride` (`creditCardId: card.id`, `transactionId: openingTx.id`, `targetStatementPeriod: schedule.openingStatementPeriod`).
5. Persistencia del statement inicial:
   - Si `schedule.shouldPersistClosedOpeningStatement`: guardar `credit_card_statements` en `schedule.openingStatementPeriod` con `closingDate = schedule.openingStatementClosingDate`, `dueDate = schedule.openingStatementDueDate`, `nextClosingDate = schedule.openCycleClosingDate`, `nextDueDate = schedule.openCycleDueDate`, `closedAt = new Date()`, `lastClosedTotal = openingBalance`.
   - Si no, y `schedule.shouldPersistOpenStatementDates` (porque se enviaron `nextClosingDate`/`nextDueDate`): guardar `credit_card_statements` en `schedule.openCyclePeriod` con `closingDate = schedule.openCycleClosingDate`, `dueDate = schedule.openCycleDueDate`, `closedAt = null`, `lastClosedTotal = null`.
6. Para cualquier `preexistingInstallments` recibido por API (compatibilidad hasta Sub-Spec 02): respetar `item.firstStatementPeriod` cuando viene explícito (pudiendo ser tanto `schedule.openingStatementPeriod` si esa cuota ya entró en el extracto cerrado impago como `schedule.openCyclePeriod` o posterior), con fallback determinista a `schedule.openCyclePeriod` si se omite.

### 2.2 `credit-card-mapper.ts` (`backend/src/credit-cards/application/credit-card-mapper.ts`)

1. Calcular `nextPaymentDue = computeCreditCardNextPaymentDue({ cycles, todayIso, decimalPlaces, rateToBase })` e incluirlo en `cardDto`.
2. Calcular `openingBalanceRemaining` sumando el neto `CREDIT - DEBIT` en moneda nativa de `card.openingTransactionId` dentro de `transactionsById` (o `0` si `openingTransactionId === null`) e incluirlo en `cardDto`.
3. Corregir `canDelete`:
   - Mapear `createdAt?: Date` y `updatedAt?: Date` en `CreditCardStatement` (`backend/src/credit-cards/domain/credit-card.model.ts`) y en `CreditCardMapper.statementToDomain` (`backend/src/credit-cards/infrastructure/persistence/mappers/credit-card.mapper.ts`).
   - En `CloseOrAdjustStatementUseCase`: al guardar un cierre o ajuste manual de extracto, actualizar `statement.closedAt = new Date()` (de modo que cualquier edición manual actualice `updatedAt` y `closedAt`).
   - Reemplazar `const hasClosedStatements = statements.some((s) => s.closedAt !== null);` por `hasUserClosedStatements` excluyendo únicamente el statement de apertura intacto (`isUntouchedOnboardingStatement`):
     - `s.closedAt !== null`
     - Sin `closingChargesTransactionId`, sin `closingChargesJson` no vacío, sin `balanceAdjustmentTransactionId`, sin `balanceAdjustmentMetaJson`, sin `minimumPayment`, sin `closedByCatchup`, sin `needsReview`.
     - `s.statementPeriod === openingPeriod` (obtenido desde `cycleOverridesMap.get(card.openingTransactionId)` o `windows[0]?.period`).
     - La tarjeta posee `openingTransactionId` o planes `isPreexisting`.
     - El statement no fue re-guardado tras su creación inicial: si existen `s.createdAt` y `s.updatedAt`, `Math.abs(s.updatedAt.getTime() - s.createdAt.getTime()) <= 2_000` ms, y si existe `card.createdAt`, `Math.abs(s.closedAt.getTime() - card.createdAt.getTime()) <= 10_000` ms.

### 2.3 `OnboardingController` y `CompleteOnboardingUseCase` (`backend/src/onboarding/`)

- Aceptar `timezoneOffset` (query param opcional en `POST /api/v1/onboarding/complete`, enviado desde el frontend vía `new Date().getTimezoneOffset()`) y propagarlo a `CompleteOnboardingUseCase.execute(userId, dto, timezoneOffset)`.
- Usar `resolveTodayIso(timezoneOffset)` en lugar de `new Date().toISOString().substring(0, 10)` para calcular `today` (evita corrimientos de fecha en zonas `UTC-3`/`UTC-4` entre 21:00 y 23:59 hora local que dispararían falsamente la Rama B1).
- Pasar `nextClosingDate`, `nextDueDate`, `defaultClosingDay`, `defaultDueDay`, `preexistingInstallments` y `timezoneOffset` a `this.createCreditCardUseCase.createCard(...)`.
- Determinar `openingMode = normalizedOpeningBalance > 0 ? 'EXISTING' : 'NEW'` (sin romper compatibilidad si llegan solo días o si llegan las 2 fechas reales).

### 2.4 `GetDashboardSummaryUseCase` (`backend/src/dashboard/application/get-dashboard-summary.use-case.ts`)

- En `buildUpcomingObligations`: leer `card.nextPaymentDue` cuando está definido (`!== undefined`):
  - Si `card.nextPaymentDue === null`, omitir la tarjeta (está al día, no tiene pago exigible!).
  - Si `card.nextPaymentDue` existe, usar `due.dueDate`, `due.period`, `due.label` y `due.amount` (respetando el filtro `daysUntilDue <= 30`).
  - Mantener fallback a `card.activeStatement` solo si `card.nextPaymentDue === undefined` (tests legacy).

---

## 3. Cambios en Frontend (UI Limpia, DRY, Cero AI Smell)

### 3.1 Nuevo Componente Compartido: `CreditCardOnboardingForm.tsx`

Ubicación: `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx`.

- **Reutilizado al 100% en:**
  1. `NewCreditCardModal.tsx` (`/credit-cards`), con selector de moneda visible.
  2. `StepCreditCards.tsx` (`/onboarding`), usando la moneda base seleccionada en el Paso 1 (sin selector de moneda por tarjeta, soportando N tarjetas en el paso).
- **Campos exactos (sin fricción ni slop):**
  - `Nombre de la tarjeta`
  - `Moneda` _(solo si `showCurrencySelect === true`)_
  - Grilla 2×2 de los **4 datos del banco**:
    1. `Línea de crédito (opcional)` (`<MoneyInput />`)
    2. `Deuda total hoy` (`<MoneyInput />`, default vacío = `0`)
    3. `Próximo cierre` (`<input type="date" />`, pre-sugerido con el próximo día 20 o vacío/editable con validación obligatoria)
    4. `Próximo vencimiento` (`<input type="date" />`, obligatorio)
  - **Eliminado definitivamente de la UI:**
    - Switch `Nueva (saldo 0)` / `Ya la vengo usando`.
    - Campo `Fecha de referencia`.
    - Los 3 cuadritos de origen contable (`CreditCardOriginTiles` deja de usarse en el alta — siempre se registra contra `CAPITAL_ADJUSTMENT` / Saldo inicial; `CreditCardOriginTiles` se conserva únicamente para `StatementCloseWorkspace`).
    - Los campos `Día aprox. de cierre` y `Día aprox. de vencimiento` (el alta usa únicamente las 2 fechas reales `Próximo cierre` y `Próximo vencimiento`, con una referencia discreta de que los meses lejanos se proyectan aproximadamente a partir de esos días).
  - **Línea sutil de estado (1 línea corta, sin cajas ni banners ruidosos):**
    - Cuando las fechas son válidas, calcula `resolveCreditCardOnboardingSchedule` y muestra una línea discreta al pie: ej. `Extracto cerrado vence 06/01/2027` o `Ciclo en curso · vence 06/01/2027` o `Sin deuda · Próximo cierre 18/01/2027`.
  - **Punto de extensión limpio para Sub-Spec 02:** prop opcional `renderInstallmentsSection?: (...) => React.ReactNode` (o slot integrado en Sub-Spec 02) para enchufar el check `Una parte de esta deuda está en cuotas` sin duplicar código entre `/onboarding` y `Nueva tarjeta`.

### 3.2 Consumidores de `nextPaymentDue`

1. **`frontend/src/app/credit-cards/page.tsx`:**
   - KPI _Próximo Vencimiento_ ya lee `kpis.nextDue` (automáticamente corregido desde `computeCreditCardsPortfolioKpis`).
   - En cada card de tarjeta: cuando `card.nextPaymentDue` existe y difiere de `card.activeStatement.period`, mostrar claramente el próximo vencimiento real (`Vence DD/MM/YYYY · ₲ X por pagar`) sin ocultar la deuda del extracto cerrado.
2. **`frontend/src/app/credit-cards/[id]/page.tsx`:**
   - KPI _Próximo Vencimiento_: leer `card.nextPaymentDue` (valor = `due.amount`, pie = `${due.label} · Vence ${formatCardDateShort(due.dueDate)}`, con nota `Ya pagado ₲ Y` si `due.paidAmount > 0`; y si `nextPaymentDue === null`, mostrar `₲ 0` / `Al día`).
3. **`frontend/src/components/credit-cards/RecordCardPaymentModal.tsx`:**
   - Precargar `amount` con `card.nextPaymentDue?.amount` (si existe y `> 0`) en vez de `card.activeStatement.forecastPayable`.
   - Chip rápido principal: si `due.paidAmount > 0` → `Restante ${due.label} (...)`; si no → `Extracto ${due.label} (...)`. Chip mínimo usando `due.minimumPayment ?? card.activeStatement.minimumPayment`.

---

## 4. Tests Obligatorios y Definition of Done

1. **`backend/test/credit-cards/domain/credit-card-calculator.spec.ts`:**
   - Suite completa para `resolveCreditCardOnboardingSchedule` cubriendo los **7 escenarios de la tabla de la Sección 1.2** (en especial `19/12 → 06/01`, `03/12 → 10/12`, `12/12 → 06/01`, `10/12` mismo mes `→ 20/12` y `0` deuda).
   - Suite completa para `computeCreditCardNextPaymentDue`: extracto cerrado impago, pago parcial reduciendo `remainingPrev`, pago total avanzando al ciclo `OPEN`, extracto vencido (`isOverdue: true`), saldo 0 (`null`) y saldo a favor (`null`).
   - Verificar `isOverridden === false` en `OPENING_BALANCE` aun con `cycleOverride`.
2. **`backend/test/credit-cards/application/create-credit-card.use-case.spec.ts` y `credit-card-cash-flow.adapter.spec.ts`:**
   - Alta E2E en memoria con el escenario exacto `today = 2026-12-19`, `nextClosingDate = '2027-01-18'`, `nextDueDate = '2027-01-06'`, `openingBalance = 1500000`:
     - Balance General / Ledger solo tiene asiento en `2026-12-19` (no contamina noviembre ni antes).
     - `2026-12` queda `CLOSED` con `dueDate = '2027-01-06'`.
     - `card.nextPaymentDue` apunta a `2026-12` (`2027-01-06`, `1500000`).
     - `CreditCardCashFlowAdapter` emite el `OUTFLOW` en **`2027-01`** (`2027-01-06`), **NO** en febrero.
     - Al pagar `1500000` el `2027-01-04` (evaluando con `referenceDate = '2027-01-04'`), el `OUTFLOW` baja a `0` y `nextPaymentDue` pasa a `null`.
   - Escenario `today = 2026-12-03`, `nextClosingDate = '2026-12-24'`, `nextDueDate = '2026-12-10'`, `openingBalance = 1500000` → `OUTFLOW` en **`2026-12`** (`2026-12-10`), **NO** en enero.
3. **`backend/test/credit-cards/application/delete-credit-card.use-case.spec.ts` y `credit-card-mapper.spec.ts`:**
   - **Test guardián de Invariante 2.8 (OBLIGATORIO):** crear tarjeta con plan de cuotas **con interés estimado `A1`** (`interestTransactionId === null`) en el ciclo abierto y verificar que **`card.totalDebt` iguala exactamente al saldo real de `liabilityAccountId` en el Libro Diario** (sin sumar el interés no devengado), mientras `selectedCycle.totalStatement` / `forecastPayable` sí proyectan el interés estimado del cierre.
   - Tarjeta recién creada con extracto de apertura auto-cerrado tiene `canDelete === true` y se elimina limpiamente restaurando `Capital` a `0`.
   - Apenas se edita/cierra manualmente un extracto o se agrega un movimiento, `canDelete` pasa a `false`.
4. **`backend/test/dashboard/` y `backend/test/onboarding/`:**
   - `GetDashboardSummaryUseCase`: tarjeta con extracto cerrado impago a 18 días aparece en _Próximos Vencimientos_ con monto exacto; desaparece al pagarse completo.
   - `CompleteOnboardingUseCase`: acepta `nextClosingDate`, `nextDueDate` y `timezoneOffset` (probando escenario nocturno `UTC-3` a las 22:30 hora local) y crea tarjeta sin corrimiento de mes ni falso auto-cierre.
5. **Frontend (`CreditCardsUI.test.tsx`, `OnboardingWizard.test.tsx`):**
   - `NewCreditCardModal` y `StepCreditCards` renderizan el formulario compartido de 4 datos (sin `Fecha de referencia`, sin switch Nueva/Existente, sin 3 cuadritos) y envían `nextClosingDate`/`nextDueDate`.
   - `CreditCardDetailPage` y `RecordCardPaymentModal` muestran y precargan `nextPaymentDue`.
6. **Quality Gates obligatorios:**
   ```bash
   npm run shared:build && npm run validate && npm run format:check
   ```
