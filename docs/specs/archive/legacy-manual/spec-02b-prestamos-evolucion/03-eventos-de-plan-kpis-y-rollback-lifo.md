# Sub-Spec 03: Entidad `loan_plan_events`, KPIs Coherentes, Historial y Rollback LIFO Unificado

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** Sub-Specs 01 y 02 completadas  
> **¿Requiere migración de BD?:** **Sí** (`1786500000000-AddLoanPlanEventsTable.ts`)  
> **Skill obligatoria antes de ejecutar:** Leer [`.agents/skills/contawave-deployment/SKILL.md`](../../../.agents/skills/contawave-deployment/SKILL.md) y `AGENTS.md §4`

---

## 1. Problema de Producto que Resuelve

Hoy los ajustes y ediciones de préstamos tienen 3 vacíos críticos de confianza:

1. **KPIs rotos tras reducir capital desde banco:** cuando el usuario baja el capital pendiente pagando desde su cuenta bancaria (`CASH_TRANSFER`), el Balance General baja correctamente, pero `paidPrincipal`, `totalPaid` (_"Total Ya Pagado"_) y `progressPercent` (_"% pagado"_) en el detalle del préstamo ignoran esa plata. Ej.: préstamo de `₲ 12M`, pagó `₲ 2M` en cuotas y adelantó `₲ 4M` → la pantalla dice _"25% pagado"_ y _"₲ 2M pagados"_ en vez de **50%** y **₲ 6M**.
2. **Transacciones "huérfanas" sin visibilidad ni reversión:** los asientos de ajuste tienen `originModule = 'LOAN'` (protegidos contra borrado en el Libro Diario), pero el módulo de Préstamos no los muestra ni permite deshacerlos si el usuario cometió un error.
3. **Imposibilidad de rollbackear una edición del plan:** si un usuario edita su préstamo (cambiando capital o simplemente recalculando tasas/fechas/columnas) y se da cuenta de que se equivocó, hoy no tiene forma de revertir esa edición restaurando el cronograma anterior.

---

## 2. Modelo de Datos y Migración TypeORM

### 2.1 Nueva Entidad: `LoanPlanEventEntity` (`loan_plan_events`)

Archivo: `backend/src/infrastructure/database/entities/loan-plan-event.entity.ts`

| Columna                        | Tipo PostgreSQL                      | Restricciones / Descripción                                                                                           |
| :----------------------------- | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| `id`                           | `uuid` (PK)                          | `DEFAULT gen_random_uuid()`                                                                                           |
| `loan_id`                      | `uuid` NOT NULL                      | FK `loans(id) ON DELETE CASCADE`, indexado                                                                            |
| `event_type`                   | `varchar(25)` NOT NULL               | `CHECK ("event_type" IN ('PREPAYMENT', 'EARLY_PAYOFF', 'PLAN_EDIT_CAPITAL', 'PLAN_EDIT_SCHEDULE'))`                   |
| `transaction_id`               | `uuid` NULL                          | FK `transactions(id) ON DELETE RESTRICT`, indexado (`NULL` en `PLAN_EDIT_SCHEDULE`)                                   |
| `adjustment_type`              | `varchar(25)` NULL                   | `CHECK ("adjustment_type" IS NULL OR "adjustment_type" IN ('CASH_TRANSFER', 'CATEGORY', 'CAPITAL_ADJUSTMENT'))`       |
| `delta_principal`              | `numeric(18,4)` NOT NULL DEFAULT `0` | Variación de capital en moneda del préstamo (`< 0` rebaja/adelanto, `> 0` ampliación, `0` edición pura de cronograma) |
| `extra_charges_json`           | `jsonb` NOT NULL DEFAULT `'[]'`      | `Array<{ label: string; expenseAccountId: string; amount: number }>` (usado por Verbo 2 en Sub-Spec 04)               |
| `counterpart_account_id`       | `uuid` NULL                          | FK `accounts(id) ON DELETE SET NULL` (cuenta bancaria, categoría o Capital involucrada)                               |
| `event_date`                   | `date` NOT NULL                      | Fecha contable del evento                                                                                             |
| `strategy`                     | `varchar(30)` NULL                   | `'SHORTEN_TERM' \| 'LOWER_INSTALLMENT' \| 'MANUAL_LATER' \| 'FULL_PAYOFF' \| NULL`                                    |
| `previous_state_snapshot_json` | `jsonb` NULL                         | Snapshot exacto del estado previo para Rollback LIFO (ver §2.2). `NULL` solo para eventos legacy backfilleados        |
| `created_at`                   | `timestamptz` NOT NULL               | `DEFAULT now()` (define el orden LIFO junto a `loan_payment_allocations.created_at`)                                  |

### 2.2 Estructura Exacta de `previous_state_snapshot_json`

```ts
export interface LoanPlanStateSnapshot {
  name: string;
  annualRate: number;
  totalInstallmentsCount: number;
  status: LoanStatus;
  defaultPaymentAccountId: string | null;
  chargeColumns: Array<{
    id: string;
    name: string;
    expenseAccountId: string;
    isActive: boolean;
    sortOrder: number;
  }>;
  pendingInstallments: Array<{
    id: string;
    installmentNumber: number;
    dueDate: string;
    principalAmount: number;
    chargesJson: Record<string, number>;
  }>;
}
```

> **Invariante de Snapshot:** solo se guardan las cuotas **no-`PAID`** (`PENDING`, `OVERDUE`, `PARTIAL`), porque las cuotas `PAID` son inmutables. En cuotas `PARTIAL`, su `id` y `allocations` nunca se eliminan en una edición ni en un rollback.

### 2.3 Migración TypeORM (`1786500000000-AddLoanPlanEventsTable.ts`)

- **`up(queryRunner)`:**
  1. Crea la tabla `loan_plan_events` con PK, FKs, `CHECK` constraints e índices (`IDX_loan_plan_events_loan_id`, `IDX_loan_plan_events_transaction_id`).
  2. **Backfill idempotente de ajustes legacy:** inserta en `loan_plan_events` cualquier transacción existente en `transactions` donde `origin_module = 'LOAN'`, `origin_entity_id IS NOT NULL`, `id != loans.initial_transaction_id` y `id NOT IN (SELECT transaction_id FROM loan_payment_allocations)`, calculando:
     - `event_type = 'PLAN_EDIT_CAPITAL'`
     - `delta_principal`: desde la línea de `journal_entries` sobre `loans.liability_account_id` (`-amount` si `entry_type = 'DEBIT'`, `+amount` si `entry_type = 'CREDIT'`, convertido con `rate_to_base` si difiere de `1`).
     - `counterpart_account_id` y `adjustment_type`: inspeccionando la contrapartida en `journal_entries` (`is_cash_or_bank` → `'CASH_TRANSFER'`, `system_role = 'CAPITAL'` → `'CAPITAL_ADJUSTMENT'`, resto → `'CATEGORY'`).
     - `previous_state_snapshot_json = NULL` (trazable en historial y KPIs, pero marcado como histórico no-reversible).
- **`down(queryRunner)`:** elimina índices y `DROP TABLE IF EXISTS "loan_plan_events"`.
- **Registros obligatorios de la entidad:**
  - `LoanEntity`: agregar `@OneToMany(() => LoanPlanEventEntity, (e) => e.loan) planEvents: LoanPlanEventEntity[];`
  - `DatabaseModule`, `LoansModule`, `DangerZoneModule`.
  - `DeleteUserAccountUseCase` y `FactoryResetUseCase`: eliminar `LoanPlanEventEntity` por `loan_id IN (:...loanIds)` **antes** de eliminar `LoanEntity` y `TransactionEntity` (y actualizar sus tests `.spec.ts`).
  - `run-seeder.ts`: agregar `loan_plan_events` al `TRUNCATE TABLE ...`.
  - `transaction-guards.ts`: agregar chequeo defensivo contra `LoanPlanEventEntity` (`where: { transactionId: tx.id }`).

---

## 3. Reglas de Negocio: Rollback LIFO Unificado y KPIs

### 3.1 Cadena LIFO Unificada (`@sistema-contable/shared`)

Definir en `shared/src/index.ts`:

```ts
export interface LatestLoanRollbackEventRef {
  kind: 'ALLOCATION' | 'PLAN_EVENT';
  id: string;
  createdAt: string;
  installmentId?: string;
  installmentNumber?: number;
  eventType?: LoanPlanEventType;
}

export function getLatestLoanRollbackEvent(
  installments: readonly ...,
  planEvents: readonly ...,
): LatestLoanRollbackEventRef | null
```

**Algoritmo determinista:**

1. Buscar el último pago eliminable `latestAlloc = getLatestDeletableLoanAllocation(installments)`.
2. Buscar el último evento de plan **reversible** (`canRollback === true` / `previousStateSnapshotJson !== null`) ordenando por `createdAt` DESC → `eventDate` DESC → `id` DESC.
3. Si solo existe uno de los dos → devolver ese.
4. Si existen ambos → comparar `createdAt` (timestamp ISO/epoch):
   - Si `latestPlanEvent.createdAt >= latestAlloc.createdAt` → devolver `PLAN_EVENT` (bloquea borrar el pago anterior hasta revertir este evento primero).
   - Caso contrario → devolver `ALLOCATION` (bloquea revertir el evento anterior hasta eliminar este pago primero).
5. _(Nota: eventos legacy con `previousStateSnapshotJson === null` NO participan como bloqueantes en el tope de la pila para evitar deadlocks en cuentas existentes)._

### 3.2 Registro en `UpdateLoanPlanUseCase`

- Al inicio de la transacción `SERIALIZABLE` (antes de modificar columnas o cuotas), construir `previousStateSnapshotJson` con el estado previo completo del préstamo.
- Al finalizar la actualización, detectar si hubo cambios reales (`Math.abs(deltaPrincipal) > 0.0001` o cambios en cuotas/columnas/tasa/nombre/cuenta habitual):
  - Si `Math.abs(deltaPrincipal) > 0.0001`: guardar `LoanPlanEventEntity` con `eventType = 'PLAN_EDIT_CAPITAL'`, `transactionId = posted.transaction.id`, `adjustmentType = adj.type`, `deltaPrincipal`, `counterpartAccountId`, `eventDate = adj.adjustmentDate`, `previousStateSnapshotJson`.
  - Si `Math.abs(deltaPrincipal) <= 0.0001` y cambió el cronograma/tasa/columnas/metadatos: guardar `LoanPlanEventEntity` con `eventType = 'PLAN_EDIT_SCHEDULE'`, `transactionId = null`, `adjustmentType = null`, `deltaPrincipal = 0`, `counterpartAccountId = null`, `eventDate = getTodayIsoDate()`, `previousStateSnapshotJson`.

### 3.3 Nuevo Caso de Uso: `RollbackLoanEventUseCase` (`DELETE /api/loans/events/:id`)

Archivo: `backend/src/application/loans/rollback-loan-event.use-case.ts`

Dentro de una transacción `SERIALIZABLE`:

1. Cargar `LoanPlanEventEntity` por `id` con `loan` (`currency`, `liabilityAccount`, `chargeColumns`, `installments`, `installments.allocations`, `planEvents`). Verificar `loan.userId === userId` (`NotFoundException` si no existe).
2. Verificar que `event.previousStateSnapshotJson` no sea `null`; si es `null`, lanzar `BadRequestException`:
   > `"Este ajuste histórico no cuenta con un estado previo guardado para reversión automática. Podés conciliar el plan desde «Editar préstamo»."`
3. Validar LIFO unificado con `getLatestLoanRollbackEvent(loan.installments, loan.planEvents)`:
   - Si `latest?.kind !== 'PLAN_EVENT' || latest.id !== event.id`, lanzar `BadRequestException` explicando qué movimiento más reciente debe eliminarse/revertirse primero.
4. Verificar seguridad de cuotas: ninguna cuota actual fuera de las `PAID` que deba borrarse puede tener `allocations.length > 0` (si llegara a ocurrir por datos heredados, lanzar `BadRequestException`).
5. **Ejecución atómica del rollback:**
   - **Paso A:** `await em.delete(LoanPlanEventEntity, { id: event.id })` (libera FK `ON DELETE RESTRICT` hacia `transactions`).
   - **Paso B:** Si `event.transactionId` no es `null`, llamar `await this.systemAccountService.deleteTransactionWithBalances(em, userId, event.transactionId)` (revierte Banco, Pasivo y cualquier gasto puntual en cascada).
   - **Paso C (Restaurar columnas de cargo):** reconciliar `loan_charge_columns` contra `snapshot.chargeColumns`:
     - Eliminar columnas agregadas que no estaban en el snapshot (sin allocations).
     - Actualizar columnas existentes que sí estaban en el snapshot (`name`, `expenseAccountId`, `isActive`, `sortOrder`).
     - Re-insertar con su **UUID exacto** (`em.insert(LoanChargeColumnEntity, ...)`) cualquier columna que estaba en el snapshot y fue borrada por la edición.
   - **Paso D (Restaurar cuotas pendientes):** reconciliar `loan_installments` (solo filas no-`PAID`) contra `snapshot.pendingInstallments`:
     - Borrar filas actuales no-`PAID` cuyo `id` no esté en `snapshot.pendingInstallments` (verificado que tienen 0 allocations).
     - Actualizar por `id` las filas existentes en el snapshot (`installmentNumber`, `dueDate`, `principalAmount`, `chargesJson`) — preservando intactas sus `allocations` si eran `PARTIAL`.
     - Re-insertar con su **UUID exacto** (`em.insert(LoanInstallmentEntity, ...)`) cualquier fila que estaba en el snapshot y había sido eliminada (crítico para revertir acortamientos de plazo y cancelaciones totales!).
   - **Paso E (Restaurar metadatos del préstamo y cuenta Pasivo):**
     - Restaurar `name` (sincronizando `liabilityAccount.name` con `resolveUniqueAccountName`), `annualRate`, `totalInstallmentsCount`, `defaultPaymentAccountId` (verificando que la cuenta siga existiendo, o `null` si fue borrada), y recalcular `status` (`ACTIVE` vs `SETTLED`).
6. Retornar `this.getLoansUseCase.getById(userId, loan.id)`.

### 3.4 Actualización de `DeleteLoanPaymentUseCase` y `DeleteLoanUseCase`

- **`DeleteLoanPaymentUseCase`:** cargar también `planEvents` del préstamo y validar `getLatestLoanRollbackEvent(allInstallments, planEvents)` en lugar de mirar solo `allocations`. Si hay un evento de plan reversible más reciente, lanzar `BadRequestException`:
  > `"Primero revertí el movimiento más reciente del préstamo (adelanto o edición del plan) antes de eliminar este pago de cuota."`
- **`DeleteLoanUseCase`:**
  - Bloquear eliminación del préstamo si `allAllocations.length > 0` **o** si existen eventos de caja directa (`PREPAYMENT` o `EARLY_PAYOFF`).
  - Cuando está permitido eliminar el préstamo, borrar `LoanPlanEventEntity` (`{ loanId: loan.id }`) **antes** de eliminar `LoanEntity` y antes de llamar `deleteTransactionWithBalances` sobre `adjustmentTxs`.

### 3.5 Cálculo Coherente de KPIs (`loan-calculator.ts`, `loan-mapper.ts`, `get-loans.use-case.ts`)

- Para cada préstamo, calcular sobre `planEvents`:
  - `prepaidPrincipal`: suma de `Math.abs(deltaPrincipal)` de eventos con salida real de caja para reducir capital:
    - `eventType === 'PREPAYMENT'`
    - `eventType === 'EARLY_PAYOFF'`
    - `eventType === 'PLAN_EDIT_CAPITAL' && adjustmentType === 'CASH_TRANSFER' && deltaPrincipal < 0`
  - `prepaidExtraChargesTotal`: suma de `extraChargesJson[].amount` de todos los eventos.
- Fórmulas actualizadas en `calculateLoanDerived`:
  - `installmentsPaidPrincipal` = suma de `allocations.allocatedPrincipal` de las cuotas.
  - `paidPrincipal = roundMoney(installmentsPaidPrincipal + prepaidPrincipal)`.
  - `paidChargesTotal = roundMoney(installmentsPaidCharges + prepaidExtraChargesTotal)`.
  - `totalPaid = roundMoney(installmentsPaidTotal + prepaidPrincipal + prepaidExtraChargesTotal)`.
  - `progressPercent`:
    - Si `pendingPrincipal <= 0.0001` → `100`.
    - Caso contrario → `totalEffective > 0 ? Math.min(100, Math.round((paidPrincipal / (paidPrincipal + pendingPrincipal)) * 100)) : 0`.
- **Importante:** quitas/descuentos (`CATEGORY`, `delta < 0`) y ajustes patrimoniales (`CAPITAL_ADJUSTMENT`) reducen `pendingPrincipal` pero **NO** inflan `totalPaid` ni `prepaidPrincipal`, porque no salió dinero del banco.
- Exponer en `LoanDto` (`shared/src/index.ts`):
  - `installmentsPaidPrincipal: number`
  - `prepaidPrincipal: number`
  - `planEvents: LoanPlanEventDto[]` (ordenados del más reciente al más antiguo, cada uno con `canRollback: boolean`)
  - `latestRollbackableEvent: LatestLoanRollbackEventRef | null`
  - `capitalAdjustmentsCount`: cantidad de eventos con `transactionId !== null` (mantiene compatibilidad con `DeleteLoanModal`).

---

## 4. Cambios en Frontend

1. **Cliente API (`frontend/src/services/api.ts`):**
   - Agregar `api.loans.rollbackEvent(eventId: string): Promise<LoanDto>` (`DELETE /api/loans/events/${eventId}`).
2. **Nuevo Modal (`frontend/src/components/loans/RollbackLoanEventModal.tsx`):**
   - Confirmación clara en lenguaje humano (sin jerga contable pesada):
     - Indica el tipo de movimiento (_Adelanto de capital_, _Cancelación total_, _Ajuste de capital_ o _Edición del plan_) y su fecha.
     - Si tuvo movimiento bancario (`transactionId !== null`), explica explícitamente qué cuenta bancaria se restaura y en qué monto.
     - Explica que las cuotas futuras volverán exactamente al estado que tenían antes de ese cambio.
   - Sigue `Manual de Marca`: `rounded-xl`, `min-h-11`, `Escape` para cerrar, `tabular-nums`, tokens semánticos.
3. **Detalle del Préstamo (`frontend/src/app/loans/[id]/page.tsx`):**
   - **KPI `Total Ya Pagado`:** si `loan.prepaidPrincipal > 0`, mostrar en el footer el desglose: `Capital ₲ X (incl. ₲ Y adelantos) + Cargos ₲ Z`.
   - **Botón `Eliminar pago` en tabla de cuotas:** habilitar únicamente cuando `loan.latestRollbackableEvent?.kind === 'ALLOCATION' && loan.latestRollbackableEvent.installmentId === inst.id`. Si está bloqueado por un evento de plan más reciente, mostrar tooltip claro (_"Revertí primero el último adelanto o edición del plan"_).
   - **Nueva sección `Historial de adelantos y ediciones del plan`** (renderizada solo cuando `loan.planEvents.length > 0`):
     - Lista cada evento con: fecha, etiqueta humana del tipo (`Adelanto de capital`, `Cancelación total`, `Ajuste de capital`, `Edición de cronograma`), cuenta contrapartida (si aplica), impacto en capital/cargos (`tabular-nums`), y botón **"Revertir"** habilitado únicamente cuando `loan.latestRollbackableEvent?.kind === 'PLAN_EVENT' && loan.latestRollbackableEvent.id === event.id && event.canRollback`.
     - Eventos anteriores muestran estado discreto (_"Revertí el movimiento más reciente primero"_) o (_"Histórico"_) si `canRollback === false`.

---

## 5. Tests y Validaciones Requeridas

1. **Backend (`loans.spec.ts`, `delete-account.use-case.spec.ts`, `factory-reset.use-case.spec.ts`, `transaction-guards.spec.ts`):**
   - `calculateLoanDerived`: préstamo de `12M` con `2M` en cuotas + `4M` en `CASH_TRANSFER` (`delta = -4M`) → `paidPrincipal = 6M`, `pendingPrincipal = 6M`, `progressPercent = 50%`; quita `CATEGORY` de `-2M` → `pendingPrincipal = 4M`, `prepaidPrincipal = 4M` (no infla `totalPaid`).
   - `UpdateLoanPlanUseCase`: persiste `LoanPlanEventEntity` (`PLAN_EDIT_CAPITAL` con `transactionId` y snapshot cuando $\Delta \neq 0$; `PLAN_EDIT_SCHEDULE` con `transactionId = null` y snapshot cuando $\Delta = 0$).
   - `RollbackLoanEventUseCase`:
     - Revierte `PLAN_EDIT_CAPITAL`: elimina evento, revierte transacción con saldos, restaura cuotas y columnas exactas por UUID, y restaura `annualRate`/`totalInstallmentsCount`.
     - Revierte `PLAN_EDIT_SCHEDULE` (`transactionId = null`): no llama `deleteTransactionWithBalances`, pero restaura exactamente las cuotas/fechas/columnas anteriores.
     - Rechaza rollback si existe un pago posterior (`ALLOCATION` más reciente — LIFO unificado) o si `previousStateSnapshotJson === null`.
   - `DeleteLoanPaymentUseCase`: rechaza borrar un pago si existe un `PLAN_EVENT` reversible más reciente.
   - `DeleteUserAccountUseCase` y `FactoryResetUseCase`: verifican borrado de `LoanPlanEventEntity` antes de `LoanEntity` y `TransactionEntity`.
2. **Frontend (`LoansUI.test.tsx`):**
   - Renderizado del historial de eventos en `LoanDetailPage`, habilitación LIFO exclusiva del botón **Revertir**, apertura y confirmación de `RollbackLoanEventModal` llamando a `api.loans.rollbackEvent`, y desglose de adelantos en KPI `Total Ya Pagado`.
3. **Migración local:**
   - Si PostgreSQL local está activo, correr `npm run migration:run --workspace=backend` y verificar exit code `0` (sin ejecutar `db:reset`).

---

## 6. Criterios de Aceptación (Definition of Done)

- [ ] Migración `1786500000000-AddLoanPlanEventsTable.ts` con `up()` (incluyendo backfill idempotente) y `down()` reversibles.
- [ ] Cualquier edición del plan (con o sin cambio de capital) puede revertirse limpiamente en LIFO restaurando cuotas, columnas y saldos contables al centavo.
- [ ] KPIs (`paidPrincipal`, `totalPaid`, `progressPercent`) reflejan fielmente los adelantos de capital desde caja/banco.
- [ ] Danger Zone y `run-seeder.ts` actualizados con `loan_plan_events`.
- [ ] `npm run shared:build && npm run validate && npm run format:check` pasan con 0 errores y 0 warnings.
- [ ] Marcar Sub-Spec 03 como `[x] Completado` en [`00-spec-padre.md`](./00-spec-padre.md).
