# Spec 03E: Tarjetas de Crédito Autónomas — Cierre por Calendario, Auto-asiento JIT de Intereses y Simplificación Radical

> **Estado:** Lista para implementación  
> **Specs que reemplaza / evoluciona:** Reemplaza la ceremonia de cierre obligatorio, `PENDING_CLOSE`, `CLOSED_BY_CATCHUP` (`catch-up`), modo secuencial (`Cerrar mes a mes`), Decaimiento / Anulación / Deshacer terminación de [`spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) y la heurística temporal `isUntouchedOnboardingStatement` (2s/10s) de [`spec-03b-tarjetas-credito-evolucion/01-onboarding-4-datos-vencimientos-y-can-delete.md`](./spec-03b-tarjetas-credito-evolucion/01-onboarding-4-datos-vencimientos-y-can-delete.md). Construye directamente sobre `develop` **post-Spec 03D**.  
> **Base objetivo:** `develop` (post-Spec 027 + Spec 03C + Spec 03D).  
> **¿Requiere migración de BD?** **Sí** — migración TypeORM reversible (`1787200000000-SimplifyCreditCardsAutonomousLifecycle.ts`).

---

## 1. Visión de Producto y Propósito

ContaWave opera sobre **dos universos contables bien separados**:

1. **Pasado hasta este instante (`<= hoy`) → Libro Diario (Realidad):** todo lo que ya ocurrió vive en el Libro Diario y recalcula balances en cascada.
2. **Futuro (`> hoy`) → Caja Proyectada (Proyección):** cuotas futuras y planes de pago alimentan el Rolling Forecast / Cash Flow **sin pre-crear jamás asientos futuros en el Libro Diario**.

Hasta Spec 03D, el módulo de tarjetas aún arrastraba 4 fuentes de sobreingeniería que abrumaban al usuario y al mantenimiento:

1. **Ceremonia obligatoria de cierre (`PENDING_CLOSE`, `catch-up`, `CLOSED_BY_CATCHUP`, "Cerrar mes a mes"):**
   - Si el usuario pasaba 4 meses sin entrar a la app, le aparecían banners amarillos persiguiéndolo para cerrar meses viejos, y los intereses de sus compras en cuotas con interés quedaban congelados sin entrar al Libro Diario hasta que apretara un botón.
2. **Pantalla de cierre monolítica (`StatementCloseWorkspace`, 1.628 líneas):**
   - Intentaba hacer 10 tareas a la vez (alta/edición inline de movimientos, diferir consumos, editar intereses A1, catch-up, modo secuencial, fechas, cargos y ajuste de saldo).
3. **Tres flujos pesados de terminación de cuotas (Decaimiento + Anulación + "Deshacer" con `terminationSnapshotJson`):**
   - 3 casos de uso, 2 modales complejos y snapshots JSONB de restauración para resolver algo simple: frenar cuotas futuras de un plan.
4. **Heurística frágil de 2s/10s (`isUntouchedOnboardingStatement`) y bloqueo por "extracto cerrado":**
   - Impedía borrar una tarjeta recién creada si no pasaba una heurística de timestamps en milisegundos.

**Objetivo de Spec 03E:** hacer que la tarjeta de crédito **funcione sola a lo largo del tiempo** — los resúmenes cierran por calendario, los intereses de cuotas vencidas (`closingDate <= hoy`) entran solos al Libro Diario vía ejecución **Just-In-Time por usuario** (sin depender de cronjobs), y el usuario solo "corrige el rumbo" cuando quiere (editar un asiento libremente, ajustar fechas/cargos/saldo del resumen o cancelar cuotas pendientes).

---

## 2. Invariantes Contables, de Dominio y de Arquitectura (Innegociables)

1. **Frontera estricta Pasado/Hoy vs. Futuro (`todayIso`):**
   - **Jamás** se escriben asientos futuros (`accountingDate > todayIso`) en el Libro Diario desde el motor de tarjetas.
   - Toda cuota programada con interés (`interestAmount > 0`, `status = 'SCHEDULED'`, `interestPostingState = 'PENDING'`) cuya fecha de cierre haya llegado o pasado (`closingDate <= todayIso`) se asienta automáticamente en el Libro Diario con `accountingDate = closingDate`, pasando a `interestPostingState = 'POSTED'`.
2. **Sin dependencia de cronjobs — Motor Just-In-Time (JIT) escalable por `userId`:**
   - La materialización de intereses vencidos se dispara al vuelo **acotada al `userId` autenticado** mediante un interceptor global liviano registrado en `CreditCardsModule` (`APP_INTERCEPTOR`), **sin crear dependencias circulares** con `LedgerModule`, `AccountsModule`, `DashboardModule` ni `ReportsModule`.
   - **Fast-path (< 1ms):** una consulta con índice parcial (`WHERE interest_posting_state = 'PENDING' AND status = 'SCHEDULED'`) verifica si el usuario tiene al menos una cuota pendiente con interés; si devuelve `0` filas, retorna de inmediato sin abrir transacción de escritura ni locks.
   - **Concurrencia segura multi-pestaña y multi-réplica:** solo cuando hay candidatas `PENDING`, abre transacción `SERIALIZABLE` y toma `pg_advisory_xact_lock(hashtext('cc_due_interest_' || $1))` por usuario antes de re-consultar y postear. Garantiza **como máximo 1 asiento por cuota** y consistencia inmediata para peticiones paralelas (`/dashboard`, `/accounts`, `/credit-cards`).
3. **Libertad total en el Libro Diario para intereses ya asentados (cero doble imputación):**
   - Los asientos de interés materializados nacen con `originModule: 'MANUAL'` y `originEntityId: null`, y `credit_card_installments.interest_transaction_id` se remueve de `TypeOrmLedgerRepository.hasSubledgerLink`.
   - El usuario puede editarles el monto, cambiarles la fecha, moverlos al próximo resumen (`cycle-override`) o **borrarlos** desde `/transactions` o desde la ficha de la tarjeta.
   - Como la cuota queda marcada `interestPostingState = 'POSTED'` para siempre, borrar o editar su asiento **nunca** provoca que el motor JIT vuelva a recrearlo.
   - **Cero doble conteo en extractos y Cash Flow:**
     - Mientras está `PENDING`: aparece solo como interés proyectado (`INSTALLMENT_INTEREST`, `interestPosted: false`), no suma en `totalDebt` real (`unpostedInstallmentInterest` lo excluye) y sí suma en Cash Flow / proyección futura.
     - Una vez `POSTED`: **deja** de emitirse como fila sintética y **deja** de excluirse de `ledgerMovements`; fluye vivo desde el Libro Diario (conservando `kind: 'INSTALLMENT_INTEREST'` cuando su `transactionId` está en `postedInterestTxIds`, para seguir sumando bajo `financialCharges` con monto y fecha 100% reales del Diario).
     - En **Flujo de Caja Proyectado (Cash Flow)**, la salida de caja sigue desapareciendo exactamente cuando se registra el **pago real desde Caja/Banco** (sin duplicación).
4. **Cierre automático por calendario (extractos sin ceremonia):**
   - `credit_card_statements` deja de modelar una máquina de estados de cierre (`closed_at` y `closed_by_catchup` se eliminan). Pasa a ser exclusivamente un registro opcional de personalización/ajuste por período (fechas reales de cierre/vencimiento, pago mínimo, cargos bancarios y ajuste de saldo).
   - Estados derivados finales: únicamente **`OPEN`** (`todayIso <= closingDate`), **`CLOSED`** (`todayIso > closingDate && hasActivityOrBalance`) e **`INACTIVE`** (`todayIso > closingDate && !hasActivityOrBalance`).
   - `activeStatement` apunta siempre a `currentOpenCycle` (nunca redirige a meses pasados ni muestra alertas de cierres pendientes).
   - El resumen anterior cerrado e impago sigue resolviéndose limpiamente en `nextPaymentDue` (KPI "Próximo Vencimiento" y Dashboard).
5. **Onboarding sin duplicación de intereses:**
   - En `CreateCreditCardUseCase` ("Ya la vengo usando") y `CreateInstallmentPlanUseCase` (`reclassifyFromOpeningBalance`), si una cuota preexistente cae en el período de apertura ya cerrado por calendario (`openingStatementClosingDate < todayIso`), se guarda con `interestPostingState = 'SKIPPED'` (su interés ya venía incluido en la deuda inicial informada por el banco). Las cuotas de cierres posteriores se guardan como `'PENDING'` (si `interestAmount > 0`) o `'SKIPPED'` (si `interestAmount === 0`).
6. **Invariante contable en terminación de cuotas (`totalDebt === saldo real en Libro Diario`):**
   - La acción unificada **"Cancelar cuotas pendientes"** mantiene siempre `sum(cuotas facturadas) + sum(cuotas futuras) + acceleratedCapital - refundedCapital === totalCapital`.
   - Modo **`REFUND`** (devolución/cancelación del comercio): cancela cuotas futuras (`status = 'CANCELLED'`, `interestPostingState = 'SKIPPED'`) y asienta el crédito real en el Libro Diario (`Débito Tarjeta / Crédito Categoría`) por el capital pendiente (`futureCapital`) o por el total (`totalCapital` si `includeBilledCapital = true`).
   - Modo **`ACCELERATE`** (adelantar al resumen actual): cancela cuotas futuras (`status = 'CANCELLED'`, `interestPostingState = 'SKIPPED'`), mueve `futureCapital` al resumen actual (`acceleratedCapitalAmount`) y permite registrar opcionalmente una comisión bancaria (`feeAmount > 0`).
7. **Regla única y transparente para Eliminar vs. Archivar tarjeta (igual que cuentas bancarias):**
   - Se elimina `isUntouchedOnboardingStatement` (la heurística de 2s/10s) y el bloqueo por "extracto cerrado".
   - Una tarjeta se puede **Eliminar** si y solo si **no tiene compras nuevas, pagos, reintegros ni cargos/ajustes posteriores al alta** (`nonPreexistingPlansCount === 0 && additionalMovementsCount === 0`), donde `allowedTxIds` incluye únicamente `openingTransactionId`, `purchaseTransactionId` de planes preexistentes y cualquier `interestTransactionId` auto-asentado perteneciente a esos planes preexistentes. Al eliminar, `DeleteCreditCardUseCase` borra limpiamente todos esos asientos de alta.
   - Si ya tiene movimientos reales de uso (compras o pagos desde banco), **no se elimina** para proteger el historial bancario y de gastos: el usuario la **Archiva** cuando su deuda sea `0`.
8. **Elementos que se preservan intactos:**
   - **Reclasificación desde saldo inicial** (`reclassifyFromOpeningBalance`, ahora simplificada sin `isUntouchedOnboardingStatement` ni `absorbedByCatchup`).
   - **"Pasar al próximo extracto"** (`CreditCardTransactionCycleOverride` / `PUT :id/transactions/:txId/cycle-override`).
   - **Planificación de Pagos (12 meses)** y **Rolling Forecast / Cash Flow**.

---

## 3. Esquema de Base de Datos y Migración TypeORM

### 3.1 Nueva Migración Reversible

Crear `backend/src/shared/infrastructure/database/migrations/1787200000000-SimplifyCreditCardsAutonomousLifecycle.ts`:

- **`up(queryRunner)`:**
  1. **`credit_card_installments`:**
     ```sql
     ALTER TABLE "credit_card_installments"
       ADD COLUMN IF NOT EXISTS "interest_posting_state" character varying(10) NOT NULL DEFAULT 'PENDING';

     UPDATE "credit_card_installments"
     SET "interest_posting_state" = CASE
       WHEN "interest_transaction_id" IS NOT NULL THEN 'POSTED'
       WHEN "absorbed_by_catchup" = true OR "interest_amount" <= 0 OR "status" <> 'SCHEDULED' THEN 'SKIPPED'
       ELSE 'PENDING'
     END;

     UPDATE "credit_card_installments"
     SET "status" = 'CANCELLED'
     WHERE "status" = 'ACCELERATED';

     ALTER TABLE "credit_card_installments"
       DROP CONSTRAINT IF EXISTS "CHK_cc_installments_status",
       ADD CONSTRAINT "CHK_cc_installments_status" CHECK ("status" IN ('SCHEDULED', 'CANCELLED')),
       DROP CONSTRAINT IF EXISTS "CHK_cc_installments_interest_posting_state",
       ADD CONSTRAINT "CHK_cc_installments_interest_posting_state" CHECK ("interest_posting_state" IN ('PENDING', 'POSTED', 'SKIPPED')),
       DROP COLUMN IF EXISTS "absorbed_by_catchup";

     CREATE INDEX IF NOT EXISTS "IDX_cc_installments_pending_interest"
       ON "credit_card_installments" ("plan_id", "target_statement_period")
       WHERE "interest_posting_state" = 'PENDING' AND "status" = 'SCHEDULED';
     ```
  2. **`credit_card_installment_plans`:**
     ```sql
     UPDATE "credit_card_installment_plans"
     SET "status" = 'FINISHED'
     WHERE "status" IN ('DECAYED', 'REFUNDED');

     ALTER TABLE "credit_card_installment_plans"
       DROP CONSTRAINT IF EXISTS "CHK_cc_installment_plans_status",
       ADD CONSTRAINT "CHK_cc_installment_plans_status" CHECK ("status" IN ('ACTIVE', 'FINISHED')),
       DROP COLUMN IF EXISTS "termination_snapshot_json";
     ```
     _(Nota: se conservan `terminated_at_date`, `terminated_statement_period`, `accelerated_capital_amount`, `refunded_billed_capital`, `decay_fee_transaction_id` y `refund_transaction_id` para preservar sin pérdida el historial de planes finalizados existentes y soportar los modos `ACCELERATE` y `REFUND` de `CancelPendingInstallmentsUseCase`.)_
  3. **`credit_card_statements`:**
     ```sql
     ALTER TABLE "credit_card_statements"
       DROP COLUMN IF EXISTS "closed_at",
       DROP COLUMN IF EXISTS "closed_by_catchup";
     ```

- **`down(queryRunner)`:**
  - Restaura las columnas eliminadas (`closed_at`, `closed_by_catchup`, `absorbed_by_catchup`, `termination_snapshot_json`), revierte las constraints `CHK_cc_installment_plans_status` (`IN ('ACTIVE', 'DECAYED', 'REFUNDED')`) y `CHK_cc_installments_status` (`IN ('SCHEDULED', 'ACCELERATED', 'CANCELLED')`), mapea `'FINISHED'` de vuelta a `'DECAYED'`/`'REFUNDED'` según `refund_transaction_id IS NOT NULL`, elimina el índice parcial `IDX_cc_installments_pending_interest` y elimina `interest_posting_state`.

> **Regla de despliegue (`AGENTS.md §4`):** aplicar localmente con `npm run migration:run --workspace=backend` sin ejecutar `db:reset` ni `db:drop`.

---

## 4. Cambios en `@sistema-contable/shared`

Archivo: `shared/src/credit-cards.ts`

1. **Enums y estados derivados:**
   - `CreditCardStatementDerivedStatusSchema`: reducir a `z.enum(['OPEN', 'INACTIVE', 'CLOSED'])` (eliminar `'PENDING_CLOSE'` y `'CLOSED_BY_CATCHUP'`).
   - `CreditCardInstallmentPlanStatusSchema`: reducir a `z.enum(['ACTIVE', 'FINISHED'])` (eliminar `'DECAYED'` y `'REFUNDED'`).
   - `CreditCardInstallmentStatusSchema`: reducir a `z.enum(['SCHEDULED', 'CANCELLED'])` (eliminar `'ACCELERATED'`).
   - Nuevo enum `CreditCardInstallmentInterestPostingStateSchema = z.enum(['PENDING', 'POSTED', 'SKIPPED'])` y tipo `CreditCardInstallmentInterestPostingState`.
2. **Esquemas de request:**
   - Reemplazar `CloseOrAdjustStatementRequestSchema` por `AdjustStatementRequestSchema` (o mantener alias temporal si algo externo lo importa, pero limpiando `knip`):
     - Conservar: `closingDate`, `dueDate`, `nextClosingDate?`, `nextDueDate?`, `minimumPayment?`, `closingCharges[]`, `balanceAdjustment?`.
     - **Eliminar:** `catchUpOlderPending`, `installmentInterestOverrides` y `InstallmentInterestOverrideInputSchema`.
   - Reemplazar `DecayInstallmentPlanRequestSchema` y `RefundInstallmentPlanRequestSchema` por un único esquema **`CancelPendingInstallmentsRequestSchema`**:
     ```typescript
     export const CancelPendingInstallmentsRequestSchema = z.object({
       mode: z.enum(['REFUND', 'ACCELERATE']),
       effectiveDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
       // Modo REFUND
       includeBilledCapital: z.boolean().optional().default(false),
       counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida').nullable().optional(),
       // Modo ACCELERATE
       feeAmount: z.number().min(0, 'La comisión no puede ser negativa').optional().default(0),
       feeExpenseAccountId: z.string().uuid('Categoría inválida').nullable().optional(),
     });
     ```
3. **DTOs y snapshots:**
   - `CreditCardStatementSummaryDto` y `PersistedStatementSnapshot`: eliminar `closedAt` y `closedByCatchup`.
   - `CreditCardMovementDto`: eliminar `absorbedByCatchup`.
   - `CreditCardInstallmentDto` y `RawCardInstallmentPlan['installments'][number]`: reemplazar `absorbedByCatchup: boolean` por `interestPostingState: CreditCardInstallmentInterestPostingState`.
   - `CreditCardInstallmentPlanDto` y `RawCardInstallmentPlan`: eliminar `canUndoTermination`.
   - `CreditCardListItemDto`: eliminar `pendingCloseCount` y `pendingClosePeriods`.
   - `CreditCardsPortfolioKpisDto`: eliminar `totalPendingCloseCount`.
   - `RawCardLedgerMovement['kind']`: agregar `'INSTALLMENT_INTEREST'` para que los intereses ya asentados en el Libro Diario (`POSTED`) fluyan vivos desde `ledgerMovements` y se contabilicen bajo `financialCharges`.
4. **Motor puro (`deriveCreditCardStatementStatus`, `computeCreditCardStatementChain`, `buildCreditCardDeleteBlockReason`):**
   - **`deriveCreditCardStatementStatus`:**
     ```typescript
     export function deriveCreditCardStatementStatus(params: {
       todayIso: string;
       closingDate: string;
       hasActivityOrBalance: boolean;
     }): CreditCardStatementDerivedStatus {
       if (params.todayIso <= params.closingDate) return 'OPEN';
       return params.hasActivityOrBalance ? 'CLOSED' : 'INACTIVE';
     }
     ```
   - **`appendScheduledInstallmentMovements`:**
     - Emitir la fila sintética `INSTALLMENT_INTEREST` (`interestPosted: false`, `canEditInline: false`) **únicamente** cuando `inst.interestPostingState === 'PENDING' && inst.interestAmount > 0`.
     - Cuando `inst.interestPostingState === 'POSTED'`, **no** emitir fila sintética (el asiento real ya fluye en `ledgerMovements` con `kind: 'INSTALLMENT_INTEREST'`, `interestPosted: true`, `canEditInline: true`, `canDeferToNext: true`, `originModule: 'MANUAL'`).
     - Cuando `inst.interestPostingState === 'SKIPPED'`, no emitir fila de interés.
   - **`unpostedInstallmentInterest`:** sumar solo cuotas `SCHEDULED` con `comparePeriods(inst.targetStatementPeriod, win.period) <= 0 && inst.interestPostingState === 'PENDING' && inst.interestAmount > 0`.
   - **`appendTerminatedPlanMovements`:** actualizar condición de `plan.status === 'DECAYED'` / `'REFUNDED'` a `plan.status === 'FINISHED'` (mostrando `PLAN_DECAY` si `acceleratedCapitalAmount > 0`, `PLAN_DECAY_FEE` si `decayFeeAmount > 0`, y `PLAN_REFUND` si `refundedBilledCapital > 0`).
   - **`buildCreditCardDeleteBlockReason`:**
     - Simplificar `CreditCardDeleteBlockContext` a `{ nonPreexistingPlansCount: number; additionalMovementsCount: number }` (eliminar `hasClosedStatements`, `postedPlanInterests` y el mensaje de "extractos cerrados").
   - **`computeCreditCardsPortfolioKpis`:** eliminar acumulación y retorno de `totalPendingCloseCount`.

---

## 5. Cambios en Backend (`backend/src/`)

### 5.1 Motor Just-In-Time (JIT) de Intereses de Cuotas (Sin Cronjobs)

1. **Nuevo servicio `backend/src/credit-cards/application/services/credit-card-due-interest.service.ts`:**
   - Método principal: `ensureUpToDateForUser(userId: string, timezoneOffset?: number): Promise<number>` (retorna cantidad de cuotas materializadas).
   - **Paso 1 (Fast-path sin transacción de escritura):** llama a `creditCardRepository.hasPendingInstallmentInterestsForUser(userId)` usando el índice parcial `IDX_cc_installments_pending_interest`. Si retorna `false`, salir inmediatamente (`return 0`).
   - **Paso 2 (Transacción `SERIALIZABLE` + Advisory Lock por usuario):**
     - `await this.creditCardRepository.acquireDueInterestUserLock(userId)` (`SELECT pg_advisory_xact_lock(hashtext('cc_due_interest_' || $1))`).
     - Cargar tarjetas `ACTIVE` del usuario que tengan planes `ACTIVE` con cuotas `SCHEDULED` en estado `interestPostingState = 'PENDING'` y `interestAmount > 0`.
     - Calcular `todayIso = resolveTodayIso(timezoneOffset)`.
     - Para cada tarjeta:
       - Calcular `windows = buildCreditCardCycleWindows(...)` (con los `statements` persistidos de la tarjeta).
       - Filtrar cuotas cuyo `windowByPeriod.get(inst.targetStatementPeriod)?.closingDate <= todayIso`.
       - Ordenar por `targetStatementPeriod ASC`, `installmentNumber ASC`.
       - Obtener `rateToBase` de la moneda de la tarjeta (`userCurrencyService.getRateToBase`) y la cuenta de gasto de interés (del plan o cuenta por defecto `Intereses de Tarjeta`).
       - Para cada cuota vencida:
         - Postear asiento con `systemAccountService.postDoubleEntry(userId, { accountingDate: win.closingDate, description: \`Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}\`, debitAccountId: interestAccId, creditAccountId: card.liabilityAccountId, amountBase, originModule: 'MANUAL', originEntityId: null })`.
         - Actualizar `inst.interestTransactionId = transaction.id!` e `inst.interestPostingState = 'POSTED'`.
       - Persistir cuotas actualizadas con `saveInstallments`.
   - También exponer helper reutilizable `materializeDueInterestsForCardInCurrentTx(params)` para invocar dentro de la transacción ya abierta de `CreateInstallmentPlanUseCase` (si se carga una compra retroactiva) y `AdjustStatementUseCase` (si el usuario adelanta un `closingDate` para que sea `<= todayIso`).
2. **Nuevo interceptor `backend/src/credit-cards/infrastructure/http/credit-card-due-interest.interceptor.ts`:**
   - Registrado en `CreditCardsModule` como `{ provide: APP_INTERCEPTOR, useClass: CreditCardDueInterestInterceptor }` (cero dependencias circulares con `LedgerModule`, `AccountsModule`, `DashboardModule` o `ReportsModule`).
   - Se activa únicamente cuando `request.user?.id` existe y `request.path` coincide con los prefijos financieros (`/api/credit-cards`, `/api/dashboard`, `/api/reports`, `/api/accounts`, `/api/transactions`, `/api/v1/accounts`, `/api/v1/transactions`).
   - Extrae `timezoneOffset` numérico opcional de `request.query?.timezoneOffset` y ejecuta `await this.dueInterestService.ensureUpToDateForUser(userId, timezoneOffset)` antes de `next.handle()`.

### 5.2 Desbloqueo de Edición Libre de Intereses en `ledger`

- **`backend/src/ledger/infrastructure/persistence/repositories/typeorm-ledger.repository.ts`:**
  - En `hasSubledgerLink(transactionId)`: **eliminar** la rama `UNION ALL SELECT 1 AS "found" FROM "credit_card_installments" WHERE "interest_transaction_id" = $1`.
  - De este modo, las transacciones de interés ya materializadas (que además nacen con `originModule = 'MANUAL'`) son 100% editables y eliminables desde `/transactions` y desde la ficha de la tarjeta.

### 5.3 Entidades, Modelos, Mappers y Repositorio en `credit-cards`

1. **Entidades y modelos:**
   - `credit-card-statement.entity.ts` y `credit-card.model.ts`: eliminar `closedAt` y `closedByCatchup`.
   - `credit-card-installment.entity.ts` y `credit-card.model.ts`: reemplazar `absorbedByCatchup` por `interestPostingState: CreditCardInstallmentInterestPostingState`.
   - `credit-card-installment-plan.entity.ts` y `credit-card.model.ts`: eliminar `terminationSnapshotJson` e interfaz `InstallmentTerminationSnapshot`.
2. **Mappers (`infrastructure/persistence/mappers/credit-card.mapper.ts` y `application/mappers/credit-card.mapper.ts`):**
   - Actualizar mapeos para `interestPostingState` y remover `closedAt`, `closedByCatchup`, `absorbedByCatchup`, `terminationSnapshotJson`, `canUndoTermination`, `pendingCloseCount`, `pendingClosePeriods`.
3. **Repositorio (`credit-card.repository.ts` y `typeorm-credit-card.repository.ts`):**
   - Agregar `hasPendingInstallmentInterestsForUser(userId: string): Promise<boolean>` y `acquireDueInterestUserLock(userId: string): Promise<void>`.
   - Actualizar `saveStatement`, `saveInstallmentPlan`, `saveInstallments` para las columnas nuevas/eliminadas.

### 5.4 Calculadores de Dominio (`credit-card-calculator.ts` y `credit-card-statement-calculator.ts`)

1. **`credit-card-calculator.ts` (`extractLedgerMovementsForCard`):**
   - Recibir parámetro opcional `postedInterestTxIds?: Set<string>`.
   - Cuando `postedInterestTxIds?.has(tx.id)` es `true` (y el asiento afecta `liabilityAccountId`), emitir `kind: 'INSTALLMENT_INTEREST'` con el monto neto real del asiento en el Libro Diario (`netCredit`), fecha real `tx.accountingDate` y descripción real `tx.description`.
2. **`credit-card-statement-calculator.ts`:**
   - **`collectExcludedTransactionIds`:** dejar de agregar `inst.interestTransactionId` al set de excluidos; en su lugar, construir `postedInterestTxIds: Set<string>` con los `inst.interestTransactionId` no nulos y pasarlo a `extractLedgerMovementsForCard`.
   - **Eliminar `hasStatementMetadata` e `isUntouchedOnboardingStatement`** (muere la heurística de 2s/10s).
   - **Simplificar `resolveDeleteState`:**
     - `allowedTxIds` = `openingTransactionId`, `purchaseTransactionId` de planes `isPreexisting`, y `interestTransactionId` de cuotas pertenecientes a planes `isPreexisting`.
     - `additionalMovementsCount = transactions.filter((t) => !allowedTxIds.has(t.id)).length`.
     - `nonPreexistingPlansCount = plans.filter((p) => !p.isPreexisting).length`.
     - Invocar `buildCreditCardDeleteBlockReason({ nonPreexistingPlansCount, additionalMovementsCount })`.
   - **`activeStatement`:** eliminar `pendingCloseCycles`; asignar directamente `const activeStatement = currentOpenCycle;`.
   - **`closedPeriods`:** derivar desde los ciclos calculados: `new Set(cycles.filter((c) => c.derivedStatus === 'CLOSED').map((c) => c.period))` (en vez de leer `s.closedAt !== null`).

### 5.5 Casos de Uso de `credit-cards/application/use-cases/`

1. **Eliminar 3 casos de uso y reemplazar por 1:**
   - **Eliminar:**
     - `decay-installment-plan.use-case.ts`
     - `refund-installment-plan.use-case.ts`
     - `undo-installment-plan-termination.use-case.ts`
   - **Crear `cancel-pending-installments.use-case.ts`:**
     - Valida que el plan esté `'ACTIVE'` y la tarjeta `'ACTIVE'`.
     - Determina `targetPeriod = resolvePeriodForCardDate(card, parsed.effectiveDate, todayIso)` y separa cuotas `SCHEDULED` en `billedInstallments` (`<= targetPeriod`) y `futureInstallments` (`> targetPeriod`). Requiere `futureInstallments.length > 0` (o en modo `REFUND` con `includeBilledCapital = true`, que exista capital a devolver).
     - Marca cada cuota futura como `status = 'CANCELLED'` e `interestPostingState = 'SKIPPED'`. (Si alguna cuota futura tenía `interestTransactionId` — caso borde si se había movido un cierre — lo deja intacto o lo limpia solo si corresponde a período futuro no vencido).
     - **Si `mode === 'REFUND'`:**
       - `creditCapital = parsed.includeBilledCapital ? plan.totalCapital : futureCapital`.
       - `refundedBilledCapital = parsed.includeBilledCapital ? billedCapital : 0`.
       - Postea asiento de reintegro `Débito Tarjeta / Crédito contrapartida` por `creditCapital`.
       - Guarda plan con `status = 'FINISHED'`, `terminatedAtDate = parsed.effectiveDate`, `terminatedStatementPeriod = targetPeriod`, `acceleratedCapitalAmount = null`, `refundedBilledCapital`, `refundTransactionId = tx.id`, `decayFeeTransactionId = null`.
     - **Si `mode === 'ACCELERATE'`:**
       - Si `parsed.feeAmount > 0`, postea asiento de comisión `Débito Gasto Comisión / Crédito Tarjeta` y guarda `decayFeeTransactionId`.
       - Guarda plan con `status = 'FINISHED'`, `terminatedAtDate = parsed.effectiveDate`, `terminatedStatementPeriod = targetPeriod`, `acceleratedCapitalAmount = futureCapital`, `refundedBilledCapital = null`, `refundTransactionId = null`.
2. **Simplificar `close-or-adjust-statement.use-case.ts` → `adjust-statement.use-case.ts`:**
   - Renombrar clase/archivo a `AdjustStatementUseCase` (`adjust-statement.use-case.ts`) y exponer `PUT /api/credit-cards/:id/statements/:period` (limpiando el viejo endpoint `POST .../close` y `decay`/`refund`/`undo-termination` del controller).
   - **Eliminar por completo:** `processCatchupPendingStatements`, `processCatchupInterestsForPeriod`, `processPeriodInstallmentInterests`, `resolveInterestAccountId`, `postInstallmentInterest`, `statement.closedAt`, `statement.closedByCatchup`.
   - Mantener únicamente los 3 pasos limpios:
     1. Validar orden cronológico de `closingDate` respecto a los ciclos adyacentes (`prevCycle.closingDate < closingDate < nextCycle.closingDate`) y guardar header (`closingDate`, `dueDate`, `nextClosingDate`, `nextDueDate`, `minimumPayment`).
     2. Invocar `dueInterestService.materializeDueInterestsForCardInCurrentTx(...)` por si el usuario adelantó `closingDate` a una fecha `<= todayIso`. _(Nota: si el resumen ya tenía un asiento de interés `POSTED` cuyo `accountingDate` era la fecha de cierre anterior y el usuario ajustó `closingDate`, NO se duplica nunca porque su `interestPostingState` ya es `'POSTED'`.)_
     3. Reemplazar `closingCharges` (si cambiaron) y `balanceAdjustment` (si se envió `balanceAdjustment`).
3. **Actualizar `create-credit-card.use-case.ts`:**
   - Al guardar el statement de apertura (cuando hay fechas explícitas o saldo inicial del cierre anterior): omitir `closedAt` y `closedByCatchup`.
   - Al crear cuotas preexistentes (`seedPreexistingPlan`): establecer `interestPostingState = 'SKIPPED'` cuando `!withInterest || r.interestAmount <= 0 || (schedule.shouldPersistClosedOpeningStatement && r.targetStatementPeriod === schedule.openingStatementPeriod)`, y `'PENDING'` en los demás casos.
   - Si alguna cuota preexistente no perteneciente al cierre de apertura ya tuviera `closingDate <= todayIso` con `'PENDING'`, respetar la regla de onboarding (`SKIPPED` para períodos ya cerrados antes de `todayIso` en planes preexistentes, ya que la deuda histórica viene en el saldo inicial!).
4. **Actualizar `create-installment-plan.use-case.ts`:**
   - Conservar `reclassifyFromOpeningBalance` intacto funcionalmente.
   - En `clearExhaustedOpeningTransaction`: eliminar el uso de `isUntouchedOnboardingStatement` (2s/10s); reemplazar por chequeo determinista puro `hasNoCustomStatementData(openingSt)` (sin `closingChargesTransactionId`, sin `closingChargesJson`, sin `balanceAdjustmentTransactionId`, sin `balanceAdjustmentMetaJson`, sin `minimumPayment`) y `!hasOtherTx`.
   - Asignar `interestPostingState`:
     - `'SKIPPED'` si `!withInterest || row.interestAmount <= 0`, o si es `reclassifyFromOpeningBalance` en el período de apertura cerrado.
     - `'PENDING'` en los demás casos.
   - Si el plan NO es `isPreexisting` (compra nueva, posiblemente con fecha retroactiva), invocar `dueInterestService.materializeDueInterestsForCardInCurrentTx(...)` antes de retornar para que cualquier cuota cuya fecha de cierre ya pasó (`<= todayIso`) quede en el Libro Diario de inmediato.
5. **Actualizar `update-installment-plan.use-case.ts`:**
   - Reemplazar `closedPeriods` (que leía `s.closedAt !== null`) por períodos con `closingDate < todayIso` calculados vía `buildCreditCardCycleWindows`.
   - Considerar una cuota bloqueada (`lockedInstallments`) si `inst.status !== 'SCHEDULED' || inst.interestPostingState === 'POSTED' || closedPeriods.has(inst.targetStatementPeriod)`.
   - Al recrear las cuotas editables pendientes, asignar `interestPostingState = interestAmount > 0 ? 'PENDING' : 'SKIPPED'`.
6. **Actualizar `delete-credit-card.use-case.ts`:**
   - Recolectar también los `interestTransactionId` no nulos de las cuotas de los planes preexistentes y borrarlos junto a `planTxIds` y `openingTxId` dentro de `deleteCardGraph`.
7. **Actualizar `update-credit-card.use-case.ts`:**
   - Al validar `openCycleDates.closingDate` y el override de cierre anticipado el mismo día: obtener `latestClosedClosingDate` desde los ciclos con `derivedStatus === 'CLOSED'` (calculados por calendario) en lugar de `st.closedAt !== null`.
   - Antes de calcular `targetTotalDebt` (ajuste de saldo unificado), asegurar que los intereses vencidos de la tarjeta ya estén materializados (`dueInterestService.ensureUpToDateForUser` ya lo cubre en el interceptor, y llamar al helper en transacción si es invocación directa).

---

## 6. Cambios en Frontend (`frontend/src/`)

1. **API client (`frontend/src/services/api.ts`):**
   - Reemplazar `closeOrAdjustStatement` por `adjustStatement(id, period, data)` (`PUT /api/credit-cards/:id/statements/:period`).
   - Eliminar `decayInstallmentPlan`, `refundInstallmentPlan`, `undoInstallmentPlanTermination`.
   - Agregar `cancelPendingInstallments(id, planId, data)` (`POST /api/credit-cards/:id/installment-plans/:planId/cancel-pending`).
2. **Helpers UI (`frontend/src/components/credit-cards/credit-card-ui.ts`):**
   - En `getStatementStatusBadgeMeta`: dejar solo `'OPEN'` (`En curso`), `'CLOSED'` (`Cerrado`) e `'INACTIVE'` (`Sin actividad`). Eliminar `'PENDING_CLOSE'` y `'CLOSED_BY_CATCHUP'`.
   - Simplificar o eliminar `getStatementPrimaryCtaLabel`: la acción secundaria del resumen es siempre **`Ajustar resumen`** (sin variante urgente de "Cerrar último extracto").
3. **Listado y ficha principal (`frontend/src/app/credit-cards/page.tsx` y `frontend/src/app/credit-cards/[id]/page.tsx`):**
   - Eliminar todo banner de _"Tienes X extractos pendientes de cierre"_ / _"Cerrar último extracto"_ / _"Cerrar mes a mes"_.
   - Eliminar badges `X por cerrar` y KPI `totalPendingCloseCount`.
   - En `StatementCompactBar.tsx`: mostrar un botón tranquilo **`Ajustar resumen`** que abre `/credit-cards/[id]/statements/[period]`, sin estilo de alerta amarilla.
   - En `StatementMovementsList.tsx`: los intereses ya asentados (`kind === 'INSTALLMENT_INTEREST' && interestPosted === true`) muestran los controles normales de movimiento editable (editar monto/fecha, pasar al próximo, eliminar), mientras que los futuros (`interestPosted === false`) muestran badge discreto `Estimado` (proyección).
4. **Nueva vista liviana `AdjustStatementWorkspace.tsx` (reemplaza `StatementCloseWorkspace.tsx` de 1.628 líneas):**
   - Eliminar `StatementCloseWorkspace.tsx` y crear `AdjustStatementWorkspace.tsx` (~350–450 líneas, usando los mismos tokens/componentes visuales) con **exactamente 3 bloques claros**:
     1. **Fechas del resumen y pago mínimo:** fecha de cierre, fecha de vencimiento, próximas fechas opcionales y pago mínimo.
     2. **Cargos bancarios del mes (opcional):** mantenimiento, seguro, IVA, mora (agregar/quitar filas con cuenta de gasto).
     3. **Ajustar saldo al total del banco (opcional):** total según el resumen del banco, cálculo automático de diferencia en vivo y selector de contrapartida (`Capital`, `Categoría`, `Caja/Banco`).
   - **Sin** formularios inline de compras/pagos/reintegros, **sin** listado duplicado de edición de movimientos, **sin** overrides de intereses A1, **sin** `catchUpOlderPending`, **sin** `?mode=sequential`.
   - Actualizar `frontend/src/app/credit-cards/[id]/statements/[period]/page.tsx` (y alias `/tarjetas/[id]/extractos/[period]/page.tsx` si aplica) para montar `AdjustStatementWorkspace`.
5. **Simplificación de planes de cuotas (`InstallmentPlanDetailWorkspace.tsx` y `InstallmentPlansTab.tsx`):**
   - Eliminar `DecayInstallmentModal.tsx` y `RefundInstallmentModal.tsx`.
   - Crear `CancelPendingInstallmentsModal.tsx`: modal simple con 2 opciones claras (_"Devolución / cancelación de compra"_ vs. _"Adelantar cuotas al resumen actual"_) y confirmación directa (sin botón de "Deshacer").
   - En `InstallmentPlanDetailWorkspace.tsx`: reemplazar los 2 botones (_Adelantar/Decaer_, _Anular/Devolver_) y el banner/botón _Deshacer_ por **1 solo botón**: **`Cancelar cuotas pendientes`** (visible cuando el plan está `'ACTIVE'` y tiene cuotas futuras). Mostrar estado del plan como `En curso` (`ACTIVE`) o `Finalizado` (`FINISHED`).

---

## 7. Plan de Pruebas Obligatorio (Espejo 1:1 + Coverage Thresholds)

### 7.1 Tests a Eliminar

- `backend/test/credit-cards/application/use-cases/decay-installment-plan.use-case.spec.ts`
- `backend/test/credit-cards/application/use-cases/refund-installment-plan.use-case.spec.ts`
- `backend/test/credit-cards/application/use-cases/undo-installment-plan-termination.use-case.spec.ts`
- `backend/test/credit-cards/application/use-cases/close-or-adjust-statement.use-case.spec.ts` (reemplazado por `adjust-statement.use-case.spec.ts`)

### 7.2 Nuevos Tests Obligatorios

1. **`backend/test/credit-cards/application/services/credit-card-due-interest.service.spec.ts`:**
   - **Fast-path:** si no hay cuotas `PENDING`, no abre transacción ni toma advisory lock.
   - **Ausencia de 4 meses:** con 4 cuotas con `closingDate <= todayIso` y 1 cuota futura (`closingDate > todayIso`), asienta exactamente las 4 pasadas en sus fechas exactas con `originModule: 'MANUAL'`, marca `POSTED`, y **no** toca la cuota futura (ni escribe asientos futuros en el Libro Diario).
   - **Idempotencia absoluta:** ejecutar dos veces seguidas no crea duplicados; borrar el asiento de interés en el Libro Diario deja `interestTransactionId = null` con `interestPostingState = 'POSTED'` y volver a ejecutar **no** lo recrea.
   - **Onboarding (`SKIPPED`):** cuotas preexistentes del resumen de apertura cerrado nunca se auto-asientan.
2. **`backend/test/credit-cards/infrastructure/http/credit-card-due-interest.interceptor.spec.ts`:**
   - Dispara `ensureUpToDateForUser` con `userId` y `timezoneOffset` en rutas financieras (`/api/dashboard`, `/api/credit-cards`, `/api/accounts`, `/api/transactions`, `/api/reports`) y omite rutas no financieras (`/api/auth`, `/api/settings`) o sin `request.user`.
3. **`backend/test/credit-cards/application/use-cases/cancel-pending-installments.use-case.spec.ts`:**
   - Modo `REFUND` (solo capital futuro vs. `includeBilledCapital = true`): verifica que `totalDebt === saldo real en Libro Diario`, cuotas futuras `CANCELLED`/`SKIPPED`, plan `FINISHED`.
   - Modo `ACCELERATE` (con y sin comisión bancaria): verifica que `futureInstallments` baja a `0`, el capital acelerado aparece en el ciclo actual y `totalDebt === saldo real en Libro Diario`.
4. **`backend/test/credit-cards/application/use-cases/adjust-statement.use-case.spec.ts`:**
   - Ajuste de fechas, cargos bancarios y ajuste de saldo contra el banco; adelantar `closingDate <= todayIso` materializa intereses vencidos del ciclo sin duplicar los ya `POSTED`.
5. **Test de edición libre en Ledger (`backend/test/ledger/application/helpers/transaction-guards.helper.spec.ts` y `credit-card-statement-calculator.spec.ts`):**
   - Un asiento de interés ya `POSTED` puede editarse (monto y fecha) o eliminarse desde `UpdateTransactionUseCase` / `DeleteTransactionUseCase`, y el extracto refleja el monto/fecha real del Diario sin doble conteo.
6. **Test de eliminación limpia de tarjeta (`backend/test/credit-cards/application/use-cases/delete-credit-card.use-case.spec.ts`):**
   - Tarjeta creada con deuda inicial + cuotas preexistentes (incluso con período de apertura pasado y sin importar cuántos días/segundos pasaron) se elimina limpiamente siempre que no tenga compras/pagos reales posteriores.
   - Tarjeta con 1 compra o 1 pago desde banco bloquea la eliminación para proteger el historial bancario y sugiere archivarla.

### 7.3 Tests Existentes a Actualizar

- `shared/test/credit-cards.spec.ts`: actualizar a 3 estados (`OPEN`, `CLOSED`, `INACTIVE`), `interestPostingState`, `CancelPendingInstallmentsRequestSchema`, `AdjustStatementRequestSchema` y `buildCreditCardDeleteBlockReason`.
- `backend/test/credit-cards/` (harness, calculators, mappers, `create-credit-card`, `create-installment-plan`, `update-credit-card`, `update-installment-plan`, `delete-installment-plan`, `credit-card-payment-plan-builder`): limpiar referencias a `closedAt`, `closedByCatchup`, `absorbedByCatchup`, `PENDING_CLOSE`, `CLOSED_BY_CATCHUP`, `DECAYED`, `REFUNDED`, `terminationSnapshotJson`, `isUntouchedOnboardingStatement`.
- `frontend/src/tests/` (`CreditCardWorkspacesCoverage.test.tsx`, `CreditCardModalsAndUiCoverage.test.tsx`, `CreditCardsUI.test.tsx`, `PagesBranchCoverage.test.tsx`, `QuickTransactionForm.test.tsx`, `RecordCardPaymentAndPasswordModals.test.tsx`): reemplazar tests de `StatementCloseWorkspace` / `DecayInstallmentModal` / `RefundInstallmentModal` / `PENDING_CLOSE` por tests equivalentes con cobertura completa de `AdjustStatementWorkspace` y `CancelPendingInstallmentsModal`.

---

## 8. Quality Gates de Cierre

Antes de dar la implementación por terminada:

```bash
npm run shared:build
npm run migration:run --workspace=backend
npm run validate
npm run format:check
bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh frontend/src/app/credit-cards frontend/src/components/credit-cards
```

Verificar además con `git grep` sobre `shared/src`, `backend/src` y `frontend/src`:

- `PENDING_CLOSE|CLOSED_BY_CATCHUP|closedByCatchup|closed_by_catchup|absorbedByCatchup|absorbed_by_catchup|catchUpOlderPending|terminationSnapshotJson|termination_snapshot_json|isUntouchedOnboardingStatement|canUndoTermination|DecayInstallment|UndoInstallmentPlanTermination` devuelve **0 resultados** fuera de migraciones históricas (`1786600000000` y `1787200000000`).
- `npm run check:dead-code` (`knip`) retorna **0 hallazgos**.
