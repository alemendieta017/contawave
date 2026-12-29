# Spec 03C: Tarjetas de Crédito — Adelantos en Planificación de Pagos, Ajustes de Saldo como Transacción Manual y UX Transparente de Eliminación

> **Estado:** Lista para revisión e implementación  
> **Specs base que extiende:** [`spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md`](./spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md) y [`spec-03b-tarjetas-credito-evolucion/00-spec-padre.md`](./spec-03b-tarjetas-credito-evolucion/00-spec-padre.md)  
> **Rama de trabajo:** `credit_card_payment_schedule`  
> **¿Requiere migración de BD?** **No** (aprovecha al 100% las tablas y columnas existentes).

---

## 1. Origen, Diagnóstico y Propósito

Esta especificación resuelve **tres defectos concretos de producto y UX** con la arquitectura más simple posible (sin inventar endpoints paralelos ni candados artificiales):

1. **Bug latente en _Planificación de pagos_ (truncamiento silencioso sin adelantos):**
   - Hoy `computeCreditCardPaymentPlan` (`shared/src/credit-cards.ts`) y el preview local de `PaymentPlanningTab.tsx` aplican `effectivePayment = Math.min(debtOfMonth, plannedPayment)`.
   - Cuando el usuario planifica pagar más que **`A pagar`** en un mes (por ejemplo, adelantar `₲ 9.001.977` en Enero cuando `A pagar` es `₲ 0` y la deuda aparece en Febrero, o adelantar pagos con un ingreso extraordinario), el monto se guarda en BD pero se trunca silenciosamente a `0` sin reducir **`A pagar`** de los meses siguientes.
   - Además, `PaymentPlanningTab.tsx` duplica la lógica de cascada localmente en vez de compartir una única función pura desde `@sistema-contable/shared`.

2. **Ajuste de saldo en Tarjetas bloqueado artificialmente como `BALANCE_ADJUSTMENT`:**
   - En _Cuentas_ (`AdjustAccountBalanceUseCase`), ajustar un saldo crea una transacción **`MANUAL`** normal que el usuario puede ver, editar y borrar libremente en _Transacciones_.
   - En _Tarjetas de Crédito_ (`UpdateCreditCardUseCase`), en cambio, Spec 03B etiquetó los ajustes con `originModule: 'BALANCE_ADJUSTMENT'`, dejándolos atrapados por el guardia del Libro Diario (`transaction-guards.ts`) sin ninguna pantalla para editarlos ni borrarlos.
   - **Solución simple:** tratar el ajuste de saldo de tarjeta exactamente igual que en _Cuentas_ — como una **transacción `MANUAL` normal** (editable y borrable desde _Transacciones_ y desde _Movimientos del extracto_), excluyendo únicamente asientos contra `Capital` del cálculo de `Consumos estimados` y desbloqueando cualquier asiento legacy que haya quedado con `originModule: 'BALANCE_ADJUSTMENT'`.

3. **Fricción UX en `Eliminar tarjeta` vs. `Archivar tarjeta`:**
   - El principio contable se mantiene intacto (**Archivar** = tarjeta real que se dejó de usar; **Eliminar** = tarjeta recién creada por error sin transacciones).
   - Sin embargo, en `EditCreditCardModal.tsx` el botón **`Eliminar tarjeta`** desaparece en silencio cuando `!card.canDelete`, sin explicar qué movimiento puntual lo bloquea ni cómo destrabarlo.

> **Alcance explícito sobre `needs_review`:** esta spec **no** modifica ni agrega nuevos disparos sobre `needs_review`; cualquier poda o rediseño de ese mecanismo se evaluará por separado si se decide simplificarlo más adelante.

---

## 2. Invariantes Contables y de Dominio (Innegociables)

1. **Conservación de Flujo de Caja con Adelantos Planificados:**
   - Todo pago planificado explícito (`plannedPayment !== null`) se respeta tal cual (`effectivePayment = plannedPayment`, nunca truncado silenciosamente).
   - El excedente sobre `debtOfMonth` genera saldo a favor (`endingCreditBalance`) que se arrastra a los meses siguientes (`carryCreditIn` / `creditApplied`) reduciendo **`A pagar`** en cascada, igual que una planilla Excel.
   - Cero doble conteo en el mes `ACTUAL` (`M_0`) con pagos reales ya realizados (`paidInWindow0` y `paidAfterClosing1InM0`).
2. **Paridad Bit-a-Bit Backend ↔ Preview Frontend (DRY):**
   - `PaymentPlanningTab.tsx` elimina su cálculo local duplicado y delega al 100% en la función pura compartida `recalculateCreditCardPaymentPlanPreview` en `@sistema-contable/shared`.
3. **Ajuste de Saldo = Transacción `MANUAL` Normal (Coherencia con _Cuentas_):**
   - Todo ajuste generado desde _Editar tarjeta / Editar saldo_ (`UpdateCreditCardUseCase`) se asienta con `originModule: 'MANUAL'` y `originEntityId: null`.
   - Los asientos contra la cuenta sistema `CAPITAL` no se suman a `calendarMonthNetPurchases` (`Consumos estimados`) del mes actual.
   - El **ajuste al cierre del extracto** (`statement.balanceAdjustmentTransactionId`, `originModule: 'CREDIT_CARD'`) permanece intacto bajo el flujo de _Cerrar / Ajustar extracto_.
4. **Seguridad Intacta en `DeleteCreditCardUseCase`:**
   - No se relaja `DeleteCreditCardUseCase`: una tarjeta con transacciones registradas (compras, pagos, reintegros, ajustes de saldo o planes nuevos) sigue bloqueando la eliminación física hasta que el usuario elimine explícitamente esos movimientos (o archive la tarjeta en deuda `0`).
5. **Visibilidad Honesta (`Archivar` vs. `Eliminar`):**
   - El botón **`Eliminar tarjeta`** se renderiza **siempre** en `EditCreditCardModal` (deshabilitado cuando `!card.canDelete`), acompañado de un `deleteBlockReason` concreto y accionable.

---

## 3. Eje 1 — Adelantos de Pago en Planificación a 12 Meses y Caja Proyectada (Opción A)

### 3.1 Cambios de Contrato en `@sistema-contable/shared` (`shared/src/credit-cards.ts`)

1. **Extender `CreditCardPaymentPlanWarningCode`:**
   ```typescript
   export type CreditCardPaymentPlanWarningCode =
     | 'EXCEEDS_CREDIT_LIMIT'
     | 'BELOW_MINIMUM_PAYMENT'
     | 'USAGE_EXCEEDS_Q2_BUDGET'
     | 'UNAPPLIED_CREDIT_BALANCE';
   ```
2. **Extender `CreditCardPaymentPlanRowDto`:**
   ```typescript
   carryCreditIn: number; // Saldo a favor / adelanto que entra al mes (>= 0)
   creditApplied: number; // Saldo a favor aplicado a la deuda del mes (>= 0)
   endingCreditBalance: number; // Saldo a favor remanente al cierre del mes hacia M_{i+1} (>= 0)
   statusLabel: 'TOTALERO' | 'FINANCED' | 'PREPAID' | 'EXCEEDS_LIMIT';
   ```
3. **Extender `CreditCardPaymentPlanResponse`:**
   - Bloque opcional `cascadeBaseState` para preview DRY 100% fiel:
     ```typescript
     cascadeBaseState?: {
       initialCreditBalance: number;
       paidInWindow0: number;
       paidAfterClosing1InM0: number;
       q2BudgetOutflowBaseByPeriod?: Record<string, number>;
     };
     ```
   - En `summary`: agregar `endingCreditBalanceNative: number`.

### 3.2 Matemática Exacta de la Cascada (`runCreditCardPaymentPlanCascade`)

Para cada mes $M_i$ ($i = 0, \dots, N-1$), con estado acumulado `carryFinanced = 0`, `carryPlannedUsage = 0`, `carryCreditBalance = initialCreditBalance`, `earlyPaidForM1 = 0`:

1. **Deuda bruta y aplicación de saldo a favor entrante:**
   - `carryCreditIn = round(carryCreditBalance)`
   - `preCreditDebt = round(max(0, carryFinanced + carryPlannedUsage + baseDue))`
   - `creditApplied = round(min(preCreditDebt, carryCreditIn))`
   - `remainingCreditAfterDebt = round(max(0, carryCreditIn - creditApplied))`
   - `debtOfMonth = round(max(0, preCreditDebt - creditApplied))`

2. **Pago objetivo del mes (`effectivePayment`) — SIN truncamiento silencioso:**
   - Si `plannedPayment !== null`: `effectivePayment = round(max(0, plannedPayment))`
   - Si `plannedPayment === null`: `effectivePayment = debtOfMonth` _(pago total automático)_

3. **Liquidación, emisión a _Caja Proyectada_ y generación de saldo a favor (`creditGenerated`):**
   - **En mes `ACTUAL` ($i = 0$):**
     - `remAfterWin0 = round(max(0, effectivePayment - paidInWindow0))`
     - `appliedLateInM0 = round(min(remAfterWin0, paidAfterClosing1InM0))`
     - `earlyPaidForM1 = round(max(0, paidAfterClosing1InM0 - appliedLateInM0))`
     - `paidAfterClosing = round(paidInWindow0 + appliedLateInM0)`
     - `forecastOutflowNative = round(max(0, remAfterWin0 - appliedLateInM0))`
     - `settled0 = max(effectivePayment, paidAfterClosing)`
     - `endingFinanced = round(max(0, debtOfMonth - settled0))`
     - `creditGenerated = round(max(0, settled0 - debtOfMonth))`
     - `endingCreditBalance = round(remainingCreditAfterDebt + creditGenerated)`
   - **En $i = 1$ (absorbe pagos tempranos tras cierre 1 hechos en $M_0$):**
     - `appliedEarly1 = round(min(effectivePayment, earlyPaidForM1))`
     - `forecastOutflowNative = round(max(0, effectivePayment - appliedEarly1))`
     - `paidAfterClosing = appliedEarly1`
     - `settled1 = max(effectivePayment, earlyPaidForM1)`
     - `endingFinanced = round(max(0, debtOfMonth - settled1))`
     - `creditGenerated = round(max(0, settled1 - debtOfMonth))`
     - `endingCreditBalance = round(remainingCreditAfterDebt + creditGenerated)`
   - **En $i \ge 2$:**
     - `paidAfterClosing = 0`
     - `forecastOutflowNative = effectivePayment`
     - `endingFinanced = round(max(0, debtOfMonth - effectivePayment))`
     - `creditGenerated = round(max(0, effectivePayment - debtOfMonth))`
     - `endingCreditBalance = round(remainingCreditAfterDebt + creditGenerated)`

4. **Saldo proyectado total y alertas suaves:**
   - `projectedTotalBalance = round(endingFinanced - endingCreditBalance + effectivePlannedUsage + futureInstallmentsCapital)`
   - **`EXCEEDS_CREDIT_LIMIT`:** `creditLimit > 0 && projectedTotalBalance > creditLimit + tol`.
   - **`BELOW_MINIMUM_PAYMENT`:** `minimumPayment > 0 && debtOfMonth > tol && (effectivePayment + creditApplied) + tol < min(minimumPayment, preCreditDebt)` _(el adelanto aplicado cuenta hacia el pago mínimo)_.
   - **`USAGE_EXCEEDS_Q2_BUDGET`:** sin cambios.
   - **`UNAPPLIED_CREDIT_BALANCE` (al cerrar la fila final $M\_{N-1}$):** si `endingCreditBalance > tol`, agregar alerta suave (`severity: 'warning'`):
     `"Los pagos planificados superan la deuda proyectada de los próximos ${monthsCount} meses y dejan un saldo a favor al final del período."`
   - **`statusLabel`:**
     1. Si tiene `EXCEEDS_CREDIT_LIMIT` → `'EXCEEDS_LIMIT'`
     2. Si no, y `endingFinanced > tol` → `'FINANCED'`
     3. Si no, y `endingCreditBalance > tol` → `'PREPAID'`
     4. En caso contrario → `'TOTALERO'`

5. **Propagación a $M\_{i+1}$:**
   - `carryFinanced = endingFinanced`, `carryPlannedUsage = effectivePlannedUsage`, `carryCreditBalance = endingCreditBalance`.

#### Tabla de Escenarios Críticos (MUST PASS en tests)

| Escenario                                     | Situación inicial                                       | Input usuario                                         | Resultado esperado en tabla y _Caja Proyectada_                                                                                                                                                           |
| :-------------------------------------------- | :------------------------------------------------------ | :---------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Caso de la captura (adelanto total)**    | Dic `0`, Ene `0`, Feb `9.001.977`                       | Ene `plannedPayment = 9.001.977`, Feb vacío (o `0`)   | **Ene:** `A pagar 0`, `OUTFLOW 9.001.977`, `endingCreditBalance 9.001.977` (`PREPAID`). **Feb:** `creditApplied 9.001.977`, `A pagar 0`, `OUTFLOW 0` (`TOTALERO`). **Mar:** `0`. Total 12m = `9.001.977`. |
| **2. Adelanto parcial**                       | Ene `0`, Feb `9.001.977`                                | Ene `plannedPayment = 4.000.000`, Feb vacío           | **Ene:** `OUTFLOW 4.000.000`, `endingCredit 4.000.000` (`PREPAID`). **Feb:** `creditApplied 4.000.000`, `A pagar 5.001.977`, `OUTFLOW 5.001.977` (`TOTALERO`).                                            |
| **3. Sobrepago sobre mes con deuda**          | Ene `2.000.000`, Feb `5.000.000`                        | Ene `plannedPayment = 4.000.000`                      | **Ene:** `OUTFLOW 4.000.000`, `endingCredit 2.000.000` (`PREPAID`). **Feb:** `A pagar 3.000.000`, `OUTFLOW 3.000.000`.                                                                                    |
| **4. Arrastre multi-mes**                     | Ene `0`, Feb `3M`, Mar `3M`, Abr `3M`                   | Ene `plannedPayment = 9.000.000`                      | **Ene:** `OUTFLOW 9M`, `endingCredit 9M`. **Feb:** `A pagar 0`, `endingCredit 6M`. **Mar:** `A pagar 0`, `endingCredit 3M`. **Abr:** `A pagar 0`, `endingCredit 0`.                                       |
| **5. `M0` pago real + sobrepago planificado** | `M0` deuda `1M`, ya pagó `1.2M` reales, `M1` deuda `1M` | `M0` `plannedPayment = 1.5M`                          | **M0:** `forecastOutflow = 300k`, `endingCredit = 500k` (sin duplicar los `200k` ya sobrepagados). **M1:** `A pagar 500k`, `forecastOutflow = 500k`.                                                      |
| **6. Exceso permanente de 12 meses**          | Deuda 12m = `0`                                         | Ene `plannedPayment = 5.000.000`                      | Emite `OUTFLOW 5M` en Ene, arrastra `endingCredit = 5M` al mes 12 y dispara `UNAPPLIED_CREDIT_BALANCE`.                                                                                                   |
| **7. Adelanto cubre pago mínimo**             | Feb `baseDue 1M`, `minimumPayment 300k`                 | Ene `plannedPayment = 400k`, Feb `plannedPayment = 0` | **Feb:** `creditApplied 400k >= 300k` → **NO** dispara `BELOW_MINIMUM_PAYMENT`; `endingFinanced = 600k` (`FINANCED`).                                                                                     |

### 3.3 Preview DRY en `PaymentPlanningTab.tsx`

1. Exportar `recalculateCreditCardPaymentPlanPreview(basePlan, overrides)` en `shared/src/credit-cards.ts` reutilizando `runCreditCardPaymentPlanCascade`.
2. Reemplazar el loop manual en `PaymentPlanningTab.tsx` por `recalculateCreditCardPaymentPlanPreview(plan, draftItems)` y renderizar `livePlan.warnings` en tiempo real.
3. Feedback visual en tabla (Desktop) y cards (Mobile):
   - **`A pagar`:** si `row.creditApplied > 0`, mostrar debajo en `text-xs text-emerald-700 dark:text-emerald-400 tabular-nums`:
     - Si `row.debtOfMonth === 0`: `Cubierto con adelanto (−${formatCurrency(row.creditApplied, currency)})`
     - Si `row.debtOfMonth > 0`: `−${formatCurrency(row.creditApplied, currency)} de adelanto`
   - **`Saldo financiado`:** si `row.endingCreditBalance > 0`, mostrar debajo en `text-xs text-emerald-700 dark:text-emerald-400 tabular-nums`:
     `A favor: ${formatCurrency(row.endingCreditBalance, currency)}`
   - **Badge `Estado`:** agregar `'PREPAID'` → **`Adelanto`** (`border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300`).
   - **Subtítulo (tuteo sobrio):**
     `"Estima cuánto vas a gastar con la tarjeta y cuánto planeas pagar cada mes para reflejarlo en tu Caja Proyectada. Si dejas el pago vacío, asumimos el pago total del mes; si ingresas un monto mayor, el excedente se aplica como adelanto al mes siguiente."`
   - **Resumen al pie:** usar `livePlan.summary` (agregando `· Saldo a favor final: ...` si `endingCreditBalanceNative > 0`).

---

## 4. Eje 2 — Ajuste de Saldo en Tarjetas como Transacción `MANUAL` Normal

### 4.1 Cambios en Backend

1. **`UpdateCreditCardUseCase` (`backend/src/credit-cards/application/update-credit-card.use-case.ts`):**
   - Registrar **siempre** el asiento del ajuste de saldo con `originModule: 'MANUAL'` y `originEntityId: null` (exactamente igual que `AdjustAccountBalanceUseCase` para cuentas bancarias y efectivo), independientemente de la contrapartida (`CAPITAL_ADJUSTMENT`, `CATEGORY` o `CASH_TRANSFER`).
   - Mantener intactas todas las validaciones de contrapartida (`CAPITAL` / `EXPENSE` vs `INCOME` según signo / `isCashOrBank`) y el `cycleOverride` automático cuando el ajuste se realiza el mismo día de un cierre anticipado.
2. **`credit-card-payment-plan-builder.ts` (`backend/src/credit-cards/application/credit-card-payment-plan-builder.ts`):**
   - Al calcular `calendarMonthNetPurchases` (`Consumos estimados`), excluir las transacciones cuya contrapartida sea la cuenta de sistema `CAPITAL` (`entries.some((e) => e.account?.systemRole === 'CAPITAL')`), además de mantener el guard defensivo `if (tx.originModule === 'BALANCE_ADJUSTMENT') continue;` por compatibilidad con filas legacy.
   - Asegurar que `CardLedgerEntryInput.account` (`backend/src/credit-cards/domain/credit-card.model.ts`) y `CreditCardMapper` / `TypeOrmCreditCardRepository` incluyan `systemRole?: string | null` al cargar transacciones de la tarjeta.
3. **`extractLedgerMovementsForCard` (`backend/src/credit-cards/domain/credit-card-calculator.ts`):**
   - Si la transacción es `MANUAL` contra `CAPITAL` (`primaryCounterpart?.account?.systemRole === 'CAPITAL'`) o un asiento legacy `originModule === 'BALANCE_ADJUSTMENT'`, clasificar `kind = 'BALANCE_ADJUSTMENT'` para mostrar el badge humano `"Ajuste de saldo"` en el extracto, **manteniendo `originModule: 'MANUAL'` en `CreditCardMovementDto` para que conserve el botón de edición y eliminación directa** (`canEditInline: true`).
   - Los ajustes contra categoría de gasto/ingreso o caja/banco se clasifican naturalmente como `PURCHASE`, `REFUND` o `PAYMENT` con `originModule: 'MANUAL'`.
4. **Desbloqueo de asientos legacy `BALANCE_ADJUSTMENT` (`backend/src/ledger/application/transaction-guards.ts`, `DailyView.tsx` y `frontend/src/app/transactions/new/page.tsx`):**
   - En `assertTransactionMutationAllowed`: permitir editar y eliminar transacciones con `tx.originModule === 'BALANCE_ADJUSTMENT'` igual que `MANUAL` (`if (tx.originModule && tx.originModule !== 'MANUAL' && tx.originModule !== 'BALANCE_ADJUSTMENT')`).
   - En `DailyView.tsx` y `frontend/src/app/transactions/new/page.tsx`: tratar `BALANCE_ADJUSTMENT` como editable/eliminable sin candado (evitando dejar atrapado cualquier ajuste creado en producción antes de esta spec).

---

## 5. Eje 3 — UX Transparente de `Eliminar tarjeta` vs. `Archivar tarjeta`

### 5.1 Motivo de Bloqueo Específico (`shared/src/credit-cards.ts` y `credit-card-mapper.ts`)

Agregar helper puro `buildCreditCardDeleteBlockReason` en `shared/src/credit-cards.ts`:

```typescript
export interface CreditCardDeleteBlockContext {
  hasClosedStatements: boolean;
  postedPlanInterests: boolean;
  nonPreexistingPlansCount: number;
  additionalMovementsCount: number;
}

export function buildCreditCardDeleteBlockReason(ctx: CreditCardDeleteBlockContext): string | null;
```

**Reglas de redacción (tuteo sobrio ContaWave):**

1. Si todo es `false` / `0` → retornar `null`.
2. Si `hasClosedStatements || postedPlanInterests`:
   - `"Tiene extractos cerrados y no se puede eliminar. Puedes archivarla cuando su deuda sea 0."`
3. Si no hay extractos cerrados, listar los elementos concretos (sin duplicar los asientos `purchaseTransactionId` de los planes nuevos):
   - `nonPreexistingPlansCount > 0` → `1 compra en cuotas` / `${n} compras en cuotas`
   - `additionalMovementsCount > 0` → `1 movimiento` / `${n} movimientos`
   - Singular (1 ítem total): `"Tiene ${item} registrado. Elimínalo primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0."` (para compra en cuotas: `"Tiene 1 compra en cuotas registrada. Elimínala primero..."`).
   - Plural (2+ ítems): `"Tiene ${items} registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0."`

### 5.2 Botón `Eliminar tarjeta` Siempre Visible (`EditCreditCardModal.tsx`)

En el pie de `frontend/src/components/credit-cards/EditCreditCardModal.tsx`:

1. Mostrar **siempre** el botón **`Eliminar tarjeta`** (ocultarlo solo mientras `confirmDelete === true`), con `disabled={!card.canDelete || submitting}` y `title={card.deleteBlockReason || undefined}`.
2. Mostrar debajo, con tipografía sobria (`text-xs text-muted-foreground space-y-1`), tanto `card.archiveBlockReason` (si está activa y `!canArchive`) como `card.deleteBlockReason` (si `!canDelete`).

---

## 6. Directrices de UX, Copy y Diseño Visual

- **Voz ContaWave:** español neutro con **tuteo sobrio** (`Elimina`, `Edita`, `Puedes`, `Archiva`, `Estima`, `Ingresa`).
- **Glosario oficial:** `Caja Proyectada`, `Pago total`, `Adelanto`, `Saldo a favor`, `Línea disponible`. Cero tecnicismos (`Totalero`, `Rolling Forecast`, `Q2`, `BALANCE_ADJUSTMENT`) en textos visibles.
- **Tokens y accesibilidad:** `font-bold tracking-tight tabular-nums`, `text-right` en importes, `min-h-11`, `focus-visible:ring-2 focus-visible:ring-ring`, `rounded-xl`/`rounded-lg`/`rounded-full`, cero `bg-primary`/`border-primary` en controles, cero brackets arbitrarios y cero scroll horizontal en móvil (`320px+`).

---

## 7. Plan de Pruebas Obligatorio (Espejo 1:1 + Frontend)

### 7.1 Tests Existentes que el Agente Debe Actualizar / Corregir

1. **`backend/test/credit-cards/domain/credit-card-calculator.spec.ts` (líneas ~1533–1596):**
   - El test `Spec 03B Sub-Spec 03: BALANCE_ADJUSTMENT ledger extraction & cycle chain` actualmente espera `originModule: 'BALANCE_ADJUSTMENT'`, `isOverridden: false` y `canEditInline: false`.
   - Actualizarlo para verificar que un asiento `MANUAL` contra `CAPITAL` (y un asiento legacy `BALANCE_ADJUSTMENT`) se clasifica con `kind: 'BALANCE_ADJUSTMENT'` para mostrar el badge humano, pero expone `originModule: 'MANUAL'` y `canEditInline: true` para poder editarse/eliminarse desde _Transacciones_ y _Movimientos del extracto_.
2. **`backend/test/credit-cards/application/update-credit-card.use-case.spec.ts` (líneas ~169–186):**
   - Actualizar el caso `Increase debt with CAPITAL_ADJUSTMENT` para verificar explícitamente que la transacción creada en `h.transactions` tiene `originModule === 'MANUAL'` y `originEntityId === null`, además de mantener `planSnapshot.rows[0].realCardPurchasesInMonth === 0`.
3. **`frontend/src/tests/CreditCardsUI.test.tsx`:**
   - Ajustar cualquier fixture/aserción de `CreditCardPaymentPlanRowDto` que ahora requiera `carryCreditIn`, `creditApplied`, `endingCreditBalance`, `endingCreditBalanceNative` y `statusLabel: 'PREPAID'`.
   - Actualizar cualquier aserción que esperara que el botón `Eliminar tarjeta` no estuviera en el DOM cuando `canDelete === false`.

### 7.2 Nuevos Tests Obligatorios

1. **`backend/test/credit-cards/domain/credit-card-calculator.spec.ts`:**
   - Los 7 escenarios de la tabla de la Sección 3.2 en `computeCreditCardPaymentPlan`.
   - Paridad exacta entre `computeCreditCardPaymentPlan` y `recalculateCreditCardPaymentPlanPreview`.
   - `buildCreditCardDeleteBlockReason` (habilitado, extractos cerrados, 1 movimiento, múltiples movimientos, 1 compra en cuotas, combinación sin doble conteo).
   - `extractLedgerMovementsForCard` clasificando ajuste `MANUAL` contra `CAPITAL` como `kind: 'BALANCE_ADJUSTMENT'` editable (`originModule: 'MANUAL'`, `canEditInline: true`).
2. **`backend/test/credit-cards/application/credit-card-cash-flow.adapter.spec.ts`:**
   - Adelanto planificado en Enero (`9.001.977`) con deuda en Febrero (`9.001.977`) → emite `OUTFLOW` únicamente en **Enero 2027** y `0` en Febrero y Marzo.
3. **`backend/test/credit-cards/application/update-credit-card.use-case.spec.ts`:**
   - Verificar que `balanceAdjustment` (con `CAPITAL_ADJUSTMENT`, `CATEGORY` y `CASH_TRANSFER`) crea transacciones `MANUAL` (`originEntityId: null`) editables/borrables en el Libro Diario, y que un ajuste contra `CAPITAL` no consume `Consumos estimados` (`calendarMonthNetPurchases`).
4. **`backend/test/ledger/application/` (tests de `DeleteTransactionUseCase` / `UpdateTransactionUseCase`):**
   - Verificar que una transacción legacy con `originModule: 'BALANCE_ADJUSTMENT'` ya se puede editar y eliminar limpiamente.
5. **`frontend/src/tests/CreditCardsUI.test.tsx`:**
   - `PaymentPlanningTab`: escribir `9.001.977` en Enero con Febrero en `9.001.977` actualiza en vivo Febrero a `A pagar: ₲ 0` (`Cubierto con adelanto`), muestra `Adelanto` y `A favor: ₲ 9.001.977` en Enero, y muestra `UNAPPLIED_CREDIT_BALANCE` si sobra crédito al final de 12 meses.
   - `EditCreditCardModal`: renderiza siempre el botón `Eliminar tarjeta` (deshabilitado cuando `!canDelete`) con `deleteBlockReason` visible debajo.

---

## 8. Quality Gates de Cierre

```bash
npm run shared:build
npm run validate
npm run format:check
bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh frontend/src/app/credit-cards frontend/src/components/credit-cards
```
