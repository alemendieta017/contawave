---
spec_id: CW-001
stage: review
schema_version: 1
status: approved
author_agent: code-reviewer
updated_at: '2027-01-02T02:56:00Z'
iteration: 3
---

# Revisión de Código Dual-Axis: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Eje 1: Standards (`code-reviewer`)

- **Veredicto:** `APPROVE`
- **Resolución Ciclo 2 (`cf1ff1f`):** Resueltos correctamente el blocker 1 (`QuickTransactionForm.tsx`: ruta única `useMemo(buildUnifiedPlan)` alimentando validación, resumen, vista previa y payload con `chargeRules`/`installments[].charges`, más `chargeRules` y `unifiedPlan` en dependencias de `handleSubmit`), major 2 (`frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx:78-95`: `key={planKey}` resincroniza `InstallmentPlanDetailWorkspace` tras mutaciones), major 3 (`CreditCardInstallmentWizard.tsx:205-236`: exclusión de extractos cerrados en modo compra nueva y reubicación al primer ciclo abierto al alternar) y nits 4, 6 y 7 (imports movidos al inicio, estado `selectedStatementPeriod` eliminado y snapshot de deshacer perezoso vía `snapshotSavedRef` en `PlanScheduleTable.tsx:52-104`).
- **Hallazgos (`0 blocker`, `0 major`, `3 nit`):**
  1. **[nit] `frontend/src/components/transactions/QuickTransactionForm.tsx:767-768, 806-807, 819`** — _`AGENTS.md` §2 (DRY)_: Los días fallback de cierre/vencimiento difieren entre `upcomingCardPeriods` (`24`/`10`) y `statementOptions` (`20`/`5`), y `handleSubmit` vuelve a calcular `effectiveFirstPeriod` ya derivado en `:819`.
     - **Remediación:** Unificar constantes fallback y reutilizar `effectiveFirstPeriod` del alcance del componente.
  2. **[nit] `frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx:78-95` (`InstallmentPlanDetailWorkspace.tsx:194-196`)** — _Ciclo de vida de estado React_: Remontar `InstallmentPlanDetailWorkspace` vía `key={planKey}` al recibir `onUpdated` descarta inmediatamente el aviso transitorio `savedNotice` (`Cambios guardados.`).
     - **Remediación:** Elevar opcionalmente el aviso de guardado a `page.tsx` si se desea conservar el feedback visual tras refrescar el plan.
  3. **[nit] `backend/src/credit-cards/domain/calculators/credit-card-statement-calculator.ts:298-308` vs `backend/src/credit-cards/application/helpers/credit-card-installment.helper.ts:148-160`** — _Fowler: Duplicated Code (arrastrado de Ciclo 2)_: `addInstallmentPostedTxIds` replica la extracción de IDs de `collectInstallmentPostedTxIds`.
     - **Remediación:** Compartir un único helper puro en `domain/`.

## Eje 2: Spec Compliance (`code-reviewer`)

- **Veredicto:** `APPROVE`
- **Resolución Ciclo 2 (`cf1ff1f`):** Resueltos correctamente el blocker 1 (`QuickTransactionForm.tsx`: convergencia sobre una única invocación a `buildUnifiedPlan`, persistencia de `chargeRules` e `installments[].charges`, eliminación de `buildCreditCardInstallmentSchedule` y `validateInstallmentInterestFields`, borrador local `countDraft` sin clamp `|| 1`), major 2 (`CreditCardInstallmentWizard.tsx`: exclusión de extractos cerrados en opciones y emparejamiento por `eventDate` cuando `isNew === true`, con reubicación al alternar desde en curso) y nit 4 (`PlanScheduleTable.tsx`: snapshot de deshacer solo en el primer cambio efectivo). Sin scope creep detectado.
- **Hallazgos (`0 blocker`, `0 major`, `5 nit`):**
  1. **[nit] `frontend/src/components/transactions/QuickTransactionForm.tsx:413-420, 832`** — _`REQ-05`, `REQ-24`_: Tras escribir una `Cuota mensual` (`withInterest = true`, `interestInputMode = 'PMT'`), vaciar el campo (`raw === ''`) mantiene `solve: 'rate'` con `pmt: 0`, dejando `unifiedPlan.ready === false` en lugar de devolver la cuota a `Auto`.
     - **Remediación:** Condicionar `isPmtTyped` y `solve === 'rate'` a `Number(totalInstallmentAmount || 0) > 0` (o volver `interestInputMode` a `'RATE'` al vaciar).
  2. **[nit] `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx:287-297`** — _`REQ-19`, Plan T7_: Las cuotas cerradas/facturadas se resumen en un banner de conteo en vez de listarse en solo lectura arriba de la calculadora pendiente.
     - **Remediación:** Renderizar las cuotas bloqueadas en solo lectura sobre el cronograma pendiente.
  3. **[nit] `frontend/src/components/installment-calculator/useUnifiedPlanState.ts:32`** — _`REQ-23`, `AC-12`_: El estado vacío inicial mantiene `count` prellenado (`12` préstamos / `6` tarjetas).
     - **Remediación:** Evaluar iniciar vacío con placeholder.
  4. **[nit] `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx:180-184, 357-370`** — _`REQ-14`, `REQ-25`_: El wizard en onboarding no recibe `accounts` (impidiendo agregar cargos custom allí) y `getPlanSamplePmt` omite cargos incluidos.
     - **Remediación:** Pasar `accounts` cuando estén disponibles e incluir cargos en `samplePmt`.
  5. **[nit] `backend/src/loans/domain/calculators/loan-calculator.ts:130`** — _`INV-07`, Plan T3_: `calculateFrenchAmortizationSchedule` aún no delega en `shared/src/plan-calculator.ts`.
     - **Remediación:** Delegar en `buildUnifiedPlan`.

## Veredicto Consolidado

- **Estado final:** `APPROVE`
- **Resumen por eje:**
  - **Standards:** `APPROVE` (`0 blocker`, `0 major`, `3 nit`) — peor hallazgo: nit DRY en fallbacks de ciclo y variable sombreada en `QuickTransactionForm.tsx`.
  - **Spec Compliance:** `APPROVE` (`0 blocker`, `0 major`, `5 nit`) — peor hallazgo: nit en `QuickTransactionForm.tsx` al vaciar `Cuota mensual` tras escribirla.
- **Acciones requeridas antes de QA:** Ninguna bloqueante; listo para avanzar a etapa QA.
