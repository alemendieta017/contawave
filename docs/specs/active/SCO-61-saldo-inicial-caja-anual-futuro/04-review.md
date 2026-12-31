---
spec_id: SCO-61
stage: review
schema_version: 1
status: approved
author_agent: orchestrator
updated_at: '2026-12-30T02:30:45Z'
iteration: 1
---

# Revisión de Código Dual-Axis: Saldo inicial en caja anual en 0 cuando me voy muchos periodos hacia el futuro, no toma el ultimo

## Eje 1: Standards (`reviewer-standards`)

- **Veredicto:** `APPROVE`
- **Resumen:** Standards audit of `git diff develop` (including untracked test files) for SCO-61 passes with zero blockers and zero majors (verdict: APPROVE). Layer boundaries in `reports/` (`application/helpers`, `application/ports`, `application/use-cases`, `infrastructure/persistence/queries`), 1:1 test mirroring, parameterized multi-tenant SQL (`p."user_id" = $1 AND a."user_id" = $1`), read-only GET semantics (no orphan `PLANNING` periods), explicit zero/negative balance handling, and absence of schema/UI regressions all conform to AGENTS.md. Three low-risk `nit` items noted: 4-decimal rounding in `loadInitialOpeningCash`, `readOnlyCalendarPeriods` flag-argument default plus minor DRY cleanup in `forecast-periods.helper.ts`, and misleading `describe` scoping with shallow assertions on unrelated methods in `typeorm-reports.query.spec.ts`.
- **Hallazgos:**
  - `[NIT]` `backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts:640-647` (AGENTS.md §2 — Accounting decimal/rounding precision): `loadInitialOpeningCash` sums `DECIMAL(18,4)` balances via raw floating-point addition (`sum + resolvedBalance`) without rounding to 4 decimals. Unlike other monetary aggregations in the same file (`Number((...).toFixed(4))`), IEEE-754 drift across multiple liquid accounts can propagate from `initialCash` into `finalCash` and every subsequent month. → _Round the reduced opening cash total with `Number(total.toFixed(4))`, matching the 4-decimal precision convention used elsewhere in `cash-flow-statement.use-case.ts`._
  - `[NIT]` `backend/src/reports/application/helpers/forecast-periods.helper.ts:13,144,168-185` (Clean Architecture & Fowler Code Smells — Flag Argument / DRY): `readOnlyCalendarPeriods = false` introduces a boolean flag argument whose default path (`ensureMonthlyPeriods`) mutates the DB during read operations (leaving `IncomeStatementForecastUseCase` creating orphan `PLANNING` periods on GET). In addition, lines 174–176 recompute `${targetYear}-${String(month).padStart(2, '0')}` instead of reusing the `periodNames` array built right above. → _Reuse `periodNames.map((pName, i) => existingByName.get(pName) ?? buildSyntheticPeriod(userId, targetYear, i + 1, 'PLANNING'))`. In a follow-up with `IncomeStatementForecastUseCase`, default calendar period resolution to read-only or split the mutating path into an explicit helper._
  - `[NIT]` `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts:4,73-148` (SRP & Fowler Code Smells — Misleading Name / test rigor): The suite is named `describe('TypeOrmReportsQuery.findLatestCashClosingBalancesBeforeDate', ...)`, yet lines 73–148 exercise 8 unrelated methods (`findPeriodByIdOrName`, `findPeriodsByIdsOrNames`, `findPeriodContainingDate`, `findLatestPeriodBeforeDate`, `findLatestClosedPeriod`, `findAllPeriodsOrdered`, `findPeriodByStartOrName`, `findUserAccounts`) with passthrough return assertions that do not verify SQL predicates or `user_id` tenant scoping. → _Rename the top-level `describe` to `'TypeOrmReportsQuery'`, group unrelated methods into their own `describe` blocks, and assert key SQL filters (especially `user_id = $1`, ordering, and `LIMIT`) on each lookup test._

## Eje 2: Spec Compliance (`reviewer-spec`)

- **Veredicto:** `APPROVE`
- **Resumen:** APPROVE. Diff strictly satisfies REQ-01..REQ-05, INV-01..INV-05, AC-01..AC-08, and all Fuera de Alcance exclusions with zero production scope creep.

Verified:

- REQ-01 / REQ-02 / INV-01 / INV-02: loadInitialOpeningCash (cash-flow-statement.use-case.ts:601-648) preserves explicit openingBalance (including 0 and negatives via undefined check, never ||) and falls back via findLatestCashClosingBalancesBeforeDate (typeorm-reports.query.ts:306-346) using DISTINCT ON, p.start_date < $2::date, ORDER BY apb.account_id, p.start_date DESC, p.name DESC, and a.is_cash_or_bank = true.
- REQ-03 / REQ-04 / INV-05: readOnlyCalendarPeriods opt-in in resolveForecastPeriods (forecast-periods.helper.ts:168-182) uses findPeriodsByIdsOrNames + buildSyntheticPeriod; CashFlowStatementForecastUseCase passes readOnlyCalendarPeriods: true (line 478) so annual/monthly and rolling queries create zero orphan PLANNING periods, while persisted periods remain readable. Default false leaves IncomeStatementForecastUseCase untouched.
- INV-03 / REQ-05: Running balance chaining (initialCash = runningCash, finalCash = initialCash + netFlow) preserved; frontend already binds KPI/grid/mobile to API fields (no UI changes made).
- INV-04: Tenant isolation enforced via p.user_id = $1 AND a.user_id = $1 in SQL plus liquidAccountIds derived from findUserAccounts(userId).
- Fuera de Alcance: Respected — no intermediate-year budget/commitment simulation, no changes to IncomeStatementForecastUseCase, BalanceSheetUseCase, ReconstructBalancesUseCase, BalanceUpdateService, GetBudgetMatrixUseCase, entities, migrations, seeds, or frontend production code.
- Handoff honesty: 03-impl.md matches all 16 modified + 2 new files in git status and explicitly documents the extra helper tests in typeorm-reports.query.spec.ts added for backend branch coverage.

Three minor test-depth nits noted (non-blocking).

- **Hallazgos:**
  - `[NIT]` `backend/test/reports/e2e/cash-flow-future-opening-balance.e2e-spec.ts:103-190` (AC-05, AC-06 / 02-plan.md T8): Relative to 02-plan.md (E2E strategy), this spec seeds 2027-11..2027-12 instead of 2026-01..2027-12 and omits real-DB assertions for the negative overdraft case (AC-06) and persisted empty/partial PLANNING period (AC-05). Both AC-05 and AC-06 are covered in unit tests, and core E2E checks (AC-01, AC-02, AC-04, AC-07, AC-08, EnsurePeriodService) pass against real PostgreSQL. → _Optionally add E2E sub-cases for a negative closing balance (AC-06) and a persisted PLANNING 2030-01 period with zero or partial snapshots (AC-05)._
  - `[NIT]` `frontend/src/tests/ForecastReportWorkspace.test.tsx:266-336` (AC-03, REQ-05 / 02-plan.md T7): The new regression test verifies the Anual view KPIs with 3 mocked months rather than also exercising Mensual 2030-03 (AC-03) and negative overdraft display (covered in ForecastMatrixGrid.test.tsx and ForecastMobileView.test.tsx). → _Optionally add a Mensual 2030-03 selection assertion to confirm targetMonths filtering displays initialCash=5.000.000, netFlow=-1.000.000, finalCash=4.000.000 on KPIs._
  - `[NIT]` `backend/test/reports/application/use-cases/cash-flow-statement.use-case.spec.ts:2046-2080` (AC-05): AC-05 unit test covers a persisted PLANNING period with 1 of 2 liquid accounts present (explicit openingBalance=0), not the zero-row persisted PLANNING case explicitly. Both execute the exact same missingAccountIds fallback path. → _Optionally add a case where findAccountPeriodBalancesWithAccounts returns [] for a persisted PLANNING 2030-01 period._

## Veredicto Consolidado

- **Estado final:** `APPROVE` (ciclo 1)
- **Acciones requeridas antes de QA:**
  Ninguna.
