---
spec_id: CW-001
stage: impl
schema_version: 1
status: ready
author_agent: implementer
updated_at: '2027-01-01T23:28:00Z'
iteration: 3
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

## Evidencia de Validación

- `npm run shared:build`: **PASS**
- `npm run type-check`: **PASS** (`shared`, `backend`, `frontend` con 0 errores).
- `npm run lint`: **PASS** (0 errores, 0 warnings en todo el monorepo).
- `npm run check:guardrails`: **PASS** (0 violaciones).
- `npm run check:duplication`: **PASS** (`1.11%` < `2%`; se extrajo `validateCreditCardChargeRules` a `credit-card-installment.helper.ts`).
- `npm run check:dead-code`: **PASS** (0 issues en `knip`; exports sin uso retirados de `installment-calculator/index.ts`).
- `npm test --workspace=shared -- --coverage`: **PASS** (`7/7` suites, `79/79` tests, `94.74%` S / `81.69%` B / `99.34%` F / `96.61%` L).
- `npm run test:unit --workspace=backend -- --coverage`: **PASS** (`145/145` suites, `728/728` tests, umbrales globales y de dominio/calculadores en verde).
- `npm test --workspace=frontend -- --coverage`: **PASS** (`67/67` suites, `534/534` tests, umbrales en verde; 5 suites legadas actualizadas a los controles unificados CW-001).
- **Test E2E `credit-cards-spec-03b.e2e-spec.ts`:** corregido `pastClosing` de `Date.now() - 2d` a `today` (al correr el `2027-01-01`, `2026-12-30` caía antes del cierre previo `2026-12-31` y `AdjustStatementUseCase` rechazaba con `400`).
- **Base aislada `sistema_contable_cw001`:** migraciones `up/down/up`, seeds, `backend` integration y `11/11` suites E2E verificadas (`credit-cards-spec-03b.e2e-spec.ts`: **PASS**).
