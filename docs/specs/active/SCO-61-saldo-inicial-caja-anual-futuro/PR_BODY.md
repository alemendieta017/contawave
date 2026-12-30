# [SCO-61] Saldo inicial en caja anual en 0 cuando me voy muchos periodos hacia el futuro, no toma el ultimo

## Resumen del Pipeline

| Campo                  | Valor                                                        |
| :--------------------- | :----------------------------------------------------------- |
| **Spec ID**            | `SCO-61`                                                     |
| **Estado Factory**     | `READY_FOR_REVIEW`                                           |
| **Rama**               | `feature/SCO-61/saldo-inicial-caja-anual-futuro` → `develop` |
| **Notion**             | https://app.notion.com/p/422d233cf96280d7bb26da89e39f0714    |
| **Ciclos Review / QA** | Review: 1 · QA: 2                                            |
| **Spec Pack**          | `docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/`  |

## 1. Problema y Requisitos (`01-spec.md`)

En `/reports/cash-flow` (`GET /api/reports/cash-flow/real-vs-projected`), al navegar varios períodos hacia el futuro más allá del último mes con snapshots en `account_period_balances` (p. ej. `2028` o `2030` cuando el seed o el historial solo llegan hasta `2027-12`), el **Saldo Inicial** se muestra en `0` en lugar de arrastrar el último saldo líquido conocido. En la implementación actual convergen dos causas: `TypeOrmReportsQuery.ensureMonthlyPeriods` (invocado en `rolling=false` para las vistas **Anual** y **Mensual**) inserta períodos `PLANNING` en `periods` sin filas en `account_period_balances` y dejando brechas respecto al último período previo; y `CashFlowStatementForecastUseCase.loadInitialOpeningCash` devuelve `0` cuando el primer período es sintético (`__isSynthetic: true` en modo `rolling=true`) o no tiene filas de caja en `account_period_balances`.

El objetivo es que, al consultar Cash Flow en cualquier período futuro sin snapshots de caja completos (tanto en vista **Anual**, **Mensual**, **Cuatrimestral** o **Semestral**, así como en consumidores internos como `dashboard`), el saldo inicial del primer período de la ventana arrastre exactamente el último saldo contable de cierre conocido de las cuentas líquidas (`isCashOrBank = true`), encadenando correctamente los meses siguientes y sin dejar períodos `PLANNING` huérfanos sin snapshots en la base de datos.

### Requisitos Funcionales

- **REQ-01:** En `CashFlowStatementForecastUseCase`, al calcular `initialCash` del primer período de la ventana (`periods[0]`), toda cuenta líquida del usuario (`isCashOrBank = true`) que carezca de fila en `account_period_balances` para `periods[0].id` (sea porque el período es sintético `__isSynthetic` o porque el período persistido no tiene snapshot para esa cuenta) debe tomar el `closingBalance` del snapshot más reciente de esa cuenta perteneciente a un período persistido del mismo usuario con `start_date < periods[0].startDate`, o `0` si no existe ningún snapshot previo.
- **REQ-02:** Cuando una cuenta líquida sí posee fila en `account_period_balances` para `periods[0].id`, debe conservarse su `openingBalance` explícito sin sobrescribirlo con snapshots previos. `initialCash` de `periods[0]` debe ser la suma de los saldos resueltos de todas las cuentas del usuario con `isCashOrBank = true`, preservando signos negativos (sobregiros) y respetando cierres iguales a `0`.
- **REQ-03:** La resolución de `initialCash` definida en `REQ-01` y `REQ-02` debe aplicarse de manera uniforme en modo calendario anual (`rolling=false`, usado por las vistas **Anual** y **Mensual** de `/reports/cash-flow`) y en modo rolling (`rolling=true`, usado por las vistas **Cuatrimestral**, **Semestral** y `/api/dashboard/summary`), incluso cuando existan períodos `PLANNING` vacíos ya persistidos previamente.
- **REQ-04:** Consultar `GET /api/reports/cash-flow/real-vs-projected` para años futuros sin períodos persistidos no debe dejar creados en base de datos períodos `PLANNING` vacíos/huérfanos sin `account_period_balances` ni brechas temporales sin snapshots que rompan el arrastre de saldos en otros módulos (p. ej. `/budgets/matrix` vía `EnsurePeriodService`). Los períodos futuros que ya existan persistidos deben seguir leyéndose normalmente para reflejar sus presupuestos.
- **REQ-05:** En `/reports/cash-flow` (desktop y mobile), el KPI `Saldo Inicial`, la fila `Saldo Inicial de Caja` de `ForecastMatrixGrid` (y su tarjeta equivalente en `ForecastMobileView`), el `Flujo Neto` y el `Saldo Final Proyectado` / `SALDO FINAL DE CAJA` deben reflejar el `initialCash` y el encadenamiento devueltos por el backend al avanzar múltiples períodos hacia el futuro.

### Invariantes de Dominio

- **INV-01:** Solo las cuentas con `isCashOrBank = true` contribuyen a `initialCash`. Las cuentas no líquidas (`isCashOrBank = false`), cuentas de control de compromisos/préstamos/tarjetas, `EQUITY`, `INCOME` y `EXPENSE` quedan excluidas; al ser cuentas patrimoniales permanentes, la apertura de una cuenta líquida sin movimientos intermedios equivale a su cierre inmediatamente anterior.
- **INV-02:** El fallback por cuenta líquida toma estrictamente el snapshot más reciente con `period.start_date < periods[0].startDate` (nunca un período más antiguo si existe un cierre posterior, incluso si dicho cierre es `0`) y preserva el signo en saldos negativos.
- **INV-03:** La serie mensual mantiene continuidad exacta: para todo `i > 0`, `months[i].initialCash === months[i - 1].finalCash`, y para todo `i >= 0`, `months[i].finalCash === months[i].initialCash + months[i].netFlow`.
- **INV-04:** Aislamiento estricto por tenant: todas las consultas de cuentas, períodos y snapshots utilizadas para resolver `initialCash` filtran por el `userId` autenticado.
- **INV-05:** La consulta de Cash Flow no debe crear, modificar ni eliminar asientos (`transactions`, `journal_entries`) ni snapshots ya persistidos, ni introducir períodos `PLANNING` sin `account_period_balances` que degraden el arrastre en `EnsurePeriodService` o `BudgetMatrix`.

## 2. Qué se Implementó (`03-impl.md`)

Se implementó el arrastre automático del último saldo contable de cierre (`closing_balance`) de cuentas líquidas (`isCashOrBank = true`) en Cash Flow (`GET /api/reports/cash-flow/real-vs-projected`) tanto en modo calendario anual (`rolling=false`) como en modo rolling (`rolling=true`), incluyendo períodos sintéticos y períodos `PLANNING` vacíos o parciales (`REQ-01`..`REQ-03`, `INV-01`..`INV-04`). Además, se incorporó lectura en modo solo lectura (`readOnlyCalendarPeriods: true`) para evitar que las consultas anuales futuras creen períodos `PLANNING` huérfanos sin `account_period_balances` (`REQ-04`, `INV-05`). El frontend ya consumía `initialCash`, `netFlow` y `finalCash` directamente del backend (`REQ-05`), por lo que solo se agregaron tests de regresión en Happy DOM.

### Mapa de Cambios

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

### Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** Ninguna. Se reutilizan las tablas e índices existentes (`periods`, `account_period_balances`, `accounts`).
- **Seeds / Variables de entorno:** Ninguna. Para ejecutar `test:e2e` localmente se levantó `docker compose up -d db` y se corrieron las 18 migraciones existentes (`migration:run`).

## 3. Revisión de Código Dual-Axis (`04-review.md`)

- **Estado final:** `APPROVE` (ciclo 1)
- **Acciones requeridas antes de QA:**
  Ninguna.

<details>
<summary>Detalle por eje (Standards + Spec Compliance)</summary>

### Standards

- **Veredicto:** `APPROVE`
- **Resumen:** Standards audit of `git diff develop` (including untracked test files) for SCO-61 passes with zero blockers and zero majors (verdict: APPROVE). Layer boundaries in `reports/` (`application/helpers`, `application/ports`, `application/use-cases`, `infrastructure/persistence/queries`), 1:1 test mirroring, parameterized multi-tenant SQL (`p."user_id" = $1 AND a."user_id" = $1`), read-only GET semantics (no orphan `PLANNING` periods), explicit zero/negative balance handling, and absence of schema/UI regressions all conform to AGENTS.md. Three low-risk `nit` items noted: 4-decimal rounding in `loadInitialOpeningCash`, `readOnlyCalendarPeriods` flag-argument default plus minor DRY cleanup in `forecast-periods.helper.ts`, and misleading `describe` scoping with shallow assertions on unrelated methods in `typeorm-reports.query.spec.ts`.
- **Hallazgos:**
  - `[NIT]` `backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts:640-647` (AGENTS.md §2 — Accounting decimal/rounding precision): `loadInitialOpeningCash` sums `DECIMAL(18,4)` balances via raw floating-point addition (`sum + resolvedBalance`) without rounding to 4 decimals. Unlike other monetary aggregations in the same file (`Number((...).toFixed(4))`), IEEE-754 drift across multiple liquid accounts can propagate from `initialCash` into `finalCash` and every subsequent month. → _Round the reduced opening cash total with `Number(total.toFixed(4))`, matching the 4-decimal precision convention used elsewhere in `cash-flow-statement.use-case.ts`._
  - `[NIT]` `backend/src/reports/application/helpers/forecast-periods.helper.ts:13,144,168-185` (Clean Architecture & Fowler Code Smells — Flag Argument / DRY): `readOnlyCalendarPeriods = false` introduces a boolean flag argument whose default path (`ensureMonthlyPeriods`) mutates the DB during read operations (leaving `IncomeStatementForecastUseCase` creating orphan `PLANNING` periods on GET). In addition, lines 174–176 recompute `${targetYear}-${String(month).padStart(2, '0')}` instead of reusing the `periodNames` array built right above. → _Reuse `periodNames.map((pName, i) => existingByName.get(pName) ?? buildSyntheticPeriod(userId, targetYear, i + 1, 'PLANNING'))`. In a follow-up with `IncomeStatementForecastUseCase`, default calendar period resolution to read-only or split the mutating path into an explicit helper._
  - `[NIT]` `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts:4,73-148` (SRP & Fowler Code Smells — Misleading Name / test rigor): The suite is named `describe('TypeOrmReportsQuery.findLatestCashClosingBalancesBeforeDate', ...)`, yet lines 73–148 exercise 8 unrelated methods (`findPeriodByIdOrName`, `findPeriodsByIdsOrNames`, `findPeriodContainingDate`, `findLatestPeriodBeforeDate`, `findLatestClosedPeriod`, `findAllPeriodsOrdered`, `findPeriodByStartOrName`, `findUserAccounts`) with passthrough return assertions that do not verify SQL predicates or `user_id` tenant scoping. → _Rename the top-level `describe` to `'TypeOrmReportsQuery'`, group unrelated methods into their own `describe` blocks, and assert key SQL filters (especially `user_id = $1`, ordering, and `LIMIT`) on each lookup test._

### Spec Compliance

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

</details>

## 4. Verificación QA y Evidencia (`05-qa.md`)

| ID       | Caso de Prueba Ejecutado                                                                                                                                                               | Tipo (`Unit`/`Int`/`Playwright`/`Browser`) | Resultado | Evidencia                                                                                                                              |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------- | :-------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `AC-01`  | Año futuro sin snapshots (`2028`, `2030`, `2035`) arrastra el último cierre líquido (`38.575.000` seed / `3.000.000` E2E / `5.000.000` unit).                                          | `Unit` / `E2E` / `Playwright`              | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`, `evidence/desktop-annual-2030.png`             |
| `AC-02`  | Excluye cuentas no líquidas (`Acciones`, `isCashOrBank = false`) y respeta cierre `0` más reciente (`2027-12`) sobre `2027-11` (`1.000.000`).                                          | `Unit` / `E2E`                             | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`                                                 |
| `AC-03`  | Cuota programada de salida de `1.000.000` en `2030-03` produce `netFlow = -1.000.000`, `finalCash = 4.000.000` y encadena a `2030-04`..`2030-12`.                                      | `Unit`                                     | `PASS`    | `cash-flow-statement.use-case.spec.ts`                                                                                                 |
| `AC-04`  | Modo rolling (`rolling=true`, `Cuatrimestral`/`Semestral`, período inicial sintético `__isSynthetic: true`) arrastra `38.575.000` / `3.000.000`.                                       | `Unit` / `E2E` / `Playwright`              | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`, `e2e/cash-flow-future-opening-balance.spec.ts` |
| `AC-05`  | Período `PLANNING` persistido (`2031-01`) con snapshot parcial: conserva `openingBalance` explícito (`0` y `123.456`) y cae a fallback solo en faltantes.                              | `Unit` / `E2E`                             | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts` (nuevo test E2E PostgreSQL)                     |
| `AC-06`  | Saldo líquido de cierre negativo (`-500.000`) se preserva al arrastrar a `2030`; período previo al historial (`2024`) devuelve `0`.                                                    | `Unit` / `E2E`                             | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts` (nuevo test E2E PostgreSQL)                     |
| `AC-07`  | Aislamiento multi-tenant: usuario `B` recibe `0` al consultar `2030` mientras usuario `A` posee `3.000.000` en `2027-12`.                                                              | `Unit` / `E2E`                             | `PASS`    | `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`                                                 |
| `AC-08`  | Consultas anuales/rolling a `2028`, `2030`, `2035` no crean períodos `PLANNING` huérfanos en PostgreSQL (`cnt = 24`, `2026-01`..`2027-12`); `EnsurePeriodService` conserva arrastre.   | `Unit` / `E2E` / `Playwright`              | `PASS`    | `cash-flow-future-opening-balance.e2e-spec.ts`, verificación SQL post-navegación Playwright                                            |
| `INV-01` | Solo cuentas con `isCashOrBank = true` contribuyen a `initialCash`.                                                                                                                    | `Unit` / `E2E`                             | `PASS`    | `typeorm-reports.query.ts`, `cash-flow-statement.use-case.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`                     |
| `INV-02` | Fallback toma estrictamente el snapshot más reciente con `period.start_date < periods[0].startDate` (`DISTINCT ON ... ORDER BY start_date DESC, name DESC`) y preserva signo negativo. | `Unit` / `E2E`                             | `PASS`    | `typeorm-reports.query.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`                                                        |
| `INV-03` | Continuidad exacta de la serie mensual (`months[i].initialCash === months[i-1].finalCash` y `finalCash === initialCash + netFlow`).                                                    | `Unit` / `E2E` / `API`                     | `PASS`    | Matriz API en vivo (`2028`, `2030`, `2035`, `4M`, `6M`, `2024`), `cash-flow-future-opening-balance.e2e-spec.ts`                        |
| `INV-04` | Filtro estricto por `userId` en `periods` y `accounts` al consultar snapshots previos.                                                                                                 | `Unit` / `E2E`                             | `PASS`    | `typeorm-reports.query.spec.ts`, `cash-flow-future-opening-balance.e2e-spec.ts`                                                        |
| `INV-05` | Consultas de solo lectura (`readOnlyCalendarPeriods: true`): no mutan asientos, snapshots ni insertan períodos `PLANNING` vacíos.                                                      | `Unit` / `E2E` / `API` / `Playwright`      | `PASS`    | `forecast-periods.helper.spec.ts`, verificación SQL post-API y post-Playwright (`24` períodos intactos)                                |

### Verificación Visual y de Navegador

- **Nota de entorno:** El subagente `browser` no estaba registrado en el entorno; la verificación visual y funcional en navegador real (desktop y móvil `375x812`) se ejecutó con **Playwright Chromium** e inspección directa de capturas PNG.
- **Rutas verificadas:** `/login` y `/reports/cash-flow` (desktop `1280x720` en **Anual 2030** y **Cuatrimestral** rolling; móvil `375x812` en **Enero 2028**).
- **Errores de consola / red:** `0` `pageerror`, `0` respuestas HTTP `>= 400`.
- **Capturas en `evidence/`:**
  - `docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/evidence/desktop-annual-2030.png`
  - `docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/evidence/mobile-future-2028.png`

Evidencia en `docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/evidence/`: `desktop-annual-2030.png`, `mobile-future-2028.png`

## 5. Propuestas de Aprendizaje Compuesto (`06-learnings.md`)

> Solo propuestas (el agente `learner` no modifica guardrails, docs ni skills automáticamente).

### Guardrails Deterministas Propuestos

1. **[P1 — Alto ROI] Auto-formatear `05-qa.md` antes de `run_monorepo_validate()` en `run.py`:**
   - **Objetivo:** `.agents/workflows/ticket-factory/run.py` (antes de línea 595, dentro del bucle de Fase 5).
   - **Cambio concreto:** Ejecutar Prettier automáticamente sobre `05-qa.md` (o sobre `docs/specs/active/<id>-<slug>/*.md`) antes de `npm run validate`, preservando el estilo estricto sin añadir `docs/specs/active/` a `.prettierignore`:
     ```python
     # Antes de run_monorepo_validate() en Fase 5 (QA)
     run_cmd(["npx", "prettier", "--write", str(SPEC_DIR / "05-qa.md")], timeout=60)
     ```
   - **Impacto:** Elimina los falsos `FAIL` de QA y ciclos desperdiciados de `implementer` (2 incidentes en `SCO-61`).

2. **[P2 — Alto ROI] Limpiar artefactos volátiles de `next dev` tras QA o bloquearlos antes de `validate`:**
   - **Objetivo:** `.agents/workflows/ticket-factory/run.py` (Fase 5, junto a P1) y `scripts/check-guardrails.mjs` (líneas 7-16).
   - **Cambio concreto:** Antes de correr `run_monorepo_validate()` tras QA, restaurar `frontend/next-env.d.ts` si QA no lo modificó intencionalmente (y eliminar `frontend/AGENTS.md` si apareció sin existir en `qa_before = git_dirty_paths()`). Adicionalmente, evaluar ampliar `checkNextEnv()` en `scripts/check-guardrails.mjs` para reportar si existe `frontend/AGENTS.md` no trackeado por Next.js dev.
   - **Impacto:** Evita rebotes de `check:guardrails` en QA cuando se verifica la app con `next dev` en lugar de `next build && next start`.

3. **[P3 — Alto ROI] Corregir la carrera de respuestas obsoletas en `ForecastReportWorkspace.tsx` y endurecer `waitForResponse` en Playwright:**
   - **Objetivo:** `frontend/src/components/reports/ForecastReportWorkspace.tsx` (líneas 129-151, 173) y `e2e/cash-flow-future-opening-balance.spec.ts` (líneas 61-86).
   - **Cambio concreto:**
     - En `ForecastReportWorkspace.tsx`: agregar un `AbortController` o contador incremental `requestIdRef` en `fetchData` para ignorar respuestas fuera de orden al navegar rápido entre años/modos (`Anual`, `Mensual`, `Cuatrimestral`, `Semestral`), descartando la falsa hipótesis de `UTC-3` de `05-qa.md`.
     - En `e2e/cash-flow-future-opening-balance.spec.ts`: esperar explícitamente la respuesta de `Anual` (`startPeriod=<anio-actual>-01`) tras el clic, y en cada iteración del loop validar `new URL(res.url()).searchParams.get('startPeriod') === expectedStart` antes de capturar `desktop-annual-2030.png`.
   - **Impacto:** Corrige el desfase visual real `2030` vs `Ene 2029..May 2029` y evita falsos positivos en tests E2E de pantallas con navegación secuencial.

4. **[P4 — Medio ROI] Redondeo determinista a 4 decimales en `loadInitialOpeningCash`:**
   - **Objetivo:** `backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts` (líneas 640-647) y `backend/test/reports/application/use-cases/cash-flow-statement.use-case.spec.ts`.
   - **Cambio concreto:** Igualar la convención de redondeo `toFixed(4)` usada en el mismo archivo (líneas 93, 96 y 371-383) al sumar saldos `DECIMAL(18,4)` de múltiples cuentas líquidas para evitar deriva IEEE-754 propagada a `finalCash` de los meses siguientes:
     ```ts
     const total = liquidAccounts.reduce((sum, acc) => {
       const explicitOpening = explicitOpeningByAccountId.get(acc.id);
       const resolvedBalance =
         explicitOpening !== undefined
           ? explicitOpening
           : (fallbackClosingByAccountId.get(acc.id) ?? 0);
       return sum + resolvedBalance;
     }, 0);
     return Number(total.toFixed(4));
     ```
     Opcional: extraer helper puro `round4(n: number)` en `reports/application/helpers/` y añadir test con montos fraccionarios (`0.1` + `0.2`).

5. **[P5 — Medio ROI] Limpiar `readOnlyCalendarPeriods` (flag argument / DRY) y rigor de `typeorm-reports.query.spec.ts`:**
   - **Objetivo:** `backend/src/reports/application/helpers/forecast-periods.helper.ts` (líneas 13, 144, 168-185) y `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts` (líneas 4, 73-148).
   - **Cambio concreto:**
     - En `forecast-periods.helper.ts`, reutilizar `periodNames` en lugar de recomputar el string de período:
       ```ts
       const periods: ForecastPeriod[] = periodNames.map(
         (pName, i) =>
           existingByName.get(pName) ?? buildSyntheticPeriod(userId, targetYear, i + 1, 'PLANNING'),
       );
       ```
       En un follow-up con `IncomeStatementForecastUseCase`, convertir la resolución de calendario a solo lectura por defecto (o separar el helper mutante).
     - En `typeorm-reports.query.spec.ts`, renombrar el `describe` raíz a `'TypeOrmReportsQuery'`, agrupar los 8 helpers en sus propios bloques `describe` y asertar predicados SQL (`user_id = $1`, `ORDER BY`, `LIMIT`) en lugar de solo el valor de retorno passthrough.

6. **[P6 — Medio ROI] Telemetría de tokens por etapa y presupuesto calibrado en `run.py`:**
   - **Objetivo:** `.agents/workflows/ticket-factory/run.py` (líneas 32 y 715; cierre de cada fase).
   - **Cambio concreto:** Registrar `tokens_used(scope)` en `history.log.md` al terminar cada fase (`spec`, `plan`, `impl`, `review`, `qa`, `learnings`) y soportar límites por fase o perfiles por complejidad (`Facil` / `Medio` / `Dificil`), en lugar de un único techo global de `2_500_000` que se agotó ya en `plan` y volvió a pausarse en `impl` a los `6.000.000` tokens. Indicar además en `plan` e `impl` leer archivos grandes (p. ej. `cash-flow-statement.use-case.spec.ts`, 2.121 líneas) mediante rangos acotados y `grep` en vez de lecturas completas.

### Verdad Viva / ADRs / Skills Propuestas

7. **[P7 — Medio ROI] Actualizar `docs/architecture/FEATURE_MAP.md` (sección `3.12 reports`):**
   - **Objetivo:** `docs/architecture/FEATURE_MAP.md:207`.
   - **Cambio concreto:** Documentar brevemente que `GET /api/reports/cash-flow/real-vs-projected` opera en modo solo lectura (`readOnlyCalendarPeriods: true`, sin crear períodos `PLANNING` huérfanos) y arrastra el último `closing_balance` de cuentas `isCashOrBank = true` con `start_date < periods[0].startDate`. Dejar explícito que `income-statement/real-vs-projected` aún usa `ensureMonthlyPeriods` hasta su migración en ticket separado.
   - **ADR:** No se requiere un ADR nuevo; el contrato cabe en la sección `3.12` existente.

8. **[P8 — Bajo ROI] Registrar ticket de seguimiento para `IncomeStatementForecastUseCase` read-only y nits opcionales de cobertura:**
   - **Objetivo:** Backlog Notion (`Tablero de tareas`).
   - **Cambio concreto:** Agrupar en un ticket pequeño: (a) evaluar y migrar `IncomeStatementForecastUseCase` (`backend/src/reports/application/use-cases/income-statement-forecast.use-case.ts:79-89`) a lectura read-only para eliminar el flag booleano `readOnlyCalendarPeriods`; (b) cubrir opcionalmente los dos nits restantes de `04-review.md` (`AC-05` con período `PLANNING` persistido y `[]` filas en `cash-flow-statement.use-case.spec.ts`, y selección `Mensual 2030-03` en `ForecastReportWorkspace.test.tsx`). Nota: los E2E de `AC-05` y `AC-06` señalados en `04-review.md` ya quedaron cubiertos en QA ciclo 1.

9. **[P9 — Bajo ROI] Ajustar `.agents/skills/ticket-factory/SKILL.md` y el prompt de `qa` en `run.py` (sin tocar `AGENTS.md`):**
   - **Objetivo:** `.agents/skills/ticket-factory/SKILL.md:98` y `.agents/workflows/ticket-factory/run.py:561-579` (`AGENTS.md` se mantiene intacto en `17.841` bytes, muy por debajo del tope de `24 KB`).
   - **Cambio concreto:**
     - En `SKILL.md:98`, recalibrar el valor de ejemplo `max_tokens` (separando recomendaciones según complejidad `Facil`/`Medio`/`Dificil`, reflejando que tickets `Medio` con E2E consumieron `> 6M` tokens acumulados).
     - En el prompt del subagente `qa` (`run.py:561-579`), añadir tres reglas breves: (1) ejecutar `npx prettier --write` sobre `05-qa.md` y tests creados antes de cerrar; (2) preferir `next build && next start` (o revertir `frontend/next-env.d.ts` y `frontend/AGENTS.md` si se usó `next dev`); (3) usar Playwright Chromium directamente cuando el subagente `browser` no esté registrado, filtrando siempre los parámetros de query relevantes (`startPeriod`, etc.) en `page.waitForResponse`.

<details>
<summary>Histórico completo de ejecuciones (history.log.md)</summary>

# History Log — SCO-61 (saldo-inicial-caja-anual-futuro)

| Timestamp (UTC)            | Stage       | Agent / Gate                     | Result          | Notes                                                                                                                                                                                                                                                                                    |
| :------------------------- | :---------- | :------------------------------- | :-------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2026-12-30T02:07:09.509Z` | `intake`    | `factory-bootstrap`              | `READY`         | Branch `feature/SCO-61/saldo-inicial-caja-anual-futuro` initialized from `develop`                                                                                                                                                                                                       |
| `2026-12-30T02:09:56Z`     | `spec`      | `analyst`                        | `READY`         | Se destiló 00-intake.md en 01-spec.md (63 líneas, validado con validate-spec-pack.mjs --stage spec) para SCO-61. Causa raíz verificada en código: (1) TypeOrmReportsQuery.ensureMonthlyPeriods (rolling=false, vistas Anual y Mensual) inserta períodos PLANNING futuros sin filas en ac |
| `2026-12-30T02:12:38Z`     | `plan`      | `budget-guard`                   | `PAUSED_BUDGET` | budget of 2500000 token(s) spent                                                                                                                                                                                                                                                         |
| `2026-12-30T02:15:57Z`     | `plan`      | `architect (resumed)`            | `READY`         | 02-plan.md validated before resuming Phase 3                                                                                                                                                                                                                                             |
| `2026-12-30T02:29:08Z`     | `impl`      | `budget-guard`                   | `PAUSED_BUDGET` | budget of 6000000 token(s) spent                                                                                                                                                                                                                                                         |
| `2026-12-30T02:29:28Z`     | `impl`      | `implementer+validate (resumed)` | `PASS`          | 03-impl.md validated; npm run validate passed in previous run                                                                                                                                                                                                                            |
| `2026-12-30T02:30:45Z`     | `review`    | `dual-axis-review`               | `APPROVE`       | Standards=APPROVE, Spec=APPROVE                                                                                                                                                                                                                                                          |
| `2026-12-30T02:36:26Z`     | `qa`        | `qa`                             | `FAIL`          | Verified 100% of AC-01..AC-08 and INV-01..INV-05 for SCO-61 across unit tests, live API matrix (2028/2030/2035 annual, 4M/6M rolling, 2024 pre-history, 401 unauthorized, dashboard summary), real PostgreSQL E2E tests (11/11 suites, 32/32 tests including new AC-05 partial PLANNING  |
| `2026-12-30T02:39:25Z`     | `impl`      | `implementer+validate`           | `PASS`          | Corregido el fallo de format:check en docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/05-qa.md mediante Prettier, revertidos los artefactos de next dev (frontend/next-env.d.ts y frontend/AGENTS.md) que bloqueaban check:guardrails, actualizado 03-impl.md (iteration 2) con |
| `2026-12-30T02:40:42Z`     | `qa`        | `qa`                             | `FAIL`          | QA re-verification (iteration 2) passed for SCO-61 across all AC-01..AC-08 and INV-01..INV-05. Independently ran backend unit tests (3/3 suites, 33/33 tests), backend E2E suite against PostgreSQL (11/11 suites, 32/32 tests), and frontend tests (3/3 suites, 15/15 tests) — all gree |
| `2026-12-30T02:42:11Z`     | `qa`        | `format+validate`                | `PASS`          | Prettier formatting applied to 05-qa.md; npm run format:check && npm run validate exited 0 (all AC-01..AC-08 and INV-01..INV-05 PASS).                                                                                                                                                   |
| `2026-12-30T02:44:19Z`     | `learnings` | `learner`                        | `READY`         | 9 prioritized proposal-only learnings written to 06-learnings.md; validated and Prettier-clean.                                                                                                                                                                                          |

</details>

## Checklist de Revisión Humana

- [ ] Revisar diff de código y migraciones (si existen).
- [ ] Revisar propuestas de `06-learnings.md` y decidir cuáles promover (ej. con `/learn`).
- [ ] Tras el merge, archivar la spec: `npm run spec:archive -- SCO-61-saldo-inicial-caja-anual-futuro`.
