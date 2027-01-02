---
spec_id: CW-001
stage: plan
schema_version: 1
status: ready
author_agent: planner
updated_at: '2027-01-01T23:05:00Z'
requires_ui_qa: true
---

# Plan Técnico: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Bounded Contexts y Superficie Impactada

- **Paquete compartido (`shared`):** nuevo motor puro `shared/src/plan-calculator.ts` (resolución de palancas `pmt`/`capital`/`rate`, amortización francesa/0%, capas de cargos incluidos/aparte y overrides manuales, resumen), actualización de esquemas Zod/DTOs en `shared/src/index.ts` (préstamos) y `shared/src/credit-cards.ts` (tarjetas, statements y convergencia de `buildCreditCardInstallmentSchedule`).
- **Bounded contexts backend:**
  - `loans`: `domain/models/loan.model.ts`, `domain/calculators/loan-calculator.ts`, `domain/repositories/loan.repository.ts`, `application/use-cases/{create-loan,update-loan-plan}.use-case.ts`, `application/mappers/loan.mapper.ts`, `infrastructure/persistence/entities/{loan,loan-charge-column,loan-installment}.entity.ts`, `infrastructure/persistence/mappers/loan.mapper.ts`, `infrastructure/persistence/repositories/typeorm-loan.repository.ts`.
  - `credit-cards`: `domain/models/credit-card.model.ts`, `domain/calculators/credit-card-statement-calculator.ts`, `domain/repositories/credit-card.repository.ts`, `application/use-cases/{create-installment-plan,update-installment-plan}.use-case.ts`, `application/services/credit-card-due-interest.service.ts`, `application/mappers/credit-card.mapper.ts`, `infrastructure/persistence/entities/{credit-card-installment-plan,credit-card-installment}.entity.ts`, `infrastructure/persistence/mappers/credit-card.mapper.ts`, `infrastructure/persistence/repositories/typeorm-credit-card.repository.ts`.
  - `reports`: `infrastructure/persistence/queries/typeorm-reports.query.ts` (excluir transacciones ya materializadas de cargos de cuota en tarjetas para evitar doble conteo).
  - `shared/infrastructure/database`: 1 migración TypeORM reversible (`up`/`down`) y actualización de `seeds/helpers/loans-seeder.ts`.
- **Frontend (`frontend`):**
  - Nuevo módulo compartido `frontend/src/components/installment-calculator/` (`UnifiedPlanCalculator`, `LeverControls`, `ChargeRulesPanel`, `PlanScheduleTable`, `PlanScheduleMobileList`, `InstallmentRowSheet`, `PlanSummaryCard`, `StatementPicker`, `RateInput`, `useUnifiedPlanState`).
  - Integración en `frontend/src/components/loans/LoanPlanForm.tsx`, `frontend/src/components/credit-cards/{InstallmentPlansTab,CreditCardInstallmentWizard,InstallmentPlanDetailWorkspace,CreditCardOnboardingForm}.tsx`, `frontend/src/app/credit-cards/[id]/page.tsx` y `frontend/src/components/transactions/QuickTransactionForm.tsx`.
  - CSS utilitario de altura acotada de tabla en `frontend/src/app/globals.css` (sin brackets arbitrarios Tailwind).
  - Referencia visual/matemática solo lectura (fuera del worktree): `/Users/alejandromendieta/Library/Application Support/orca/agy-sessions/6984989c47e2bdab38aa254be139f5f5/brain/7d15d314-9775-404b-a24a-24156c94d4e0/scratch/prototipo-cuotas/{page.tsx,plan-math.ts}`.

## Diseño por Capas

### Shared (`@sistema-contable/shared`)

1. **Motor unificado (`shared/src/plan-calculator.ts`, re-exportado en `shared/src/index.ts`):**
   - Constantes: `DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE = 24`, `DEFAULT_CARD_SUGGESTED_ANNUAL_RATE = 0`.
   - Esquemas Zod y tipos:
     - `PlanLeverSchema = z.enum(['pmt', 'capital', 'rate'])`
     - `PlanChargeKindSchema = z.enum(['fixed', 'pct', 'variable'])`
     - `PlanChargeRuleSchema`: `{ id, name, kind, value (>=0), included (default true), expenseAccountId (uuid optional en borrador / obligatorio al persistir) }`
     - `PlanCalculatorMetaSchema`: `{ solve: PlanLever, typed: { pmt, capital, rate }, suggestedAnnualRate?: number, skipDisbursementEntry?: boolean }`
     - `PlanCellOverrideMap`: `Record<number, Record<string, number | string>>` (claves: `'date'`, `'principal'`, `'interest'`, o `charge.id`).
   - Funciones puras (100% deterministas, respetando `decimalPlaces` 0..4):
     - `roundPlanMoney(value, decimals)` y `addMonthsIso(isoDate, months)`.
     - `buildUnifiedPlan(input)`: implementa exactamente la matriz de `REQ-03` y la semántica de cargos de `REQ-12`:
       - `includedFlat = sum(c.value where c.included && c.kind !== 'pct')`, `includedPct = sum(c.value where c.included && c.kind === 'pct') / 100`.
       - Si `solve !== 'pmt'` y `pmt - includedFlat <= 0`: devuelve `ready: false` con advertencia explícita (`INV-03`).
       - `solve === 'capital'`: calcula valor presente sobre `pmt - includedFlat` y tasa efectiva mensual `rate / 1200 + includedPct`.
       - `solve === 'pmt'`: cuota francesa sobre `capital` y `rate / 1200 + includedPct`, sumando `includedFlat`.
       - `solve === 'rate'`: si `presentValue(base, includedPct, n) < capital`, devuelve `rate = 0` y advertencia; si no, bisección de 60 iteraciones redondeada a 2 decimales.
       - Cronograma fila por fila: última fila absorbe residuo de redondeo para garantizar `sum(principal) === capital` (`INV-01`), con `principal >= 0` (y `> 0` si `capital > 0` salvo override). Cada fila expone `{ date, principal, interest, charges }`.
     - `applyUnifiedPlanOverrides(rows, overrides)`: devuelve filas finales sin mutar `base` (`INV-02`).
     - `getUnifiedRowTotal(row)` y `computeUnifiedPlanSummary(basePlan, finalRows, overrides, charges)`: calcula `capital`, `interest`, `chargesTotal`, `totalPayable`, `manualCapitalDelta = capital - basePlan.capital`, `editedCellsCount`.
   - **Convergencia `credit-cards.ts` (`INV-07`, `REQ-22`):** refactorizar `buildCreditCardInstallmentSchedule` para delegar en `buildUnifiedPlan` (eliminando la rama muerta `ONLY_PMT` cuando `hasInterest: true`) y extender `RawCardInstallmentPlan` + `computeCreditCardStatementChain` + `buildCreditCardPaymentPlanForCard` para incluir cargos custom por cuota (`charges: Record<string, number>` + `chargeRules`) en el total del extracto y flujo proyectado sin duplicar importes incluidos (`INV-03`).
2. **Contratos API Zod (`shared/src/index.ts` y `shared/src/credit-cards.ts`):**
   - `LoanChargeColumnInputSchema` / `LoanChargeColumnDto`: agregar `chargeKind: z.enum(['calc', 'fixed', 'pct', 'variable']).default('fixed')`, `ruleValue: z.number().min(0).default(0)`, `includedInPayment: z.boolean().default(false)`.
   - `LoanInstallmentInputSchema` / `LoanInstallmentDto`: agregar `manualOverrides: z.array(z.string()).optional().default([])`.
   - `CreateLoanRequestSchema`: agregar `isEstimated: z.boolean().optional().default(false)`, `skipDisbursementEntry: z.boolean().optional().default(false)`, `calculatorMeta: PlanCalculatorMetaSchema.nullable().optional()`. En `superRefine`: `disbursementAccountId` solo es obligatorio cuando `openingMode === 'NEW' && !skipDisbursementEntry` (`REQ-07`, `INV-04`).
   - `LoanCapitalAdjustmentTypeSchema`: incluir `'ESTIMATE_CORRECTION'` junto a `'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT'`. `UpdateLoanPlanRequestSchema` agrega `isEstimated?: boolean` y `calculatorMeta?: PlanCalculatorMeta | null`.
   - `CreditCardPlanChargeRuleInputSchema` / `CreditCardPlanChargeRuleDto`: `{ id?, clientKey, name, kind: PlanChargeKind, value, included, expenseAccountId, sortOrder }`.
   - `CreditCardInstallmentRowInputSchema` / `CreditCardInstallmentDto`: agregar `charges?: Record<string, number>` y `manualOverrides?: string[]`.
   - `CreateCreditCardInstallmentPlanRequestSchema` y `UpdateCreditCardInstallmentPlanRequestSchema`: agregar `annualRate`, `isEstimated`, `chargeRules`, `calculatorMeta` y `allowCapitalCorrection?: boolean` en update (`REQ-20`).

### Backend (`domain` → `application` → `infrastructure`)

- **Domain (100% puro, cero TypeORM/NestJS, rutas relativas en `backend/src/`):**
  - `loans/domain/models/loan.model.ts`: añadir `isEstimated`, `calculatorMetaJson` en `Loan`; `chargeKind`, `ruleValue`, `includedInPayment` en `LoanChargeColumn`; `manualOverridesJson` en `LoanInstallment`.
  - `loans/domain/calculators/loan-calculator.ts`: mantener `calculateLoanInstallmentDerived` / `deriveLoanView` puros; `calculateFrenchAmortizationSchedule` delega al motor compartido (`INV-07`).
  - `credit-cards/domain/models/credit-card.model.ts`: añadir `annualRate`, `isEstimated`, `chargeRulesJson`, `calculatorMetaJson` en `CreditCardInstallmentPlan`; `chargesJson`, `manualOverridesJson`, `chargesTransactionIdsJson` en `CreditCardInstallment`.
  - `credit-cards/domain/calculators/credit-card-statement-calculator.ts`: propagar `chargeRules`, `annualRate`, `isEstimated`, `calculatorMeta`, `charges` y `chargesTransactionIds` hacia `RawCardInstallmentPlan` y `collectPostedInterestTransactionIds` (renombrando o extendiendo a posted installment expense tx IDs para evitar duplicados en extractos).
- **Application (casos de uso, `TransactionManager`, `DomainException`, mappers síncronos puros):**
  - `loans/application/use-cases/create-loan.use-case.ts`:
    - Si `openingMode === 'NEW' && parsed.skipDisbursementEntry === true`: no validar ni acreditar cuenta líquida; abrir contra cuenta del sistema `CAPITAL` con descripción `[Préstamo] Apertura estimada · ...` y `isEstimated = true` (`REQ-07`, `INV-04`).
    - Persistir `chargeKind`, `ruleValue`, `includedInPayment` por columna y `manualOverridesJson` por cuota (`REQ-10`).
  - `loans/application/use-cases/update-loan-plan.use-case.ts`:
    - Persistir reglas de columna, `manualOverridesJson`, `isEstimated`, `calculatorMetaJson` al guardar (`REQ-25`).
    - Al detectar `deltaPrincipal !== 0`: si `capitalAdjustment.type === 'ESTIMATE_CORRECTION'` (`REQ-21`, `INV-05`), corregir sin tocar cuentas líquidas: si no hay pagos (`paidInstallments.length === 0`) y el asiento inicial era contra `CAPITAL`, reemplazar limpiamente el asiento inicial (eliminar físico + re-postear con el capital corregido dentro de `SERIALIZABLE` actualizando `initialPrincipal` e `initialTransactionId`); si ya existen pagos o desembolso bancario real, registrar contra `CAPITAL` etiquetado `[Préstamo] Corrección de estimación` sin tocar caja. Mantener `CASH_TRANSFER`/`CATEGORY`/`CAPITAL_ADJUSTMENT` para eventos reales.
  - `loans/application/mappers/loan.mapper.ts` y `credit-cards/application/mappers/credit-card.mapper.ts`: 100% síncronos y puros, proyectando los nuevos campos hacia `LoanDto` y `CreditCardInstallmentPlanDto`.
  - `credit-cards/application/use-cases/create-installment-plan.use-case.ts`:
    - Validar `expenseAccountId` de cada `chargeRule` (activa, `EXPENSE`, no control, no líquida, propiedad de `userId` — `INV-10`).
    - Persistir `annualRate`, `isEstimated`, `chargeRulesJson`, `calculatorMetaJson`, `chargesJson`, `manualOverridesJson`.
  - `credit-cards/application/use-cases/update-installment-plan.use-case.ts`:
    - **Fix `REQ-20` (`INV-05`):** si `plan.isEstimated || parsed.allowCapitalCorrection`, permitir que `newPendingPrincipal !== originalPendingPrincipal`; recalcular `newTotalCapital = lockedPrincipal + newPendingPrincipal` (`> 0`), reemplazar limpiamente `purchaseTransaction` en `SERIALIZABLE` (misma `accountingDate`, `categoryAccountId`, `liabilityAccountId`, preservando `cycleOverride` si existía, y actualizando `purchaseTransactionId` y `totalCapital` sin duplicar deuda). En planes no estimados sin flag, mantener la validación de capital balanceado.
    - Persistir `chargeRulesJson`, `annualRate`, `isEstimated`, `calculatorMetaJson`, `chargesJson` y `manualOverridesJson` en las cuotas pendientes (`REQ-25`).
  - `credit-cards/application/services/credit-card-due-interest.service.ts`:
    - Al materializar cuotas cuyo cierre venció (`closingDate <= todayIso`), además del interés pendiente, materializar cada cargo pendiente de `inst.chargesJson` (usando el `expenseAccountId` de la regla correspondiente en `plan.chargeRulesJson`) registrando los IDs en `inst.chargesTransactionIdsJson` de forma idempotente (nunca duplicar asiento: `REQ-14`, `INV-03`, `INV-05`).
- **Infrastructure (entidades TypeORM, mappers puros, repositorios, queries):**
  - Actualizar entidades y mappers de persistencia en `loans` y `credit-cards`, más `typeorm-reports.query.ts` para incluir `charges_transaction_ids_json` en las exclusiones de doble conteo cuando aplique.
  - Ownership y aislamiento (`INV-10`): todas las queries y validaciones de cuentas/planes/tarjetas mantienen filtro estricto por `userId`.

### Frontend (Next.js 16 + React 19 + Tailwind CSS + Manual de Marca)

- **Arquitectura de componentes (`frontend/src/components/installment-calculator/`):**
  - Todos los componentes interactivos son `'use client'` hojas; las páginas Next.js existentes los montan sin romper SSR/routing.
  - Tokens semánticos estrictos (`bg-background`, `bg-card`, `bg-card-tint`, `bg-brand-gradient`, `border-border`, `text-foreground`, `text-muted-foreground`, `focus-visible:ring-2 focus-visible:ring-ring`), `tabular-nums` en todo monto/tasa/fecha, `font-bold tracking-tight tabular-nums` en cifras destacadas, `rounded-xl`/`rounded-lg`/`rounded-full`. **Cero brackets arbitrarios Tailwind** (`max-h-[65vh]` se reemplaza por clase CSS declarada en `globals.css`, p. ej. `.plan-table-scroll { max-height: 65vh; }`).
  - **Estados y foco (`REQ-05`, `REQ-06`, `REQ-26`, `REQ-27`, `INV-08`):**
    - Estado inicial `"En blanco"` sin importes, tasas ni cuotas precargadas (`REQ-23`), sin badges `Auto` hasta tener plan válido.
    - Único indicador: badge `Auto` + borde punteado lila (`border-dashed border-indigo-400 bg-card-tint`). Cero leyendas ("Escribí lo que sepas…", "Cómo funciona", aviso amarillo, "vacío/supuesto/lo pusiste vos", botón "Calcular", gráfico de flujo de caja).
    - `RateInput`, `MoneyInput`, cantidad de cuotas, cargos y celdas de tabla: borrador local mientras tiene foco (nunca salta a `0` al vaciar), acepta `,` y `.`, normaliza ceros iniciales (nunca `024`), y selecciona el contenido en `onFocus` cuando es `Auto` o `0`.
  - **Cargos custom (`REQ-11`..`REQ-14`):** `ChargeRulesPanel` permite crear/quitar reglas (nombre, categoría con `AccountPickerSheet` en modal filtrado `EXPENSES` + `prioritizeFinancialExpenses`, tipo `Fijo`/`% del saldo`/`Varía`, valor y modo default `Ya está en la cuota` / `Se paga aparte`).
  - **Responsive Mobile First 320px+ (`REQ-16`..`REQ-19`, `INV-09`):**
    - Mobile (`< lg`): `PlanSummaryCard` sticky arriba (`sticky top-0 z-20`) + segmento `Datos` / `Plan (N)` + `PlanScheduleMobileList` (filas `min-h-11` con `#N`, fecha, `✎`, total) que abre `InstallmentRowSheet` inferior para editar capital, interés, cargos (y fecha en préstamos) + "Volver a automático" / "Listo". Touch targets `>= 44px`, sin scroll horizontal ni clipping.
    - Escritorio (`>= lg`): grid 12 cols (`col-span-4` palancas, `col-span-8 sticky top-0` resumen + `PlanScheduleTable` con `#`, `Vence`, `Capital`, `Interés`, columnas custom con icono `Pencil`, `Total` sticky a la derecha, `RotateCcw` `↺` por celda, "Deshacer" y "Todo automático"; sin "a las siguientes" ni "soltar").
- **Integraciones por pantalla (`REQ-01`, `REQ-02`, `REQ-15`, `REQ-20`, `REQ-21`, `REQ-24`):**
  - `LoanPlanForm.tsx`: refactorizado sobre `UnifiedPlanCalculator` (`product="loan"`). En edición conserva cuotas `PAID` bloqueadas, restaura reglas y overrides, y ante cambio de capital muestra primero **"Corregir datos estimados"** (`ESTIMATE_CORRECTION`) si el préstamo es estimado, separado de **"Adelanté desde mi cuenta"** (`CASH_TRANSFER`) y otros ajustes reales (`REQ-21`).
  - `InstallmentPlansTab.tsx` + `app/credit-cards/[id]/page.tsx`: un solo CTA **"Agregar compra en cuotas"** que abre `CreditCardInstallmentWizard` (wrapper de `UnifiedPlanCalculator` `product="card"` con segmento `Ya lo estoy pagando / Compra nueva` y `StatementPicker` que sugiere extracto por fecha de compra o aclara el siguiente extracto en curso: `REQ-02`, `REQ-15`, `INV-06`). `CreditCardOnboardingForm.tsx` reutiliza el mismo wrapper.
  - `InstallmentPlanDetailWorkspace.tsx`: edita cuotas pendientes con `UnifiedPlanCalculator` (`product="card"`, `mode="edit"`), manteniendo bloqueadas las cuotas cerradas/facturadas y enviando `allowCapitalCorrection: true` cuando corrige un plan estimado (`REQ-20`, `REQ-25`).
  - `QuickTransactionForm.tsx`: reemplaza `CreditCardInstallmentsPanel` / `buildInstallmentPlanRequest` ad hoc por el mismo `useUnifiedPlanState` + `LeverControls`/`StatementPicker`/`PlanSummaryCard` compactos (`REQ-24`, `INV-07`).

## Persistencia, Migraciones y Seeds

- **Cambios de esquema DB:** Sí. Crear migración reversible `backend/src/shared/infrastructure/database/migrations/1787300000000-AddUnifiedInstallmentPlanMetadataAndCardCharges.ts` con `up` y `down` completos:
  - `loans`: `ADD COLUMN is_estimated boolean NOT NULL DEFAULT false`, `ADD COLUMN calculator_meta_json jsonb NULL`.
  - `loan_charge_columns`: `ADD COLUMN charge_kind varchar(16) NOT NULL DEFAULT 'fixed'` + `CHECK (charge_kind IN ('calc', 'fixed', 'pct', 'variable'))`, `ADD COLUMN rule_value numeric(18,4) NOT NULL DEFAULT 0`, `ADD COLUMN included_in_payment boolean NOT NULL DEFAULT false`.
  - `loan_installments`: `ADD COLUMN manual_overrides_json jsonb NOT NULL DEFAULT '[]'::jsonb`.
  - `credit_card_installment_plans`: `ADD COLUMN annual_rate numeric(8,4) NOT NULL DEFAULT 0`, `ADD COLUMN is_estimated boolean NOT NULL DEFAULT false`, `ADD COLUMN charge_rules_json jsonb NOT NULL DEFAULT '[]'::jsonb`, `ADD COLUMN calculator_meta_json jsonb NULL`.
  - `credit_card_installments`: `ADD COLUMN charges_json jsonb NOT NULL DEFAULT '{}'::jsonb`, `ADD COLUMN manual_overrides_json jsonb NOT NULL DEFAULT '[]'::jsonb`, `ADD COLUMN charges_transaction_ids_json jsonb NOT NULL DEFAULT '{}'::jsonb`.
  - `down`: elimina cada constraint y columna añadida en orden inverso.
  - Aplicar en desarrollo con `npm run migration:run --workspace=backend` (sin `db:reset` automático).
- **Impacto en seeds:** Sí. Actualizar `backend/src/shared/infrastructure/database/seeds/helpers/loans-seeder.ts` para poblar explícitamente `isEstimated: false`, `chargeKind` (`'calc'` en Interés, `'fixed'` con `ruleValue: 45000`, `includedInPayment: false` en Seguro de Vida) y `manualOverridesJson: []`. `base.scenario.ts` no requiere cambios (no siembra préstamos ni tarjetas). `typeorm-workspace-purge.adapter.ts` no requiere cambios porque no se agregan tablas nuevas.

## Trazabilidad y Plan de Tareas

| Tarea                                                                                                                                                                                                     | Capa / Archivos clave                                                                                                                                                                                                                                   | Cubre (`REQ` / `INV`)                                                                                                                                                                                                                                                        |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1: Motor matemático compartido y esquemas Zod                                                                                                                                                            | `shared/src/plan-calculator.ts`, `shared/src/index.ts`, `shared/src/credit-cards.ts`, `shared/src/__tests__/`                                                                                                                                           | `REQ-01`, `REQ-03`, `REQ-07`, `REQ-08`, `REQ-09`, `REQ-12`, `REQ-14`, `REQ-22`, `INV-01`, `INV-02`, `INV-03`, `INV-07`                                                                                                                                                       |
| T2: Migración TypeORM reversible y actualización de seeds                                                                                                                                                 | `backend/src/shared/infrastructure/database/migrations/1787300000000-*.ts`, `backend/src/shared/infrastructure/database/seeds/helpers/loans-seeder.ts`                                                                                                  | `REQ-10`, `REQ-14`, `REQ-25`, `INV-02`                                                                                                                                                                                                                                       |
| T3: Backend `loans` (modelos, entidades, mappers, create/update con estimados, reglas, overrides y `ESTIMATE_CORRECTION`)                                                                                 | `backend/src/loans/{domain,application,infrastructure}/**`, `backend/test/loans/**`                                                                                                                                                                     | `REQ-07`, `REQ-10`, `REQ-14`, `REQ-21`, `REQ-25`, `INV-01`, `INV-02`, `INV-04`, `INV-05`, `INV-07`, `INV-10`                                                                                                                                                                 |
| T4: Backend `credit-cards` y `reports` (cargos custom, materialización al cierre, reglas/overrides, corrección de estimados)                                                                              | `backend/src/credit-cards/{domain,application,infrastructure}/**`, `backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`, `backend/test/credit-cards/**`                                                                    | `REQ-10`, `REQ-14`, `REQ-15`, `REQ-20`, `REQ-25`, `INV-01`, `INV-02`, `INV-03`, `INV-05`, `INV-06`, `INV-07`, `INV-10`                                                                                                                                                       |
| T5: UI compartida mobile-first `installment-calculator/` + estilos en `globals.css`                                                                                                                       | `frontend/src/components/installment-calculator/**`, `frontend/src/app/globals.css`, `frontend/src/tests/`                                                                                                                                              | `REQ-01`, `REQ-03`, `REQ-04`, `REQ-05`, `REQ-06`, `REQ-07`, `REQ-08`, `REQ-09`, `REQ-11`, `REQ-12`, `REQ-13`, `REQ-15`, `REQ-16`, `REQ-17`, `REQ-18`, `REQ-19`, `REQ-22`, `REQ-23`, `REQ-26`, `REQ-27`, `INV-01`, `INV-02`, `INV-03`, `INV-04`, `INV-06`, `INV-08`, `INV-09` |
| T6: Integración en Préstamos (`LoanPlanForm`)                                                                                                                                                             | `frontend/src/components/loans/LoanPlanForm.tsx`, `frontend/src/tests/{LoansUI,LoanComponentsCoverage}.test.tsx`                                                                                                                                        | `REQ-01`, `REQ-02`, `REQ-07`, `REQ-10`, `REQ-19`, `REQ-21`, `REQ-23`, `REQ-25`, `INV-04`, `INV-05`, `INV-08`, `INV-10`                                                                                                                                                       |
| T7: Integración en Tarjetas (`InstallmentPlansTab`, `CreditCardInstallmentWizard`, `InstallmentPlanDetailWorkspace`, `CreditCardOnboardingForm`, `[id]/page.tsx`) y Carga Rápida (`QuickTransactionForm`) | `frontend/src/components/credit-cards/**`, `frontend/src/app/credit-cards/[id]/page.tsx`, `frontend/src/components/transactions/QuickTransactionForm.tsx`, `frontend/src/tests/{CreditCardsUI,CreditCardWorkspacesCoverage,QuickTransaction*}.test.tsx` | `REQ-01`, `REQ-02`, `REQ-14`, `REQ-15`, `REQ-20`, `REQ-22`, `REQ-23`, `REQ-24`, `REQ-25`, `INV-05`, `INV-06`, `INV-07`, `INV-08`, `INV-09`, `INV-10`                                                                                                                         |

## Estrategia de Pruebas

- **Unitarios `shared` (`>= 80%` S/B/F/L):** matriz completa de palancas (`pmt`, `capital`, `rate`, estado vacío), cargos incluidos vs. aparte (`fixed`, `pct`, `variable`), ejemplo de referencia (`850.000`, 18 cuotas, 24%, seguro `25.000` incluido vs. aparte), advertencia cuando cargos incluidos `>=` cuota, conservación exacta de `sum(principal) === capital` para `decimalPlaces = 0` y `2`, overrides no pisados al recalcular, statements con cargos de cuota sin doble conteo.
- **Unitarios / Integración / E2E `backend` (espejo 1:1 en `backend/test/`, cobertura global `>= 90%` S/L y `95–100%` en `domain/` y calculadores):**
  - `loans`: crear préstamo nuevo estimado con `skipDisbursementEntry: true` (verifica que NO toca cuenta bancaria y debita `CAPITAL`), crear con cargos y overrides y reabrir verificando persistencia intacta, editar préstamo estimado con `ESTIMATE_CORRECTION` (verifica cero asiento ficticio de caja/adelanto) y con `CASH_TRANSFER` real, ownership cross-user (`INV-10`).
  - `credit-cards`: crear plan con cargos custom + categoría `EXPENSE` + overrides, verificar proyección en extractos y cash flow sin doble conteo, materialización idempotente al cierre en `CreditCardDueInterestService`, editar plan estimado redistribuyendo capital → interés (`REQ-20`) verificando actualización limpia sin deuda duplicada, ownership cross-user (`INV-10`).
- **Unitarios `frontend` (Happy DOM, `>= 80%` S/B/F/L):** `RateInput` y `MoneyInput` sin concatenación `024` ni salto a `0` al borrar (`REQ-26`), transiciones de estado `Auto` ↔ usuario (`REQ-05`), `UnifiedPlanCalculator` vacío inicial sin valores inventados (`REQ-23`) ni textos prohibidos (`REQ-27`), supervivencia de overrides al mover palancas (`REQ-08`), `ChargeRulesPanel` con `AccountPickerSheet` (`REQ-11`), `LoanPlanForm` sin preseleccionar `CASH_TRANSFER` (`REQ-21`), `InstallmentPlansTab` con CTA único (`REQ-02`), `QuickTransactionForm` convergente (`REQ-24`).
- **QA Navegador / Playwright E2E:** validar flujos reales en `375px` (y `320px`) + escritorio (`1280px+`) para préstamos (nuevo estimado, en curso con `#7`, cargos incluidos/aparte, edición de estimación), tarjetas (CTA único, selector de extracto con cierre/vencimiento, cargos custom, edición de estimación capital→interés) y carga rápida; comprobar cero scroll horizontal, resumen sticky, bottom sheet por cuota, touch targets `>= 44px` y persistencia tras recarga.

## Riesgos y Decisiones de Diseño

- **Riesgo de complejidad y tamaño en `LoanPlanForm.tsx` (2928 líneas actuales):** refactorizar extrayendo el núcleo a `components/installment-calculator/` en componentes pequeños y cohesivos evita violar SonarJS/jscpd (`< 2%` duplicación) y knip (`0` dead code). Todo código legacy huérfano (`LoanColumnDrawer` u opciones `ONLY_PMT`) debe retirarse o consolidarse para pasar `check:dead-code`.
- **Riesgo de doble conteo en cargos de tarjeta (`INV-03`, `INV-05`):** guardar `chargeRulesJson` en el plan y `chargesJson` + `chargesTransactionIdsJson` en cada cuota sigue el patrón ya probado de `interestAmount` / `interestTransactionId` en `CreditCardDueInterestService`, evitando tablas extra y garantizando idempotencia en cierres y reportes.
- **Riesgo de romper `check:guardrails` con CSS arbitrario:** el prototipo usa `style={{ maxHeight: '65vh' }}` / clases; en producción declarar una utilidad semántica en `globals.css` y respetar estrictamente los tokens del Manual de Marca sin brackets arbitrarios ni colores hex inline.
- **Compatibilidad hacia atrás con préstamos/tarjetas existentes:** todas las columnas nuevas tienen `DEFAULT` seguro (`is_estimated = false`, `charge_kind = 'fixed'`, `manual_overrides_json = '[]'`, `charge_rules_json = '[]'`), de modo que registros previos se abren y editan sin migración destructiva de datos.
