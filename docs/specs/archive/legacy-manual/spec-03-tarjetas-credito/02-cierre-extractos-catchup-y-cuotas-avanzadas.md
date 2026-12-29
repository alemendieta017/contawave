# Sub-Spec 02: Cierre y Ajuste de Extractos, Ausencia Prolongada (`Catch-up`), `needs_review` y Cuotas Avanzadas (Decaimiento y Anulación)

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Mockup referencia:** [`docs/mocks/tarjetas-credito-mock.html`](../../mocks/tarjetas-credito-mock.html) (Screen 3, Banners multi-pendiente en Screens 1–2, Modal 3)  
> **Dependencias previas:** [`01-core-tarjetas-y-consumos.md`](./01-core-tarjetas-y-consumos.md) completada.

---

## 1. Objetivo

Completar el flujo operativo mensual y de recuperación del módulo de Tarjetas de Crédito:

1. Tabla `credit_card_transaction_cycle_overrides` para reasignar movimientos de borde (**`Pasar al próximo`** y revertir) en compras, reintegros y pagos sin modificar `transactions.accounting_date`.
2. Página dedicada **`/credit-cards/[id]/statements/[period]`** (alias `/tarjetas/[id]/extractos/[period]`) para cerrar y re-editar extractos en 30 segundos (fechas reales + próximo cierre, edición inline, faltantes, intereses `A1` inline, cargos dinámicos del cierre y ajuste de saldo discreto con selector de 3 cuadritos).
3. Detección automática **`needs_review = true`** cuando se edita o elimina retroactivamente un movimiento `MANUAL` de un extracto ya cerrado desde _Transacciones_ o _Libro Diario_.
4. Flujo de **Ausencia Prolongada** (`>= 2` extractos `PENDING_CLOSE`): camino principal **`Cerrar último extracto` / `Cerrar y poner al día (N)`** marcando anteriores como **`Cerrado al día`** (`closed_by_catchup = true`), alternativa secundaria **`Cerrar mes a mes`**, y regla explícita para intereses `A1` de meses saltados.
5. Operaciones avanzadas de planes en cuotas: **Decaimiento (aceleración total)** y **Anulación / Devolución de compra en cuotas**, ambos con reversión limpia si hubo error.

---

## 2. Base de Datos y Migración TypeORM

Crear migración reversible (`up` y `down`) con timestamp secuencial:

### `credit_card_transaction_cycle_overrides`

- `id` (`uuid` PK)
- `credit_card_id` (`uuid` FK `credit_cards.id` `ON DELETE CASCADE`)
- `transaction_id` (`uuid` `UNIQUE` FK `transactions.id` `ON DELETE CASCADE`)
- `target_statement_period` (`varchar(7)`)
- `created_at` (`timestamptz`)
- Índice: `(credit_card_id, target_statement_period)`.

Actualizar `run-seeder.ts` (`TRUNCATE`), `DeleteUserAccountUseCase` y `FactoryResetUseCase` (aunque `ON DELETE CASCADE` desde `credit_cards` ya limpia en cascada, incluir la tabla explícitamente en el `TRUNCATE` de tests/seeds).

---

## 3. Motor de Cierre, Re-edición, `Catch-up` y `needs_review`

### 3.1 Reasignación de Movimientos de Borde (`Pasar al próximo` / Volver)

- **Endpoint:** `PUT /api/credit-cards/:id/transactions/:transactionId/cycle-override` (`{ targetStatementPeriod: string | null }`).
- **Alcance:** permitido para cualquier movimiento de borde del ciclo — **compras (`PURCHASE`), reintegros (`REFUND`) y pagos (`PAYMENT`)** — sin modificar `transactions.accounting_date` en el Libro Diario.
- Restricción sana: permite mover al ciclo siguiente (`+1`) o volver al ciclo natural (`null` / `-1` si estaba desplazado).
- Al resolver los movimientos del ciclo $P$ en `computeCreditCardStatementFinancials`:
  - Si existe override para `transaction.id`, el movimiento pertenece a `override.target_statement_period` (ignorando la ventana natural).
  - Si no existe override, pertenece al ciclo cuya ventana `(closing_date(P-1), closing_date(P)]` contiene `transaction.accounting_date`.
- Si el cambio afecta a un extracto ya cerrado (`closed_at != NULL`) distinto del que se está editando, marcar ese extracto con `needs_review = true`.

### 3.2 Trigger `needs_review` desde Transacciones / Libro Diario

En `UpdateTransactionUseCase` y `DeleteTransactionUseCase` (y `CreateTransactionUseCase` cuando se carga un asiento retroactivo manual sobre una tarjeta):

- Dentro de la misma transacción `SERIALIZABLE`, verificar si alguno de los `journal_entries` (anteriores o nuevos) toca una cuenta con `controlType === 'CREDIT_CARD'`.
- Si es así, identificar el período de extracto afectado (respetando `credit_card_transaction_cycle_overrides` si existe, o la ventana de `closing_date`) y si ese `credit_card_statement` existe con `closed_at IS NOT NULL`:
  - Marcar `needs_review = true` en ese extracto **sin bloquear la operación ni deshacer `closed_at`**.
- **Regla de alcance:** si el extracto nunca fue cerrado (`closed_at IS NULL`), nunca se marca `needs_review`.

### 3.3 Caso de Uso `CloseOrAdjustStatementUseCase` (`POST /api/credit-cards/:id/statements/:period/close`)

Ejecuta de forma atómica en transacción **`SERIALIZABLE`**:

**Payload recibido:**

- `closingDate`, `dueDate` (obligatorias; `closingDate` no puede invadir `closing_date` de un extracto anterior ya cerrado).
- `nextClosingDate?`, `nextDueDate?` (opcionales; si se informan y el ciclo $P+1$ aún no está cerrado, prevalecen sobre `default_closing_day` / `default_due_day`).
- `minimumPayment?` (opcional, `>= 0`).
- `closingCharges`: array dinámico `[{ id?, concept, expenseAccountId, amount }]` (patrón _Préstamos_; cada `expenseAccountId` validada como cuenta `EXPENSE` operable).
- `installmentInterestOverrides?`: array `[{ installmentId, interestAmount }]` (si el usuario editó inline el interés `A1` de alguna cuota del ciclo).
- `balanceAdjustment?`: opcional `{ bankTotal: number, counterpartType: 'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT', counterpartAccountId?: string | null }` (solo genera asiento si `delta = bankTotal - calculatedTotal != 0`).
- `catchUpOlderPending?`: `boolean` (default `true` cuando el usuario cierra el último extracto existiendo $K \ge 1$ extractos anteriores `PENDING_CLOSE`).

**Pasos atómicos dentro de `SERIALIZABLE`:**

1. **Validar / materializar `credit_card_statements` para $P$:** crear si no existe o cargar si es re-edición (`Ajustar extracto`).
2. **Persistir fechas, `next_*` y `minimumPayment`:** si se informaron `nextClosingDate`/`nextDueDate` y ya existía fila de $P+1$ sin cerrar, actualizar sus fechas también.
3. **Intereses de cuotas `A1` del ciclo actual $P$:**
   - Aplicar cualquier `installmentInterestOverrides` al `interest_amount` de las cuotas `SCHEDULED` del ciclo $P$.
   - Si es re-edición y una cuota ya tenía `interest_transaction_id`, eliminar limpiamente el asiento previo vía `deleteTransactionWithBalances` y regenerar si el nuevo `interest_amount > 0` (con fecha `closingDate`, `originModule = 'CREDIT_CARD'`, `Dr [plan.interestExpenseAccountId || 'Intereses y Cargos Financieros'] / Cr Pasivo Tarjeta`).
4. **Cargos dinámicos del cierre del ciclo $P$:**
   - Si es re-edición y existía `closing_charges_transaction_id`, eliminarlo limpiamente vía `deleteTransactionWithBalances`.
   - Filtrar filas con `amount !== 0`: si hay al menos una fila, emitir **1 asiento compuesto** (`postMultiEntry`, fecha `closingDate`, `originModule = 'CREDIT_CARD'`, `originEntityId = card.id`) debitando cada `expenseAccountId` (o acreditando si algún cargo fuera negativo/bonificación) contra `card.liabilityAccountId`, y guardar `closing_charges_transaction_id` + `closing_charges_json`.
5. **Manejo de meses anteriores pendientes (`catchUpOlderPending === true` y existen $K$ períodos `PENDING_CLOSE` anteriores a $P$):**
   - **Caso A — Hubo `balanceAdjustment` con `bankTotal` informado:** marcar todas las cuotas `A1` aún no asentadas (`interest_transaction_id IS NULL`) de los períodos saltados anteriores a $P$ con **`absorbed_by_catchup = true`** (no se asientan por separado, ya que el `bankTotal` ingresado refleja la realidad acumulada del banco).
   - **Caso B — NO hubo `balanceAdjustment` manual:** asentar automáticamente los intereses `A1` pendientes (`interest_amount > 0 && interest_transaction_id IS NULL`) de cada mes saltado en la **fecha de cierre estimada de su respectivo mes saltado**, preservando el Estado de Resultados histórico y asegurando `Deuda total === Balance General`.
   - Para cada período saltado $Q < P$ en estado `PENDING_CLOSE`: materializar fila en `credit_card_statements` (si no existía) con `closed_at = now`, **`closed_by_catchup = true`**, `needs_review = false`.
6. **Ajuste de saldo opcional (`balanceAdjustment`):**
   - Si es re-edición y existía `balance_adjustment_transaction_id`, eliminarlo limpiamente primero.
   - Recalcular `calculatedTotal` del ciclo $P$ (ya incluyendo los pasos 3–5).
   - Si `balanceAdjustment` fue informado y `Math.abs(delta = bankTotal - calculatedTotal) >= tolerance`:
     - Resolver cuenta contrapartida según el selector de 3 cuadritos:
       - `'CASH_TRANSFER'` → cuenta líquida (`isCashOrBank = true`, `!isControlAccount`).
       - `'CATEGORY'` → cuenta de gasto o ingreso operable (`!isCashOrBank`, `!isControlAccount`).
       - `'CAPITAL_ADJUSTMENT'` → cuenta de sistema `CAPITAL`.
     - Si `delta > 0`: `Dr Contrapartida / Cr Pasivo Tarjeta`.
     - Si `delta < 0`: `Dr Pasivo Tarjeta / Cr Contrapartida`.
     - Emitir 1 único asiento con fecha `closingDate`, `originModule = 'CREDIT_CARD'`, guardar `balance_adjustment_transaction_id` y `balance_adjustment_meta_json`.
7. **Cerrar extracto $P$ y propagar `needs_review` si fue re-edición:**
   - Setear `closed_at = now`, `closed_by_catchup = false`, `needs_review = false`, `last_closed_total = finalTotal`.
   - Si el extracto ya estaba cerrado antes y `finalTotal !== previousClosedTotal`, marcar con `needs_review = true` los extractos posteriores $R > P$ que ya tengan `closed_at IS NOT NULL`.

---

## 4. Acciones Avanzadas de Planes en Cuotas (Decaimiento y Anulación)

### 4.1 Decaimiento de Cuotas (`POST /api/credit-cards/:id/installment-plans/:planId/decay`)

Aceleración total del capital de cuotas futuras al ciclo de la fecha elegida (`decayDate`), descartando intereses futuros no devengados:

- **Validaciones:** `plan.status === 'ACTIVE'` y debe existir al menos 1 cuota `SCHEDULED` en períodos posteriores al ciclo receptor (`targetPeriod`).
- **Ejecución `SERIALIZABLE`:**
  1. Guardar `termination_snapshot_json` con los IDs y datos originales de las cuotas futuras a acelerar (para reversión limpia).
  2. Calcular `acceleratedCapital = SUM(principal_amount de cuotas futuras)`. Marcar esas cuotas futuras con `status = 'ACCELERATED'` (y sus intereses futuros no se asientan nunca).
  3. **NO crear asiento de capital** (el pasivo total ya existe en el Balance General desde el día de la compra).
  4. Si `decayFee > 0` (opcional, con `feeExpenseAccountId` default `"Intereses y Cargos Financieros"`): asentar `Dr [feeExpenseAccountId] / Cr Pasivo Tarjeta` con fecha `decayDate`, `originModule = 'CREDIT_CARD'`, guardar `decay_fee_transaction_id`.
  5. Actualizar el plan: `status = 'DECAYED'`, `terminated_at_date = decayDate`, `terminated_statement_period = targetPeriod`, `accelerated_capital_amount = acceleratedCapital`.
  6. En `computeCreditCardStatementFinancials(targetPeriod)`: inyectar línea `Decaimiento de cuotas — [Descripción]` por `+acceleratedCapital` (y la comisión si hubo); las cuotas `ACCELERATED` dejan de sumar en `Cuotas por vencer`.
  7. Si `targetPeriod` ya estaba cerrado (`closed_at != NULL`), marcar `needs_review = true`.

### 4.2 Anulación / Devolución de Compra en Cuotas (`POST /api/credit-cards/:id/installment-plans/:planId/refund`)

Devolución real del comercio en fecha `refundDate` (con contrapartida default = `plan.category_account_id`, editable a cualquier `EXPENSE`/`INCOME`/`ASSET` no líquida):

- **Validaciones:** `plan.status === 'ACTIVE'`.
- **Ejecución `SERIALIZABLE`:**
  1. Determinar el período receptor `targetPeriod` según `refundDate`.
  2. Separar cuotas del plan en:
     - `billedCapital = SUM(principal_amount de cuotas SCHEDULED con target_statement_period <= targetPeriod)`
     - `futureInstallments = cuotas SCHEDULED con target_statement_period > targetPeriod`
  3. Guardar `termination_snapshot_json` para reversión limpia.
  4. **Asiento contable por el 100% del capital (`total_capital = billedCapital + futureCapital`):**
     `Dr Pasivo Tarjeta (total_capital) / Cr Contrapartida (total_capital)` con fecha `refundDate`, `originModule = 'CREDIT_CARD'`, `touchesCash = false`. Guardar `refund_transaction_id`.
     _(Garantiza que Balance General y Línea Disponible recuperen el 100% del capital original)._
  5. Marcar las `futureInstallments` con `status = 'CANCELLED'`.
  6. Actualizar el plan: `status = 'REFUNDED'`, `terminated_at_date = refundDate`, `terminated_statement_period = targetPeriod`, `refunded_billed_capital = billedCapital`.
  7. En `computeCreditCardStatementFinancials(targetPeriod)`: inyectar línea de **Reintegro / Devolución** (`touchesCash = false`, **NO** en `Pagos realizados`) por **`-billedCapital`** (solo lo ya facturado!).
  8. **Verificación de Invariante:** Ledger `-total_capital` = Extracto `-billedCapital` + Cuotas futuras `-futureCapital` ✅.

### 4.3 Deshacer Limpiamente Decaimiento o Anulación (`POST /api/credit-cards/:id/installment-plans/:planId/undo-termination`)

Siguiendo `spec-00` §5 (corrección limpia sin contra-asientos `REVERSED`):

- Solo disponible si `plan.status IN ('DECAYED', 'REFUNDED')` y existe `termination_snapshot_json`.
- En `SERIALIZABLE`: elimina físicamente `decay_fee_transaction_id` o `refund_transaction_id` vía `deleteTransactionWithBalances`, restaura el `status = 'SCHEDULED'` de las cuotas del snapshot, devuelve `plan.status = 'ACTIVE'`, limpia campos de terminación y marca `needs_review = true` si `terminated_statement_period` ya estaba cerrado.

---

## 5. Interfaz de Usuario (`/credit-cards/[id]/statements/[period]` y Acciones)

1. **Página dedicada `/credit-cards/[id]/statements/[period]`** _(sin modal paralelo; misma página para cierre normal, re-edición, `Cerrar último extracto` y `Cerrar mes a mes`)_:
   - Header con breadcrumb, título contextual (`Cerrar Extracto` / `Ajustar Extracto` / `Revisar Extracto`), badge de estado derivado y progreso (`X de N` en modo mes a mes, o `+K anteriores` en modo catch-up).
   - **Banner contextual** solo si hay múltiples pendientes:
     - Modo catch-up: `K extractos anteriores sin cerrar (Jun – Sep). Al cerrar Octubre se pondrán al día.` + botón secundario `Cerrar mes a mes →`.
     - Modo mes a mes: `X de N pendientes` + botón `Saltar a [Último Mes] →`.
   - **Paso 1 — Fechas del Extracto + Resumen Financiero (en vivo):** fecha de cierre, fecha de vencimiento, próximo cierre/vencimiento opcionales, y panel lateral con el desglose de 8 líneas actualizado en tiempo real (`Pagos realizados` separado de `Reintegros y devoluciones`).
   - **Paso 2 — Movimientos del Ciclo:** buscador, botón `+ Agregar movimiento faltante` (inline, crea transacción `MANUAL`), tabla/cards con:
     - Compras, reintegros y pagos de borde con **`[ Editar ]`** inline (para corregir monto/cotización en 1 clic) y **`[ Pasar al próximo ]`** / **`[ Volver a este ciclo ]`**.
     - Cuotas del mes integradas en el mismo listado: línea de Capital (`Cuota k/N`) + línea de Interés (`Interés cuota k/N` con **`[ Editar ]`** inline si difiere del banco; sin sección separada).
   - **Paso 3 — Cargos del Cierre y Pago Mínimo (patrón dinámico Préstamos):**
     - Precarga 1 fila limpia (`Intereses` / categoría `"Intereses y Cargos Financieros"` / monto editable).
     - Botón `+ Agregar cargo del cierre` para sumar filas libres (`AccountPickerSheet` filtrado a `EXPENSE`) y botón eliminar en filas extra.
     - Campo opcional `Pago mínimo informado por el banco`.
     - En cierre normal (sin pendientes previos): solo enlace discreto `¿El total difiere del banco? Ajustar saldo ▾`.
   - **Paso 4 — `Ajuste de saldo (opcional)` (discreto y colapsado por defecto):**
     - Visible como card neutra colapsada cuando hay pendientes previos (o expandida automáticamente al entrar desde `⚙ Configurar tarjeta → Ajustar saldo al último extracto →`).
     - Al ingresar `Total del extracto según tu banco` con `delta != 0`: despliega dinámicamente el **selector de 3 cuadritos** (`Pagué desde mi cuenta` / `Reintegro o descuento` / `Ajuste contra Capital` [default], adaptando textos según signo de `delta`) + preview del asiento de ajuste.
   - **Sticky footer:** Total del extracto en vivo + `Cancelar` + `Cerrar y salir` (en modo mes a mes) + CTA principal (`Cerrar extracto` / `Cerrar y poner al día (N)` / `Cerrar y seguir con [Siguiente] →` / `Guardar cambios`) con atajo `Ctrl+Enter`.
2. **Visibilidad de ausencias prolongadas en Listado y Ficha:**
   - `1` pendiente → `Pendiente de cierre` + `Cerrar extracto`.
   - `2+` pendientes → en Listado badge `N extractos pendientes` + botón `Cerrar último extracto`; en Ficha abre siempre en el presente con banner breve (`N extractos sin cerrar...`) + CTAs `Cerrar último extracto` y `Cerrar mes a mes`.
3. **Tab 2 (`Compras en Cuotas`):** agregar botones `Devolución / Anulación`, `Decaimiento de cuotas` (modal con fecha + comisión opcional + preview contable), y `Deshacer` limpio en planes `DECAYED` / `REFUNDED`.

---

## 6. Tests Obligatorios y Criterios de Aceptación

1. **Tests Backend (100% cobertura en lógica de cierre y cuotas):**
   - Cierre normal: asienta cargos dinámicos compuestos + intereses `A1`, respeta `nextClosingDate`/`nextDueDate` en $P+1$, verifica `Deuda total === Balance General`.
   - Re-edición de extracto cerrado: reemplaza limpiamente asientos sin `REVERSED` y propaga `needs_review = true` a extractos cerrados posteriores si cambió el total.
   - `needs_review`: editar/eliminar compra `MANUAL` desde `UpdateTransactionUseCase` / `DeleteTransactionUseCase` marca `needs_review = true` solo si el extracto estaba cerrado (`closed_at != NULL`), y volver a cerrar lo limpia.
   - `Pasar al próximo` y reversión en compra, reintegro y pago: no cambia `accounting_date`, mueve correctamente el impacto de ciclo.
   - Catch-up (`Cerrar y poner al día (N)`):
     - Con `bankTotal` (Ajuste de saldo): marca `A1` de meses saltados `absorbed_by_catchup = true`, genera 1 asiento de ajuste, marca anteriores `closed_by_catchup = true`.
     - Sin `bankTotal`: asienta intereses `A1` de meses saltados en la fecha de corte de cada mes saltado y verifica `Deuda total === Balance General`.
   - Decaimiento + Deshacer limpio: no duplica pasivo, acelera capital, descarta intereses futuros, asienta comisión opcional, deshacer restaura bit-a-bit.
   - Anulación/Devolución de plan + Deshacer limpio: asiento contable por 100% capital (`touchesCash = false`), extracto acredita solo `billedCapital` (en Reintegros, NO en Pagos), cuotas futuras canceladas, `Deuda total === Balance General`.
2. **Tests Frontend:** página dedicada de cierre (cierre simple, catch-up, mes a mes, cargos dinámicos, selector 3 cuadritos) y modales de decaimiento/anulación.
3. **Quality Gates:** `npm run shared:build && npm run validate && npm run format:check` en verde.
