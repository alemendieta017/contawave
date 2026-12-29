# Sub-Spec 03: Planificación de Pagos (12 Meses), `CreditCardCashFlowAdapter`, Absorción Q2 en Rolling Forecast y Puente UX Q4

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Mockup referencia:** [`docs/mocks/tarjetas-credito-mock.html`](../../mocks/tarjetas-credito-mock.html) (Screen 2 [Tab 3], Screen 5)  
> **Dependencias previas:** [`01-core-tarjetas-y-consumos.md`](./01-core-tarjetas-y-consumos.md) y [`02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./02-cierre-extractos-catchup-y-cuotas-avanzadas.md) completadas.

---

## 1. Objetivo

Conectar el módulo de Tarjetas de Crédito con el motor de **Rolling Forecast (`CashFlowStatementForecastUseCase`)** y con **Presupuestos (Cuadrantes 2 y 4)** con precisión matemática y cero doble conteo:

1. Persistencia ligera `credit_card_payment_plans` para guardar `Uso Previsto (+)` y `Pagos Planeados (-)` por mes de vencimiento (sin estimación artificial de intereses rotativos futuros).
2. **Tab 3 `Planificación de Pagos`** en `/credit-cards/[id]` con horizonte de **12 meses** (alineado al Rolling Forecast), operación **Totalero automático (100%)** cuando el usuario deja vacío, y alertas suaves no bloqueantes (línea de crédito, pago mínimo y presupuesto Q2).
3. Adaptador **`CreditCardCashFlowAdapter`** implementado sobre `CashFlowCommitmentSource` + parche quirúrgico en `CashFlowStatementForecastUseCase` para:
   - Absorber presupuesto Q2/Q3 por compras reales con tarjeta (`touchesCash = false`) en el mes `ACTUAL`.
   - Evitar doble conteo de pagos realizados (`touchesCash = true`) frente al extracto pendiente del mes `ACTUAL`.
   - Aplicar `Uso Previsto (+)` como tope mensual en `ACTUAL` y como `INFLOW` de pasivo en meses `PROYECTADO`.
4. **Puente UX oficial en Presupuestos Q4** (`BudgetAccountModal` + banner en la matriz de presupuestos Q4) dirigiendo al usuario a `Planificación de Pagos`.

---

## 2. Base de Datos y Migración TypeORM

Crear migración reversible (`up` y `down`) con timestamp secuencial:

### `credit_card_payment_plans`

- `id` (`uuid` PK)
- `credit_card_id` (`uuid` FK `credit_cards.id` `ON DELETE CASCADE`)
- `due_period` (`varchar(7)`, formato `YYYY-MM`, representa el mes del vencimiento)
- `planned_usage` (`numeric(18,4)` default `0`, `CHECK >= 0`, moneda nativa de la tarjeta)
- `planned_payment` (`numeric(18,4) NULL`, `CHECK IS NULL OR >= 0`, `NULL` = Totalero automático 100%, moneda nativa)
- `updated_at` (`timestamptz`)
- Constraint: `UNIQUE (credit_card_id, due_period)`.

Actualizar `run-seeder.ts` (`TRUNCATE`), `DeleteUserAccountUseCase` y `FactoryResetUseCase`.

---

## 3. Matemática Oficial de Planificación y Rolling Forecast (Cero Doble Conteo)

> **Decisión arquitectónica cerrada:** NO existe estimación de tasa de interés rotativo futuro. El Rolling Forecast proyecta únicamente deuda real acumulada, cuotas agendadas, `Uso Previsto (+)` y `Pagos Planeados (-)`. Los intereses reales de financiación se cargan cuando llega el extracto bancario.

### 3.1 Parche en `CashFlowStatementForecastUseCase` — Absorción de Presupuesto Q2/Q3 en Mes `ACTUAL`

Actualmente en [`backend/src/application/reports/cash-flow-statement.use-case.ts`](../../../backend/src/application/reports/cash-flow-statement.use-case.ts#L467-L473), la línea `if (!touchesCash) continue;` omite por completo las transacciones con tarjeta antes de actualizar `absorbedBudgetOutflowMap`.

**Cambio exacto para meses `ACTUAL`:**
Antes del `if (!touchesCash) continue;`, si `!touchesCash` y alguna línea de la transacción toca una cuenta con `controlType === 'CREDIT_CARD'` (excluyendo asientos de apertura `opening_transaction_id`, ajustes de saldo `balance_adjustment_transaction_id`, intereses/cargos de cierre y decaimientos):

- Si la línea de la tarjeta es `CREDIT` (compra en 1 pago o compra en N cuotas): por cada contrapartida `DEBIT` en cuenta de tipo `EXPENSE` o `ASSET` (no líquida), sumar `entry.amountBase` a `absorbedBudgetOutflowMap[counterpartAccountId]`.
- Si la línea de la tarjeta es `DEBIT` (reintegro o devolución/anulación `touchesCash = false`): por cada contrapartida `CREDIT` en cuenta `EXPENSE` o `ASSET`, restar `entry.amountBase` de `absorbedBudgetOutflowMap[counterpartAccountId]` (piso `0` al restar del presupuesto).
- Mantener intacto el `continue` inmediatamente después para que las compras sin caja **jamás** se sumen a `execOutflowMap` ni alteren `realCashNetFlow` del mes `ACTUAL`.

**Resultado verificado:**

- Presupuesto _Alimentación_ Oct = `₲ 2.000.000`. Compra con Visa el 12/10 = `₲ 450.000`. Reintegro Super el 15/10 = `-₲ 90.000`.
- En Oct (`ACTUAL`), presupuesto remanente de _Alimentación_ en Flujo de Caja = `2.000.000 − 360.000 = ₲ 1.640.000`.
- En Nov (`PROYECTADO`), `Pasivo Visa` emite `OUTFLOW = ₲ 360.000`.
- Salida total de caja entre Oct + Nov = `₲ 2.000.000` exactos (cero doble conteo).

### 3.2 Motor Puro de Planificación a 12 Meses (`computeCreditCardPaymentPlan` en `@sistema-contable/shared`)

Para una tarjeta `ACTIVE` $C$ y un horizonte de 12 meses consecutivos $M_0, M_1, \dots, M_{11}$ iniciando en el mes calendario actual (`todayIso.substring(0, 7)`):

Para cada mes de vencimiento $M_i$ (asociado a su extracto $P_i$ cuyo `due_date` cae en $M_i$):

1. **Deuda base del extracto $P_i$ (`baseDue`):**
   - Para el extracto más próximo por vencer (ej. $P_0$ cerrado o pendiente de cierre que vence en $M_0$): `max(0, totalStatement(P_0))` _(ya incluye saldo financiado anterior + compras + cuotas + cargos reales de $P_0$)_.
   - Para el ciclo actualmente abierto ($P_1$ que vence en $M_1$): solo la actividad nueva real ya cargada en $P_1$ (compras 1 pago netas de reintegros + capital e interés `A1` de cuotas de $P_1$ + cargos ya cargados), **sin** volver a sumar `Saldo cierre anterior` porque el arrastre se controla mediante `carryFinanced` de la fila anterior.
   - Para ciclos futuros ($P_2 \dots P_{11}$): suma de `principal_amount + interest_amount` de todas las cuotas `SCHEDULED` cuyo `target_statement_period === P_i`.
2. **Arrastre de saldo y uso previsto (`debtOfMonth`):**
   $$\text{debtOfMonth}(M_i) = \max\Big(0,\; \text{carryFinanced}(M_{i-1}) + \text{carryPlannedUsage}(M_{i-1}) + \text{baseDue}(M_i)\Big)$$
   _(Sin ningún recargo inventado por tasa rotativa)._
3. **Pago objetivo del mes (`effectivePayment`):**
   - Si el usuario cargó `planned_payment != null`: `effectivePayment = min(debtOfMonth, planned_payment)`.
   - Si `planned_payment == null` (por defecto): `effectivePayment = debtOfMonth` (**Modo Totalero 100%**).
4. **Remanente a emitir en mes `ACTUAL` ($M_0$) — Regla Anti-Doble-Conteo:**
   - Calcular `paidAfterClosing` = suma de todos los pagos reales (`DEBIT` a $L_C$ con `touchesCash = true`) ocurridos en `(closing_date(P_0), closing_date(P_1)]`.
   - `forecastOutflowNative(M_0) = max(0, effectivePayment(M_0) - paidAfterClosing)`.
   - **Caso vencimiento vencido en mes `ACTUAL` (`today > due_date(P_0)`):** si quedó remanente impago (`forecastOutflowNative(M_0) > 0`) y el usuario no ingresó un `planned_payment` menor, se **mantiene** ese remanente en el mes `ACTUAL` hasta que cierre el ciclo siguiente (evitando que desaparezca del forecast por un atraso de días).
   - Para meses futuros ($i \ge 1$): `forecastOutflowNative(M_i) = effectivePayment(M_i)`.
5. **`Uso Previsto (+)` en mes `ACTUAL` vs `PROYECTADO`:**
   - En el mes `ACTUAL` ($M_0$): sea `realCardPurchasesInMonth` = suma de compras netas con esta tarjeta en el mes calendario $M_0$ (`touchesCash = false`, neto de reintegros).
     $$\text{effectivePlannedUsage}(M_0) = \max\big(0,\; \text{planned\_usage}(M_0) - \text{realCardPurchasesInMonth}\big)$$
     _(Regla de tope mensual: evita duplicar tanto el `INFLOW` compensatorio de este mes como la deuda del mes próximo)._
   - En meses `PROYECTADO` ($i \ge 1$): `effectivePlannedUsage(M_i) = planned_usage(M_i)`.
6. **Cierre de la fila $M_i$:**
   - Para $M_0$: `endingFinanced(M_0) = max(0, debtOfMonth(M_0) - max(effectivePayment(M_0), paidAfterClosing))`.
   - Para $i \ge 1$: `endingFinanced(M_i) = max(0, debtOfMonth(M_i) - effectivePayment(M_i))`.
   - `projectedTotalBalance(M_i) = endingFinanced(M_i) + effectivePlannedUsage(M_i) + futureInstallmentsCapital(after P_i)`.
   - Propagar `carryFinanced = endingFinanced(M_i)` y `carryPlannedUsage = effectivePlannedUsage(M_i)` a $M_{i+1}$.

### 3.3 Emisión de `ScheduledCashFlowItem` desde `CreditCardCashFlowAdapter`

Implementar `CreditCardCashFlowAdapter implements CashFlowCommitmentSource` e inyectarlo como `@Optional()` en `CashFlowStatementForecastUseCase` (sumándolo junto a `commitmentCashFlowAdapter` y `loanCashFlowAdapter`, **NO** en `GetBudgetControlUseCase` porque el gasto Q2 ya se contabiliza por devengo en `JournalEntry` y la cuenta pasivo de tarjeta no forma parte de Control Presupuestario):

Por cada tarjeta `ACTIVE` y cada mes $M_i$ cuyo `dueDate` o fecha del mes cae en `[startDate, endDate]`:

1. **Si `forecastOutflowNative(M_i) > 0`:**
   - Emitir `ScheduledCashFlowItem`:
     - `direction: 'OUTFLOW'`
     - `dueDate: statementDueDate(M_i)`
     - `periodName: M_i`
     - `amount: roundMoney(forecastOutflowNative(M_i) * rateToBase)`
     - `categoryAccountId: card.liabilityAccountId`
     - `controlAccountId: card.liabilityAccountId`
     - `sourceType: 'CREDIT_CARD'`
     - `sourceId: `${card.id}:${M_i}:outflow``
     - `label: `${card.name} · Pago estimado (${M_i})``
2. **Si `effectivePlannedUsage(M_i) > 0`:**
   - Emitir `ScheduledCashFlowItem`:
     - `direction: 'INFLOW'` _(Entradas de Activo/Pasivo Q4 — compensa el presupuesto de gastos Q2 que se financiará con tarjeta ese mes)_
     - `dueDate: `${M_i}-01``*(o`todayIso`si es`ACTUAL`)\*
     - `periodName: M_i`
     - `amount: roundMoney(effectivePlannedUsage(M_i) * rateToBase)`
     - `categoryAccountId: card.liabilityAccountId`
     - `controlAccountId: card.liabilityAccountId`
     - `sourceType: 'CREDIT_CARD'`
     - `sourceId: `${card.id}:${M_i}:usage``
     - `label: `${card.name} · Uso previsto (${M_i})``

> **Garantía de Saldo a Favor:** si un extracto tiene `totalStatement < 0` (saldo a favor), `Math.max(0, ...)` garantiza que jamás se emita un `OUTFLOW` negativo al Rolling Forecast.

---

## 4. Casos de Uso y Endpoints REST

| Endpoint                                           | Caso de Uso                          | Comportamiento                                                                                                                                                                                                                                     |
| :------------------------------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/credit-cards/:id/payment-plan?months=12` | `GetCreditCardPaymentPlanUseCase`    | Calcula y retorna las 12 filas proyectadas (en moneda nativa y base), resumen del horizonte y alertas suaves (`EXCEEDS_CREDIT_LIMIT`, `BELOW_MINIMUM_PAYMENT`, `USAGE_EXCEEDS_Q2_BUDGET`).                                                         |
| `PUT /api/credit-cards/:id/payment-plan`           | `UpsertCreditCardPaymentPlanUseCase` | Recibe `{ items: [{ duePeriod, plannedUsage, plannedPayment }] }` (permite actualizar 1 celda o múltiples, o `resetToTotalero` borrando filas de `credit_card_payment_plans`), persiste en transacción y devuelve el plan recalculado de 12 meses. |

---

## 5. Interfaz de Usuario

1. **Tab 3 `Planificación de Pagos` en `/credit-cards/[id]`:**
   - Cabecera concisa explicando que **`Uso Previsto (+)`** compensa gastos presupuestados en Q2 y **`Pagos Planeados (-)`** controla cuándo sale efectivo del banco, operando en **Modo Totalero (100%)** por defecto (sin toggle ni campo de tasa estimada).
   - **Alertas suaves (nunca bloqueantes):**
     - `Supera línea`: cuando `projectedTotalBalance > card.creditLimit`.
     - `Pago menor al mínimo`: en el extracto próximo cuando `effectivePayment < minimumPayment`.
     - `Uso Previsto > egresos presupuestados`: informativo cuando `plannedUsage` supera los egresos Q2 presupuestados del usuario en ese mes.
   - Botón `Resetear a Totalero (100%)`.
   - **Tabla 12 meses (Desktop) / Cards apiladas (Mobile, cero scroll horizontal):**
     Columnas: `Mes (Venc.)` (con badge `ACTUAL` / `PROYECTADO`), `Deuda del Mes`, `Uso Previsto (+)` (input `inputMode="numeric"` / `"decimal"` según `decimalPlaces`), `Pagos Planeados (-)` (placeholder con el total automático totalero), `Saldo Financiado`, `Estado / Línea` (`Totalero ✓` / `Financiado` / `Supera línea`).
   - Footer con resumen del horizonte 12m (`+X uso previsto · -Y pagos planeados`).
2. **Puente UX oficial en Presupuestos Q4:**
   - En la sección **Cuadrante 4 (Deudas y Financiación)** de `/budgets/matrix`: banner discreto `💳 ¿Planificar uso o pagos de tu Tarjeta de Crédito?` con CTA `Ir a Tarjetas →` (`/credit-cards` o directa a la ficha/tab planificación si tiene 1 tarjeta).
   - Dentro de **`BudgetAccountModal.tsx`** (al abrir Q4): cuentas con `capabilities.allowManualBudget === false` no aparecen en el selector, y se muestra el bloque puente `¿Buscabas planificar tu Tarjeta de Crédito? → Ir a Planificación de Pagos`.

---

## 6. Tests Obligatorios y Criterios de Aceptación

1. **Unit tests (`@sistema-contable/shared` + `CreditCardCashFlowAdapter`):**
   - 100% cobertura en `computeCreditCardPaymentPlan`: totalero por defecto, financiación parcial multi-mes sin tasa inventada, `Uso Previsto (+)` trasladando deuda al mes siguiente, alertas de línea/mínimo/presupuesto, saldo a favor truncado a `0`.
   - Anti-doble-conteo mes `ACTUAL`: pago adelantado antes de fin de mes (`28/10`), pago parcial en mes de vencimiento (`05/11`), pago total, sobrepago, y vencimiento vencido con remanente impago mantenido hasta próximo cierre.
   - Tope mensual de `Uso Previsto (+)` en mes `ACTUAL`: `plannedUsage = 2M` con `530k` ya gastados emite solo `1.47M` de `INFLOW` y traslada `2M` total (no `2.53M`) al mes siguiente.
2. **Integration tests (`get-cash-flow.use-case.spec.ts`):**
   - Compra con tarjeta (`touchesCash = false`) en mes `ACTUAL` absorbe presupuesto Q2 de _Alimentación_ (y reintegro lo revierte) sin inflar `EjecutadoEnCaja` y con `OUTFLOW` exacto en el mes de vencimiento.
   - `Uso Previsto (+)` en mes `PROYECTADO` emite `INFLOW` en Cuadrante 4 compensando Q2 de ese mes y `OUTFLOW` en el mes siguiente.
   - Multi-moneda: tarjeta USD convierte correctamente `OUTFLOW` e `INFLOW` a moneda base usando `rateToBase`.
3. **Frontend tests:** Tab `Planificación de Pagos` (12 filas, edición inline, reset totalero, alertas suaves) y Puente UX en `BudgetAccountModal.test.tsx`.
4. **Quality Gates:** `npm run shared:build && npm run validate && npm run format:check` en verde.
