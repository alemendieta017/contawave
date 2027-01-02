---
spec_id: CW-001
stage: review
schema_version: 1
status: changes_requested
author_agent: code-reviewer
updated_at: '2027-01-02T02:46:00Z'
iteration: 2
---

# Revisión de Código Dual-Axis: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Eje 1: Standards (`code-reviewer`)

- **Veredicto:** `REQUEST_CHANGES`
- **Resolución Ciclo 1:** Resueltos correctamente `update-loan-plan.use-case.ts:505-512` (FK `ON DELETE RESTRICT` + test de orden), `collectInstallmentPostedTxIds` en los 6 sitios, `create-credit-card.use-case.ts:436-496` (validación y persistencia de `chargeRules` y campos unificados), `LoanPlanForm.tsx:129-136` (cargos incluidos en `firstTotal`), `sanitizeDecimalDraft` compartido y tope `999.99` en `solveAnnualRate`.
- **Hallazgos (`1 blocker`, `2 major`, `4 nit`):**
  1. **[blocker] `frontend/src/components/transactions/QuickTransactionForm.tsx:194-259, 967, 1031-1059, 1084-1118`** — _`AGENTS.md` §2 (DRY / fuente única de verdad e integridad contable) / Fowler: Duplicated Code_: `ChargeRulesPanel` y `PlanSummaryCard` calculan con `buildUnifiedPlan` + `chargeRules`, pero `buildInstallmentPlanRequest` (`:199`) y la vista previa `computedSchedule` (`:1091`) siguen ejecutando `buildCreditCardInstallmentSchedule` sin cargos y hardcodean `charges: {}` y `manualOverrides: []` (`:256-257`). Además `handleSubmit` omite `chargeRules` en sus dependencias de `useCallback` (`:1031-1059`), enviando un cierre obsoleto `[]`. Los cargos visibles en el resumen nunca se persisten ni materializan en el libro diario.
     - **Remediación:** Eliminar la ruta duplicada `buildCreditCardInstallmentSchedule`; derivar resumen, vista previa `Ver cuotas`, `annualRate`, `isEstimated`, `calculatorMeta` y `installments[].charges` desde una única invocación a `buildUnifiedPlan` (o `useUnifiedPlanState`) e incluir `chargeRules` en las dependencias de `handleSubmit`.
  2. **[major] `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx:145-150` (`frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx:79-85`)** — _Consistencia de estado React tras mutación_: `useUnifiedPlanState` inicializa `useState(initialState)` una sola vez y `InstallmentPlanDetailWorkspace` se renderiza sin `key` ligada al estado del plan. Tras guardar cambios o cancelar cuotas pendientes vía `onUpdated`, los KPIs refrescan pero las palancas/overrides de la calculadora quedan obsoletos.
     - **Remediación:** Pasar una `key` derivada de la versión/snapshot del plan al montar `InstallmentPlanDetailWorkspace` o resincronizar el estado de `calc` cuando cambie `plan`.
  3. **[major] `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx:219-225` (`frontend/src/app/credit-cards/[id]/page.tsx:588`)** — _Integridad de períodos cerrados_: `page.tsx:588` ahora pasa incondicionalmente `closedOpeningStatement` (`isClosed: true`). Cuando `calc.state.isNew === true`, `statementOptions.find((s) => partial.eventDate! <= s.closingDate)` no excluye `s.isClosed`, permitiendo auto-seleccionar un extracto cerrado para una compra nueva.
     - **Remediación:** Excluir `s.isClosed` tanto de las opciones visibles como del emparejamiento por `eventDate` cuando `calc.state.isNew === true`.
  4. **[nit] `backend/src/credit-cards/application/helpers/credit-card-payment-plan-builder.helper.ts:33` y `backend/src/credit-cards/application/use-cases/delete-installment-plan.use-case.ts:58`** — _Estilo de módulos_: `import { collectInstallmentPostedTxIds }` aparece en medio del archivo. Mover al bloque superior de imports.
  5. **[nit] `backend/src/credit-cards/domain/calculators/credit-card-statement-calculator.ts:298-308` vs `backend/src/credit-cards/application/helpers/credit-card-installment.helper.ts:148-160`** — _Fowler: Duplicated Code_: `addInstallmentPostedTxIds` duplica la extracción de IDs de `collectInstallmentPostedTxIds`. Mover el helper puro a `domain/` y reutilizarlo desde `application/`.
  6. **[nit] `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx:108-110`** — _Estado duplicado_: `selectedStatementPeriod` replica `calc.state.statementPeriod` en un `useState` paralelo. Derivar `selectedDueDate` directamente de `calc.state.statementPeriod`.
  7. **[nit] `frontend/src/components/installment-calculator/PlanScheduleTable.tsx:83-85`** — _Juicio de diseño_: `onFocus` invoca `onSaveUndoSnapshot()` incluso si el usuario solo navega con `Tab` sin editar, pisando el snapshot previo de deshacer. Guardar el snapshot perezosamente en el primer cambio de la sesión de foco.

## Eje 2: Spec Compliance (`code-reviewer`)

- **Veredicto:** `REQUEST_CHANGES`
- **Resolución Ciclo 1:** Resueltos correctamente `InstallmentPlanDetailWorkspace.tsx` (migrado a `UnifiedPlanCalculator` con `chargeRules`/`charges`/`manualOverrides` y `allowCapitalCorrection`), `LoanPlanForm.tsx:129-136`, `CreditCardInstallmentWizard.tsx:204-212` (`statementDueOverride` y `purchaseDate`), `useUnifiedPlanState.ts:59-77` (`resolveNextSolveLever`), borradores locales en foco (`UnifiedPlanCalculator.tsx:175-194`, `PlanScheduleTable.tsx:51-91`, `InstallmentRowSheet.tsx:49,98-112`), icono `Pencil` + snapshot de deshacer en escritorio, y propagación/persistencia en onboarding (`CreditCardOnboardingForm.tsx` + `create-credit-card.use-case.ts`). Sin scope creep detectado.
- **Hallazgos (`1 blocker`, `1 major`, `5 nit`):**
  1. **[blocker] `frontend/src/components/transactions/QuickTransactionForm.tsx:199-258, 433, 480, 967, 1031-1059, 1084-1118`** — _`REQ-01`, `REQ-12`, `REQ-14`, `REQ-24`, `REQ-26`, `AC-10`_: _"El formulario de cuotas de la carga rápida de transacciones (`QuickTransactionForm`) debe converger a las mismas reglas, campos y motor de cálculo que el formulario compartido, sin un tercer conjunto de validaciones o comportamientos divergentes."_ `handleSubmit` omite `chargeRules` en las deps de `useCallback` (`:1031-1059`), enviando `[]`; `buildInstallmentPlanRequest` (`:199-214`) y `computedSchedule` (`:1084-1118`) siguen llamando a `buildCreditCardInstallmentSchedule` sin cargos y hardcodean `charges: {}` / `manualOverrides: []` (`:256-257`), descartando en silencio los cargos mostrados en `PlanSummaryCard`. Además conserva `validateInstallmentInterestFields` divergente (`:147-163`), el clamp inline `|| 1` al borrar cantidad (`:433`) y `setWithInterest(false)` al limpiar cuota (`:480`).
     - **Remediación:** Respaldar las cuotas de `QuickTransactionForm` con `useUnifiedPlanState` (o un único `buildUnifiedPlan` para resumen, `Ver cuotas` y payload), poblar `installments[].charges`, agregar `chargeRules` a deps de `handleSubmit`, retirar la validación divergente y mantener borrador local para la cantidad personalizada.
  2. **[major] `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx:114-121, 222` (`frontend/src/app/credit-cards/[id]/page.tsx:588`)** — _`REQ-15`, `INV-06`, `AC-07`_: _"el extracto mostrado debe ser consistente con compras nuevas (sugerido por fecha) y en curso (siguiente extracto no pagado)."_ Al pasar siempre `closedOpeningStatement` desde `page.tsx:588`, `statementOptions[0]` queda con `isClosed: true`; en modo `Compra nueva` (`calc.state.isNew === true`), `StatementPicker` muestra el extracto cerrado y `handlePatch` (`:222`) lo auto-selecciona si `eventDate <= closingDate`.
     - **Remediación:** Filtrar `!s.isClosed` de las opciones y de la sugerencia por fecha cuando `calc.state.isNew === true`, y reubicar al primer ciclo abierto al alternar a `Compra nueva`.
  3. **[nit] `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx:287-297`** — _`REQ-19`, Plan T7_: Las cuotas cerradas/facturadas solo se resumen en un banner de conteo en lugar de listarse en solo lectura. Renderizar las cuotas bloqueadas en solo lectura arriba de la calculadora pendiente.
  4. **[nit] `frontend/src/components/installment-calculator/PlanScheduleTable.tsx:81`** — _`REQ-08`, `AC-04`_: `onStartEdit` se dispara en `onFocus`, sobreescribiendo el snapshot de deshacer al tabular sin editar. Guardar el snapshot solo ante el primer cambio efectivo.
  5. **[nit] `frontend/src/components/installment-calculator/useUnifiedPlanState.ts:32`** — _`REQ-23`, `AC-12`_: `count` sigue prellenado (`12` préstamos / `6` tarjetas) en el estado vacío inicial. Evaluar iniciar vacío con placeholder.
  6. **[nit] `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx:180-184, 357-370`** — _`REQ-14`, `REQ-25`_: El wizard en onboarding no recibe `accounts` (impidiendo crear cargos custom allí) y `getPlanSamplePmt` omite cargos incluidos. Pasar `accounts` si están disponibles e incluir cargos en `samplePmt`.
  7. **[nit] `backend/src/loans/domain/calculators/loan-calculator.ts:130`** — _`INV-07`, Plan T3_: `calculateFrenchAmortizationSchedule` sigue sin delegar en `shared/src/plan-calculator.ts`. Delegar a `buildUnifiedPlan`.

## Veredicto Consolidado

- **Estado final:** `REQUEST_CHANGES`
- **Resumen por eje:**
  - **Standards:** `REQUEST_CHANGES` (`1 blocker`, `2 major`, `4 nit`) — peor hallazgo: ruta duplicada en `QuickTransactionForm` que muestra cargos en resumen pero los descarta al persistir (`charges: {}` + cierre obsoleto de `chargeRules`).
  - **Spec Compliance:** `REQUEST_CHANGES` (`1 blocker`, `1 major`, `5 nit`) — peor hallazgo: falta convergencia real de `QuickTransactionForm` (`REQ-24`/`REQ-14`) con cargos descartados y validación/borrador divergentes.
- **Acciones requeridas antes de QA:** Resolver el blocker y los 2 majors del Eje 1 junto con el blocker y el major del Eje 2 (`QuickTransactionForm`, resincronización de estado en `InstallmentPlanDetailWorkspace` y exclusión de extractos cerrados en modo compra nueva de `CreditCardInstallmentWizard`), ejecutar `npm run validate` y pasar ciclo 3 de revisión.
