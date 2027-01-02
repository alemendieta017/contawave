---
spec_id: CW-001
stage: impl
schema_version: 1
status: ready
author_agent: implementer
updated_at: '2027-01-02T04:42:00Z'
iteration: 9
---

# Resumen de Implementación: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Resumen Ejecutivo

Se implementó el motor matemático compartido `plan-calculator.ts` en `@sistema-contable/shared`, la migración TypeORM reversible y actualización de seeds, la persistencia y casos de uso backend de `loans`, `credit-cards` y `reports`, y la nueva experiencia mobile-first `UnifiedPlanCalculator` integrada en `LoanPlanForm`, `CreditCardInstallmentWizard`, `InstallmentPlansTab`, `InstallmentPlanDetailWorkspace`, `app/credit-cards/[id]/page.tsx` y `QuickTransactionForm` (dando cobertura a `REQ-01`..`REQ-27` e `INV-01`..`INV-10`).

Se eliminó la opción muerta `ONLY_PMT`, los valores ficticios iniciales en los formularios, las leyendas prohibidas, los botones separados en tarjetas y el bloqueo de corrección de estimaciones tanto en préstamos (`ESTIMATE_CORRECTION` / `skipDisbursementEntry`) como en tarjetas (`allowCapitalCorrection` / `isEstimated`).

## Mapa de Cambios

| Archivo                                                                                                                  | Acción     | Propósito                                                                                                                                                                                                                                              |
| :----------------------------------------------------------------------------------------------------------------------- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/src/plan-calculator.ts`                                                                                          | Creado     | Motor puro unificado (palancas, cargos incluidos/aparte/pct/variable, overrides, resumen) y esquemas Zod.                                                                                                                                              |
| `shared/src/index.ts`                                                                                                    | Modificado | Re-export de `plan-calculator`, `ESTIMATE_CORRECTION`, `isEstimated`, `skipDisbursementEntry`, `chargeKind`/`ruleValue`/`includedInPayment`, `manualOverrides`; `z.input` en tipos de request.                                                         |
| `shared/src/credit-cards.ts`                                                                                             | Modificado | `CreditCardPlanChargeRule*`, delegación de `buildCreditCardInstallmentSchedule` al motor unificado, cargos en extractos/flujo sin doble conteo, eliminación de `ONLY_PMT`.                                                                             |
| `shared/test/plan-calculator.spec.ts`                                                                                    | Creado     | Pruebas unitarias del motor compartido y ejemplo de referencia (`850.000`, 18 cuotas, 24%, seguro incluido/aparte).                                                                                                                                    |
| `shared/test/credit-cards.spec.ts`                                                                                       | Modificado | Actualización del test legacy que usaba `ONLY_PMT`.                                                                                                                                                                                                    |
| `backend/src/shared/infrastructure/database/migrations/1787300000000-AddUnifiedInstallmentPlanMetadataAndCardCharges.ts` | Creado     | Migración TypeORM reversible (`up`/`down`) para metadata de calculadora, reglas de cargos y overrides.                                                                                                                                                 |
| `backend/src/shared/infrastructure/database/seeds/helpers/loans-seeder.ts`                                               | Modificado | Puebla `isEstimated`, `chargeKind`, `ruleValue`, `includedInPayment` y `manualOverridesJson`.                                                                                                                                                          |
| `backend/src/loans/{domain,application,infrastructure}/**`                                                               | Modificado | Modelos, entidades, mappers puros, repositorio, `CreateLoanUseCase` (`skipDisbursementEntry`) y `UpdateLoanPlanUseCase` (`ESTIMATE_CORRECTION` + persistencia de reglas/overrides).                                                                    |
| `backend/src/credit-cards/{domain,application,infrastructure}/**`                                                        | Modificado | Modelos, entidades, mappers puros, repositorio, `CreateInstallmentPlanUseCase` (validación/persistencia de cargos), `UpdateInstallmentPlanUseCase` (`allowCapitalCorrection`), `CreditCardDueInterestService` (materialización idempotente de cargos). |
| `backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`                                        | Modificado | Excluye `charges_transaction_ids_json` para evitar doble conteo en reportes.                                                                                                                                                                           |
| `backend/test/{loans,credit-cards}/**`                                                                                   | Modificado | Actualización de specs de mappers, calculadora y constructor de `UpdateInstallmentPlanUseCase`.                                                                                                                                                        |
| `frontend/src/app/globals.css`                                                                                           | Modificado | Utilidad `.plan-table-scroll { max-height: 65vh; }` sin brackets arbitrarios Tailwind.                                                                                                                                                                 |
| `frontend/src/components/installment-calculator/*`                                                                       | Creado     | `UnifiedPlanCalculator`, `useUnifiedPlanState`, `PlanControls`, `ChargeRulesPanel`, `StatementPicker`, `PlanSummaryCard`, `PlanScheduleTable`, `PlanScheduleMobileList`, `InstallmentRowSheet`, `types`, `index`.                                      |
| `frontend/src/components/loans/LoanPlanForm.tsx`                                                                         | Modificado | Refactor completo sobre `UnifiedPlanCalculator`, estado inicial en blanco, `skipDisbursementEntry` y `ESTIMATE_CORRECTION`.                                                                                                                            |
| `frontend/src/components/credit-cards/InstallmentPlansTab.tsx`                                                           | Modificado | Un único botón `Agregar compra en cuotas` y badge `Estimado`.                                                                                                                                                                                          |
| `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx`                                                   | Modificado | Wrapper sobre `UnifiedPlanCalculator` con segmento en curso/nueva, extractos y cargos custom.                                                                                                                                                          |
| `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx`                                                | Modificado | Permite corregir capital en planes estimados (`allowCapitalCorrection`) y preserva `chargeRules`/`charges`/`manualOverrides`.                                                                                                                          |
| `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx`                                                      | Modificado | Compatibilidad de tipos opcionales en `interestAmount`.                                                                                                                                                                                                |
| `frontend/src/app/credit-cards/[id]/page.tsx`                                                                            | Modificado | Modal único `Agregar compra en cuotas` (`max-w-5xl`) y persistencia de metadata y cargos.                                                                                                                                                              |
| `frontend/src/components/transactions/QuickTransactionForm.tsx`                                                          | Modificado | Propaga `annualRate`, `isEstimated` y `calculatorMeta` desde el motor compartido.                                                                                                                                                                      |
| `frontend/src/tests/UnifiedPlanCalculator.test.tsx`                                                                      | Creado     | Tests unitarios de estado vacío, cálculo reactivo, `RateInput` sin `024` y CTA único en tarjetas.                                                                                                                                                      |

## Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** `1787300000000-AddUnifiedInstallmentPlanMetadataAndCardCharges.ts` creada con `up` y `down` reversibles. Verificada secuencia `up/down/up` y seeds en la base aislada `sistema_contable_cw001`. No se ejecutó `db:reset` ni `db:drop`.
- **Seeds / Variables de entorno:** `loans-seeder.ts` actualizado con valores explícitos de las columnas nuevas. Sin variables de entorno nuevas.

## Desviaciones del Plan

- Ninguna desviación funcional. Se mantuvieron los tests legacy de `QuickTransactionForm` y `CreditCardOnboardingForm` sin eliminarlos para evitar regresiones; `buildCreditCardInstallmentSchedule` delega en `buildUnifiedPlan` garantizando una sola fuente matemática.
- Los tipos de entrada (`CreateLoanRequest`, `UpdateLoanPlanRequest`, `CreateCreditCardRequest`, `OnboardingCreditCardInput`, `CompleteOnboardingRequest`, `PreexistingInstallmentInput`, etc.) usan `z.input` para preservar retrocompatibilidad con campos con `.default(...)` en Zod.

## Revisión Ciclo 1 — Correcciones Aplicadas

Se resolvieron todos los hallazgos `blocker` y `major` (más `nit` puntuales) reportados en `04-review.md`:

- **Standards blocker 1 (`UpdateLoanPlanUseCase` FK `ON DELETE RESTRICT`):** En `ESTIMATE_CORRECTION` con reemplazo del asiento inicial, `loanRepository.updateLoan(...)` ahora repunta `initialTransactionId` al nuevo asiento **antes** de ejecutar `deleteTransactionWithBalances(...)`. Verificado con test de orden de llamadas en `update-loan-plan.use-case.spec.ts`.
- **Standards major 2 (`collectInstallmentPostedTxIds` DRY):** Helper compartido en `credit-card-installment.helper.ts` reutilizado en `credit-card-payment-plan-builder.helper.ts`, `delete-installment-plan.use-case.ts`, `delete-credit-card.use-case.ts` y `cancel-pending-installments.use-case.ts` (que además limpia `chargesTransactionIdsJson = {}`). En `credit-card-statement-calculator.ts` (dominio puro) se extrajo `addInstallmentPostedTxIds` y se cubrió `chargesTransactionIdsJson` en el spec.
- **Standards major 3 / Spec major 8 (onboarding tarjetas):** `CreateCreditCardUseCase` valida `chargeRules` y persiste `annualRate`, `isEstimated`, `chargeRulesJson`, `calculatorMetaJson`, `chargesJson`, `manualOverridesJson` y `chargesTransactionIdsJson`. `CreditCardOnboardingForm` y `CreditCardInstallmentWizard` propagan y restauran estos campos.
- **Standards major 4 / Spec blocker 3 (`CreditCardInstallmentWizard` fechas de extracto):** Conectado `statementDueOverride` a `useUnifiedPlanState` para actualizar `firstDue` al cambiar de extracto (`REQ-15`).
- **Standards major 5 / Spec blocker 4 (`LoanPlanForm` cargos incluidos al editar):** `buildEditInitialState` incluye los cargos `included` de la primera cuota pendiente dentro de `pmt` (`REQ-10`/`REQ-25`).
- **Spec blocker 1 (`QuickTransactionForm` motor/UI unificado `REQ-24`):** Reemplazados los controles legados por `StatementPicker`, `LeverField`, `RateInput`, `ChargeRulesPanel` y `PlanSummaryCard` respaldados por `buildUnifiedPlan`/`computeUnifiedPlanSummary`.
- **Spec blocker 2 (`InstallmentPlanDetailWorkspace` `REQ-25`):** Migrado a `UnifiedPlanCalculator` preservando `chargeRules`, `annualRate`, `isEstimated`, `calculatorMeta`, `charges`, `manualOverrides` y `allowCapitalCorrection`.
- **Spec major 5, 6, 7, 9 y Standards nit 6/7:** `Fecha de compra` con sugerencia de extracto en `CreditCardInstallmentWizard`, `resolveNextSolveLever` al limpiar tasa sin dejar 3 palancas en `Auto`, borradores locales en `PlanScheduleTable`/`InstallmentRowSheet`/`UnifiedPlanCalculator` (permite vacío mientras enfocado), `onStartEdit` (`onSaveUndoSnapshot`) en focus con ícono `Pencil` en celdas editadas, `sanitizeDecimalDraft` compartido en `shared/src/plan-calculator.ts` y tope de `solveAnnualRate` en `999.99%`.

## Revisión Ciclo 2 — Correcciones Aplicadas

Se resolvieron todos los hallazgos `blocker` y `major` (más 3 `nit` puntuales) de `04-review.md` (ciclo 2):

- **Standards blocker 1 / Spec blocker 1 (`QuickTransactionForm.tsx`):** Eliminada la ruta duplicada `buildCreditCardInstallmentSchedule` y `validateInstallmentInterestFields`. Una única llamada `useMemo(buildUnifiedPlan)` en el componente padre ahora alimenta validación, `PlanSummaryCard`, vista previa `Ver cuotas` (`getUnifiedRowTotal`) y `buildInstallmentPlanRequest` (incluyendo `annualRate`, `isEstimated`, `chargeRules` y `installments[].charges`). Se agregaron `chargeRules` y `unifiedPlan` a las dependencias de `handleSubmit`, se añadió borrador local `countDraft` para la cantidad personalizada de cuotas (sin clamp `|| 1` al borrar) y se dejó de apagar `withInterest` al limpiar la cuota mensual.
- **Standards major 2 (`InstallmentPlanDetailWorkspace` estado tras mutación):** `frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx` ahora pasa una `key` derivada de la versión/snapshot del plan para re-sincronizar `useUnifiedPlanState` tras guardar cambios o cancelar cuotas pendientes vía `onUpdated`.
- **Standards major 3 / Spec major 2 (`CreditCardInstallmentWizard.tsx` extractos cerrados):** `visibleStatementOptions` filtra `!s.isClosed` cuando `calc.state.isNew === true`, el emparejamiento por `eventDate` solo considera extractos abiertos y al cambiar de `En curso` a `Compra nueva` se reubica al primer extracto abierto si el actual estaba cerrado.
- **Standards nit 4 (`credit-card-payment-plan-builder.helper.ts` y `delete-installment-plan.use-case.ts`):** Movido `import { collectInstallmentPostedTxIds }` al bloque superior de imports.
- **Standards nit 6 (`CreditCardInstallmentWizard.tsx`):** Eliminado estado duplicado `selectedStatementPeriod`; `selectedDueDate` se deriva de `calc.state.statementPeriod`.
- **Standards nit 7 / Spec nit 4 (`PlanScheduleTable.tsx`):** `onStartEdit` (snapshot de deshacer) ahora se dispara perezosamente en el primer cambio real dentro de la sesión de foco en vez de en `onFocus`.

## Corrección QA Ciclo 1 (`AC-06` / `INV-02`)

- **Defecto #1 (`blocker`):** En `backend/src/loans/application/use-cases/create-loan.use-case.ts` y `backend/src/loans/application/use-cases/update-loan-plan.use-case.ts`, `manualOverridesJson` ahora remapea cada entrada mediante `clientKeyToColId.get(key) ?? key` para que los overrides manuales de cargos custom recién creados persistan con el UUID de `loan_charge_columns` y se restauren al reabrir `/loans/[id]/edit`.
- Verificado en `backend/src/loans/application/mappers/loan.mapper.ts` y `infrastructure/persistence/mappers/loan.mapper.ts` que lectura y escritura preservan `manualOverrides` sin transformación adicional.
- Ajustada la aserción de `chargesJson` en `backend/test/loans/application/use-cases/update-loan-plan.use-case.spec.ts` (`expect.objectContaining({ [newColId]: 40000 })`) porque el harness existente agrega las 2 columnas previas con valor `0`.

## Ajustes UX/Diseño Pre-PR

Se aplicaron los 3 ajustes solicitados tras la revisión en vivo en navegador:

1. **Copy en `StatementPicker`:** Eliminado el texto auxiliar `"Si ya pagaste el extracto anterior, elegí el siguiente."` de `frontend/src/components/installment-calculator/StatementPicker.tsx`.
2. **Página dedicada `/credit-cards/[id]/installments/new`:** Creada `frontend/src/app/credit-cards/[id]/installments/new/page.tsx` con layout ancho completo (igual a `/loans/new` y `/credit-cards/[id]/installments/[planId]`), enlace `"Volver a Cuotas"` a `/credit-cards/[id]?tab=installments`, prefill por query params (`amount`, `description`, `date`, `expenseAccountId`, `situation`), y navegación de vuelta al confirmar o cancelar. En `frontend/src/app/credit-cards/[id]/page.tsx` se eliminó el modal `fixed inset-0` y el botón `"Agregar compra en cuotas"` navega a la nueva ruta. `CreditCardInstallmentWizard` añade `initialValue.purchaseDate` opcional manteniendo compatibilidad con `CreditCardOnboardingForm`.
3. **Derivación desde `/transactions/new`:** Eliminado el subformulario inline de cuotas de `frontend/src/components/transactions/QuickTransactionForm.tsx` (eliminando también `onSubmitInstallmentPlan` e `initialInstallmentMode` de `frontend/src/app/transactions/new/page.tsx`). Al seleccionar gasto con tarjeta gestionada se muestra `"¿Es una compra en cuotas?"` con botón hacia `/credit-cards/<id>/installments/new?<params>`; ante pasivo genérico o cuenta que mencione tarjeta se muestra `"¿Compra en cuotas con tarjeta?"` hacia la única tarjeta activa o `/credit-cards`. `?installments=true` con tarjeta identificable redirige directamente a la página dedicada.

## Ajustes UX/Diseño Ronda 2 (`installment-calculator`)

Se aplicaron las 3 mejoras solicitadas tras la segunda revisión en vivo en navegador:

1. **`InstallmentRowSheet` con `Cancelar` / `Guardar`:** Ahora mantiene borrador local (`localValues`, `localDate`, `drafts`, `resetRequested`) sin mutar la fila padre ni crear snapshot de deshacer mientras el usuario escribe, actualizando el total del encabezado en vivo. Pie con `Cancelar` (descarta), `Automático` (reset local confirmable con `Guardar` o reversible con `Cancelar`) y `Guardar` (aplica cambios/reset guardando snapshot de undo una sola vez). Soporta `Escape` y click en backdrop para cancelar.
2. **Segmented control móvil `Datos` / `Plan (N)` abajo en `UnifiedPlanCalculator`:** Se removió de la parte superior en móvil y se ubicó como barra inferior sticky solo en móvil (`sticky bottom-2 z-20 lg:hidden`) dentro de un contenedor `rounded-xl border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur`, separado del selector `Situación` y sin tapar el botón principal de guardar.
3. **`PlanSummaryCard` más limpia y visual:** Rediseñada con tokens de marca (`rounded-xl bg-brand-gradient text-white shadow-brand-glow`, `font-bold tracking-tight tabular-nums`, cero brackets arbitrarios): fila superior compacta (`Capital pendiente` + pill discreta `Estimado` + monto grande + delta a la izquierda; `N × cuota` y `mes inicio – mes fin` a la derecha) y franja inferior en mini-grid (`grid-cols-2`, o `grid-cols-3` con `Cargos` cuando `chargesTotal > 0`) para `Total a pagar`, `Interés` y `Cargos`.

## Ajuste Layout Ancho Completo `/credit-cards/[id]/installments/new`

- Alineado `frontend/src/app/credit-cards/[id]/installments/new/page.tsx` al mismo patrón de layout que `LoanPlanForm` (`/loans/new`): eliminada la restricción `max-w-6xl mx-auto p-4 md:p-8` en estado cargado, skeleton y fallback de `Suspense`, usando `space-y-4` directo dentro de `MainLayout` (`max-w-screen-2xl`).
- Encabezado compactado a una sola fila (`flex items-center gap-3`) con botón cuadrado `ArrowLeft` (`min-h-11 min-w-11`, `aria-label="Volver a Cuotas"`) y `h1` inline (`text-xl font-bold tracking-tight sm:text-2xl`) más subtítulo compacto `<card.name> · <currencyCode>`.
- Estado de error/no encontrada con el mismo encabezado compacto y `max-w-2xl`.

## Evidencia de Validación

- `npm run shared:build`: **PASS**
- `npm run type-check`: **PASS** (`shared`, `backend`, `frontend` con 0 errores).
- `npm run lint`: **PASS** (0 errores, 0 warnings en todo el monorepo).
- `npm run check:guardrails`: **PASS** (0 violaciones).
- `npm run check:duplication`: **PASS** (`< 2%`).
- `npm run check:dead-code`: **PASS** (0 issues en `knip`).
- `npm test --workspace=frontend -- --coverage`: **PASS** (`67/67` suites, `538/538` tests, incluyendo `NewInstallmentPlanPage` en `RouteWrapperPages.test.tsx`, handoff en `QuickTransactionForm.test.tsx` y redirect en `PagesBranchCoverage.test.tsx`).
- `e2e/unified-installment-calculator.spec.ts`: actualizado para validar navegación a `/credit-cards/[id]/installments/new` y ausencia del copy eliminado.
