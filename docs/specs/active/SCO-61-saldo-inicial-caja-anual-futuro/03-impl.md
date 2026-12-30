---
spec_id: SCO-61
stage: impl
schema_version: 1
status: ready
author_agent: implementer
updated_at: '2026-12-30T02:38:30Z'
iteration: 2
---

# Resumen de Implementación: Arrastre del último saldo de caja en Cash Flow para períodos futuros sin snapshots

## Resumen Ejecutivo

Se implementó el arrastre automático del último saldo contable de cierre (`closing_balance`) de cuentas líquidas (`isCashOrBank = true`) en Cash Flow (`GET /api/reports/cash-flow/real-vs-projected`) tanto en modo calendario anual (`rolling=false`) como en modo rolling (`rolling=true`), incluyendo períodos sintéticos y períodos `PLANNING` vacíos o parciales (`REQ-01`..`REQ-03`, `INV-01`..`INV-04`). Además, se incorporó lectura en modo solo lectura (`readOnlyCalendarPeriods: true`) para evitar que las consultas anuales futuras creen períodos `PLANNING` huérfanos sin `account_period_balances` (`REQ-04`, `INV-05`). El frontend ya consumía `initialCash`, `netFlow` y `finalCash` directamente del backend (`REQ-05`), por lo que solo se agregaron tests de regresión en Happy DOM.

## Mapa de Cambios

| Archivo                                                                                 | Acción     | Propósito                                                                                                                                                                                     |
| :-------------------------------------------------------------------------------------- | :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/reports/application/ports/reports-query.port.ts`                           | Modificado | Declara `AccountClosingBalanceRecord` y el método abstracto `findLatestCashClosingBalancesBeforeDate`.                                                                                        |
| `backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`       | Modificado | Implementa `findLatestCashClosingBalancesBeforeDate` con `DISTINCT ON (apb."account_id")`, filtro estricto de tenant/liquidez y cast `::date`.                                                |
| `backend/src/reports/application/helpers/forecast-periods.helper.ts`                    | Modificado | Agrega opción opt-in `readOnlyCalendarPeriods` para resolver años calendario vía `findPeriodsByIdsOrNames` + períodos sintéticos.                                                             |
| `backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts`             | Modificado | Activa `readOnlyCalendarPeriods: true` y reescribe `loadInitialOpeningCash` con merge explícito (`openingBalance`) + fallback por cuenta líquida.                                             |
| `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts` | Creado     | Tests unitarios espejo 1:1 para `findLatestCashClosingBalancesBeforeDate` y helpers de lectura en `TypeOrmReportsQuery`.                                                                      |
| `backend/test/reports/application/helpers/forecast-periods.helper.spec.ts`              | Modificado | Agrega test de `readOnlyCalendarPeriods: true` preservando períodos persistidos y rellenando faltantes como sintéticos.                                                                       |
| `backend/test/reports/application/use-cases/cash-flow-statement.use-case.spec.ts`       | Modificado | Migra mocks de `ensureMonthlyPeriods` a `findPeriodsByIdsOrNames` y agrega cobertura unitaria para `AC-01`..`AC-08`.                                                                          |
| `backend/test/reports/e2e/cash-flow-future-opening-balance.e2e-spec.ts`                 | Creado     | Verifica en PostgreSQL real el arrastre anual/rolling, exclusión de no líquidas, respeto de cierre `0`, aislamiento multi-tenant, cero períodos `PLANNING` huérfanos y `EnsurePeriodService`. |
| `backend/test/reports/application/use-cases/income-statement-forecast.use-case.spec.ts` | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/reports/application/use-cases/balance-sheet.use-case.spec.ts`             | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/reports/integration/net-worth-evolution.spec.ts`                          | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/reports/integration/fast-reports.spec.ts`                                 | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/reports/integration/get-category-statistics.spec.ts`                      | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/reports/integration/balance-propagation.spec.ts`                          | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `backend/test/loans/integration/loans-reporting.spec.ts`                                | Modificado | Actualiza mock de `ReportsQueryPort` con `findLatestCashClosingBalancesBeforeDate`.                                                                                                           |
| `frontend/src/tests/ForecastReportWorkspace.test.tsx`                                   | Modificado | Regresión en vista Anual para `initialCash = 5.000.000`, egreso en `2030-03` y `finalCash = 4.000.000`.                                                                                       |
| `frontend/src/tests/ForecastMatrixGrid.test.tsx`                                        | Modificado | Regresión desktop para arrastre positivo, encadenamiento de egreso y sobregiro negativo `-500.000`.                                                                                           |
| `frontend/src/tests/ForecastMobileView.test.tsx`                                        | Modificado | Regresión mobile para arrastre positivo, egreso y sobregiro negativo `-500.000`.                                                                                                              |

## Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** Ninguna. Se reutilizan las tablas e índices existentes (`periods`, `account_period_balances`, `accounts`).
- **Seeds / Variables de entorno:** Ninguna. Para ejecutar `test:e2e` localmente se levantó `docker compose up -d db` y se corrieron las 18 migraciones existentes (`migration:run`).

## Desviaciones del Plan

- En `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts` se agregaron tests unitarios adicionales para los helpers de lectura (`findPeriodByIdOrName`, `findPeriodsByIdsOrNames`, `findPeriodContainingDate`, `findLatestPeriodBeforeDate`, `findLatestClosedPeriod`, `findAllPeriodsOrdered`, `findPeriodByStartOrName`, `findUserAccounts`) para mantener la cobertura global de branches del backend por encima del umbral bloqueante del `80%` después de incorporar la nueva suite unitaria.

## Evidencia de Validación

- `npm run format && npm run format:check`: **PASS** (`All matched files use Prettier code style!`).
- `npm run validate`: **PASS** (exit code `0`, `0` errores, `0` warnings):
  - `shared:build` + `type-check` + `lint` + `check:guardrails` (`0` violations) + `check:duplication` + `check:dead-code` + `test:scripts`: **PASS**.
  - `shared` unit + coverage: **6/6 suites, 68/68 tests**.
  - `backend` unit + coverage: **145/145 suites, 721/721 tests**.
  - `backend` integration: **25/25 suites, 103/103 tests**.
  - `backend` E2E (PostgreSQL real): **11/11 suites, 32/32 tests** (incluye los 2 tests E2E de `AC-05` y `AC-06` agregados en QA).
  - `frontend` unit + coverage: **65/65 suites, 524/524 tests**.

## Correcciones Ciclo 2 (Post-QA)

- Formateo con Prettier (`npm run format`) para corregir `docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/05-qa.md`.
- Reversión de artefactos generados por `next dev` durante QA (`frontend/next-env.d.ts` y `frontend/AGENTS.md`) que hacían fallar `check:guardrails`.
- Re-ejecución completa de `npm run validate` con `exit code 0`.
