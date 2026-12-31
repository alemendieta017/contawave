---
spec_id: SCO-61
stage: plan
schema_version: 1
status: ready
author_agent: architect
updated_at: '2026-12-30T02:15:00Z'
---

# Plan Técnico: Arrastre del último saldo de caja en Cash Flow para períodos futuros sin snapshots

## Bounded Contexts y Superficie Impactada

- **Bounded contexts backend:** `reports` (único contexto con cambios productivos en `backend/src/reports/`). Consumidores sin cambios productivos: `dashboard` (`GetDashboardSummaryUseCase` invoca `CashFlowStatementForecastUseCase` con `rolling=true`, cubierto automáticamente) y `periods` (`EnsurePeriodService` verificado en no-regresión de `AC-08`). Impacto solo en mock de test de `loans` (`backend/test/loans/integration/loans-reporting.spec.ts`).
- **Paquete compartido (`shared`):** Ninguno. El contrato `CashFlowStatementForecastReport` / `CashFlowMonthForecast` ya transporta `initialCash`, `netFlow` y `finalCash` por mes sin cambios de esquema.
- **Frontend (`frontend`):** Sin cambios productivos (ni estilos, ni copy, ni componentes). `ForecastReportWorkspace`, `ForecastMatrixGrid` y `ForecastMobileView` ya consumen `initialCash`, `netFlow` y `finalCash` directamente de la API. Solo se agregan tests unitarios de regresión en `frontend/src/tests/`.

## Diseño por Capas

### Shared (`@sistema-contable/shared`)

- Sin cambios en esquemas Zod, enums ni helpers. Se reutilizan intactos `CashFlowStatementForecastReport`, `CashFlowMonthForecast` y `ForecastPeriodStatus`.

### Backend (`domain` → `application` → `infrastructure`)

- **Domain:** Sin cambios. El bounded context `reports` es un módulo CQRS-lite de solo lectura/agregación sobre el ledger y snapshots de `periods`; no posee capa `domain/` propia.
- **Application:**
  - **`backend/src/reports/application/ports/reports-query.port.ts`:**
    - Declarar la interfaz de proyección `AccountClosingBalanceRecord` (`{ accountId: string; closingBalance: number }`).
    - Añadir el método abstracto `findLatestCashClosingBalancesBeforeDate(userId: string, beforeStartDate: string, accountIds?: string[]): Promise<AccountClosingBalanceRecord[]>`.
  - **`backend/src/reports/application/helpers/forecast-periods.helper.ts`:**
    - Añadir la opción opt-in `readOnlyCalendarPeriods?: boolean` (default `false`) en `ResolveForecastPeriodsOptions`.
    - En `resolveCalendarYearPeriods`, cuando `readOnlyCalendarPeriods` es `true`, reemplazar la llamada a `reportsQuery.ensureMonthlyPeriods(userId, periodNames)` por una lectura pura usando el puerto existente `reportsQuery.findPeriodsByIdsOrNames(userId, periodNames)`:
      - Indexar períodos persistidos por `name` (`Map<string, ReportPeriodRecord>`).
      - Recorrer `m = 1..12` para `targetYear`: reutilizar el registro persistido si existe (preservando sus presupuestos y snapshots) o construir `buildSyntheticPeriod(userId, targetYear, m, 'PLANNING')` (`__isSynthetic: true`) si falta.
    - Cuando `readOnlyCalendarPeriods` es `false`/omitido, mantener el comportamiento intacto para no alterar `IncomeStatementForecastUseCase`.
    - Nota sobre imports y pureza: se mantienen únicamente imports relativos; no se introduce lógica de persistencia ni excepciones HTTP.
  - **`backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts`:**
    - En `execute()`, pasar `readOnlyCalendarPeriods: true` a `resolveForecastPeriods(...)` (aplica en `rolling=false`; en `rolling=true` ya era read-only).
    - Derivar `const liquidAccounts = accountsList.filter((acc) => acc.isCashOrBank);` (sin filtrar por `status`, preservando `INV-01` y los supuestos de `01-spec.md`).
    - Reemplazar la firma y cuerpo de `loadInitialOpeningCash(period)` por `loadInitialOpeningCash(userId, period, liquidAccounts)`:
      1. Si `liquidAccounts.length === 0`, retornar `0` sin consultas adicionales.
      2. Construir `liquidAccountIds = new Set(liquidAccounts.map((acc) => acc.id))` y `explicitOpeningByAccountId = new Map<string, number>()`.
      3. Si `!period.__isSynthetic`, invocar `findAccountPeriodBalancesWithAccounts(period.id, true)` y registrar en `explicitOpeningByAccountId` cada fila cuyo `accountId` esté en `liquidAccountIds` (`Number(bal.openingBalance || 0)`), conservando valores explícitos incluso cuando sean `0` o negativos.
      4. Calcular `missingAccountIds = liquidAccounts.map((acc) => acc.id).filter((id) => !explicitOpeningByAccountId.has(id))`.
      5. Si `missingAccountIds.length > 0` (cubre tanto `period.__isSynthetic` como períodos persistidos `PLANNING`/`OPEN` con snapshots faltantes totales o parciales), invocar `findLatestCashClosingBalancesBeforeDate(userId, String(period.startDate), missingAccountIds)` y guardar los resultados en `fallbackClosingByAccountId` verificando `liquidAccountIds.has(row.accountId)`.
      6. Sumar para cada cuenta en `liquidAccounts`: `explicitOpeningByAccountId.has(acc.id) ? explicitOpeningByAccountId.get(acc.id)! : (fallbackClosingByAccountId.get(acc.id) ?? 0)` (nunca usar falsy `||` para no pisar cierres iguales a `0`, y preservar signos negativos).
    - Mantener sin cambios el encadenamiento `initialCash = i === 0 ? ... : runningCash`, `finalCash = initialCash + netFlow` y `runningCash = finalCash` (`INV-03`).
    - Al no invocar `ensureMonthlyPeriods`, la ejecución de Cash Flow queda estrictamente de solo lectura (`INV-05`), sin crear, modificar ni eliminar períodos, snapshots ni asientos.
    - No se modifica `IncomeStatementForecastUseCase`, `BalanceSheetUseCase`, `ReconstructBalancesUseCase`, `BalanceUpdateService` ni `GetBudgetMatrixUseCase`.
- **Infrastructure:**
  - **`backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`:**
    - Implementar `findLatestCashClosingBalancesBeforeDate(userId, beforeStartDate, accountIds?)`:
      - Guard defensivo: si `accountIds !== undefined && accountIds.length === 0`, retornar `[]`.
      - Query SQL parametrizada (cero interpolación de valores) con `DISTINCT ON (apb."account_id")`:
        ```sql
        SELECT DISTINCT ON (apb."account_id")
               apb."account_id" AS "accountId",
               apb."closing_balance" AS "closingBalance"
        FROM "account_period_balances" apb
        INNER JOIN "periods" p ON p."id" = apb."period_id"
        INNER JOIN "accounts" a ON a."id" = apb."account_id"
        WHERE p."user_id" = $1
          AND a."user_id" = $1
          AND a."is_cash_or_bank" = true
          AND p."start_date" < $2::date
          [AND apb."account_id" = ANY($3::uuid[])]
        ORDER BY apb."account_id", p."start_date" DESC, p."name" DESC
        ```
      - Mapear `closingBalance: Number(r.closingBalance || 0)` (preservando `0` y negativos, dado que PostgreSQL devuelve `DECIMAL` como string).
      - Aprovecha los índices existentes: `periods(user_id, start_date)`, `periods(user_id, name)` y `account_period_balances(account_id, period_id)`.
      - Garantías: aislamiento por tenant en `periods` y `accounts` (`INV-04`), solo cuentas líquidas (`INV-01`), snapshot estrictamente anterior más reciente incluyendo cierres en `0` (`INV-02`), y salto automático de períodos `PLANNING` vacíos porque el `INNER JOIN` con `account_period_balances` ignora períodos sin fila para esa cuenta.
  - **`reports.controller.ts` y `reports.module.ts`:** Sin cambios.

### Frontend (Next.js + Tailwind + Manual de Marca)

- Sin cambios productivos en `frontend/src/app/reports/cash-flow/page.tsx`, `ForecastReportWorkspace.tsx`, `ForecastMatrixGrid.tsx` ni `ForecastMobileView.tsx`.
- Verificación de flujo ya existente:
  - En `ForecastReportWorkspace.tsx`, `viewMode === 'annual'` y `viewMode === 'monthly'` consultan `rolling: false` (`startPeriod: 'YYYY-01'`, `months: 12`); `four_months` y `six_months` consultan `rolling: true`. `cashFlowSummary.initialCash` toma `targetMonths[0].initialCash`, `finalCash` toma `targetMonths[targetMonths.length - 1].finalCash` y `netFlow` calcula `totalEntradas - totalSalidas` (coincide con `sum(m.netFlow)` en meses proyectados).
  - En `ForecastMatrixGrid.tsx` y `ForecastMobileView.tsx`, los importes ya usan `tabular-nums`, alineación derecha y `formatCurrency(...)`.
- Solo se añaden tests unitarios de regresión en Happy DOM para validar renderizado de saldos arrastrados (positivos, con egreso en mes intermedio y negativos) tanto en desktop (`Anual`/`Mensual`) como en móvil.

## Persistencia, Migraciones y Seeds

- **Cambios de esquema DB:** No. Se utilizan las tablas y columnas existentes (`periods`, `account_period_balances`, `accounts`) y sus índices actuales (`user_id, start_date`, `user_id, name`, `account_id, period_id`).
- **Impacto en seeds:** No. `default.scenario.ts` y `base.scenario.ts` permanecen intactos; de hecho, el seed `default` (`2026-01`..`2027-12`) sirve directamente para reproducir y verificar escenarios futuros (`2028`, `2030`) en QA.

## Trazabilidad y Plan de Tareas

| Tarea                                                                                                                                                           | Capa / Archivos clave                                                                                                                                                                                                                                                                                                                                  | Cubre (`REQ` / `INV`)                                                                    |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| T1: Añadir `AccountClosingBalanceRecord` y `findLatestCashClosingBalancesBeforeDate` en el puerto CQRS-lite                                                     | `backend/src/reports/application/ports/reports-query.port.ts`                                                                                                                                                                                                                                                                                          | `REQ-01`, `REQ-02`, `INV-01`, `INV-02`, `INV-04`                                         |
| T2: Implementar `findLatestCashClosingBalancesBeforeDate` en TypeORM con `DISTINCT ON`, cast `::date` y filtro estricto de tenant/liquidez                      | `backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`                                                                                                                                                                                                                                                                      | `REQ-01`, `INV-01`, `INV-02`, `INV-04`, `INV-05`                                         |
| T3: Soportar `readOnlyCalendarPeriods` en `resolveForecastPeriods` usando `findPeriodsByIdsOrNames` + períodos sintéticos                                       | `backend/src/reports/application/helpers/forecast-periods.helper.ts`                                                                                                                                                                                                                                                                                   | `REQ-03`, `REQ-04`, `INV-04`, `INV-05`                                                   |
| T4: Activar `readOnlyCalendarPeriods: true` y reescribir `loadInitialOpeningCash` con merge explícito + fallback por cuenta líquida                             | `backend/src/reports/application/use-cases/cash-flow-statement.use-case.ts`                                                                                                                                                                                                                                                                            | `REQ-01`, `REQ-02`, `REQ-03`, `REQ-04`, `INV-01`, `INV-02`, `INV-03`, `INV-04`, `INV-05` |
| T5: Actualizar mocks de `ReportsQueryPort` en specs existentes que usan `jest.Mocked<ReportsQueryPort>` o mock parcial con cuenta líquida                       | `backend/test/reports/application/use-cases/cash-flow-statement.use-case.spec.ts`, `income-statement-forecast.use-case.spec.ts`, `balance-sheet.use-case.spec.ts`, `backend/test/reports/integration/{net-worth-evolution,fast-reports,get-category-statistics,balance-propagation}.spec.ts`, `backend/test/loans/integration/loans-reporting.spec.ts` | `REQ-03`, `REQ-04`                                                                       |
| T6: Añadir tests unitarios espejo 1:1 backend (`typeorm-reports.query.spec.ts`, `forecast-periods.helper.spec.ts`, `cash-flow-statement.use-case.spec.ts`)      | `backend/test/reports/infrastructure/persistence/queries/typeorm-reports.query.spec.ts`, `backend/test/reports/application/helpers/forecast-periods.helper.spec.ts`, `backend/test/reports/application/use-cases/cash-flow-statement.use-case.spec.ts`                                                                                                 | `REQ-01`, `REQ-02`, `REQ-03`, `REQ-04`, `INV-01`, `INV-02`, `INV-03`, `INV-04`, `INV-05` |
| T7: Añadir tests unitarios de regresión frontend (desktop Anual/Mensual + móvil) para arrastre de `initialCash` y encadenamiento                                | `frontend/src/tests/ForecastReportWorkspace.test.tsx`, `frontend/src/tests/ForecastMatrixGrid.test.tsx`, `frontend/src/tests/ForecastMobileView.test.tsx`                                                                                                                                                                                              | `REQ-05`, `INV-03`                                                                       |
| T8: Añadir verificación E2E/BD real del endpoint `cash-flow/real-vs-projected` (sin períodos `PLANNING` huérfanos + aislamiento tenant + `EnsurePeriodService`) | `backend/test/reports/e2e/cash-flow-future-opening-balance.e2e-spec.ts`                                                                                                                                                                                                                                                                                | `REQ-01`, `REQ-02`, `REQ-03`, `REQ-04`, `INV-01`, `INV-02`, `INV-03`, `INV-04`, `INV-05` |

## Estrategia de Pruebas

- **Unitarios Backend (espejo 1:1 en `backend/test/`):**
  - `typeorm-reports.query.spec.ts` (nuevo): verificar guard de `accountIds = []`, bindings SQL (`$1`, `$2::date`, `$3::uuid[]`), cláusulas `p."user_id" = $1 AND a."user_id" = $1`, `a."is_cash_or_bank" = true`, `p."start_date" < $2::date`, `ORDER BY apb."account_id", p."start_date" DESC, p."name" DESC`, conversión numérica de strings `DECIMAL` (`'0.0000'`, `'-500000.0000'`, `'3000000.0000'`) y omisión de `ANY(...)` cuando `accountIds` es `undefined`.
  - `forecast-periods.helper.spec.ts`: mantener test existente de `rolling: false` sin flag (`ensureMonthlyPeriods` llamado); agregar tests con `readOnlyCalendarPeriods: true` verificando que nunca llama a `ensureMonthlyPeriods`, llama a `findPeriodsByIdsOrNames`, conserva períodos persistidos existentes (p. ej. `2030-03`) y rellena los faltantes con `__isSynthetic: true`.
  - `cash-flow-statement.use-case.spec.ts`:
    - Migrar los mocks de `ensureMonthlyPeriods` (líneas 146, 332, 612, 643, 674, 747, 846, 1003, 1475, 1812) a `findPeriodsByIdsOrNames`, ajustando los `expect(result.months).toHaveLength(...)` parciales (1, 2, 3) a `12` meses y seleccionando el período persistido por `periodName`.
    - Nuevos casos cubriendo `AC-01` (anual `2030` sin snapshots -> `5.000.000` y continuidad `INV-03`), `AC-02` (exclusión de `isCashOrBank = false` y respeto de cierre `0` más reciente), `AC-03` (salida programada `1.000.000` en `2030-03` en Anual y Mensual), `AC-04` (`rolling=true` sintético), `AC-05` (`PLANNING` persistido vacío y merge parcial preservando `openingBalance` explícito incluso si es `0`), `AC-06` (sobregiro `-500.000`, año `2024` anterior a primer snapshot y usuario sin snapshots -> `0`), `AC-07` (`userId` pasado a todas las consultas y filtrado por `liquidAccountIds`), y `AC-08` (`ensureMonthlyPeriods` nunca llamado).
- **Integración Backend:** Actualizar mocks en `net-worth-evolution.spec.ts`, `fast-reports.spec.ts`, `get-category-statistics.spec.ts`, `balance-propagation.spec.ts` y `loans-reporting.spec.ts`. Verificar que `commitments-reporting.spec.ts` sigue pasando sin cambios (cero cuentas líquidas en su test sintético y cuenta líquida completa en el persistido).
- **E2E Backend (PostgreSQL real):** `backend/test/reports/e2e/cash-flow-future-opening-balance.e2e-spec.ts` levantando `AppModule`, sembrando dos usuarios (A con períodos `2026-01`..`2027-12`, cuentas `Banco`, `Efectivo` cerrando en `0`, `Acciones` no líquida y caso negativo; B sin snapshots o con `200.000`), consultando `GET /api/reports/cash-flow/real-vs-projected` en `rolling=false` y `rolling=true` para `2030`, verificando en la tabla `periods` que no se insertaron filas `PLANNING` huérfanas, validando aislamiento entre usuarios y confirmando que una llamada posterior a `EnsurePeriodService.ensurePeriod(userA, '2030-01')` conserva el arrastre.
- **Unitarios Frontend (Happy DOM):** Extender `ForecastReportWorkspace.test.tsx`, `ForecastMatrixGrid.test.tsx` y `ForecastMobileView.test.tsx` con datos de año futuro `2030` (`initialCash = 5.000.000`, salida en `2030-03` -> `finalCash = 4.000.000`, y caso negativo `-500.000`) verificando KPI `Saldo Inicial`, fila `Saldo Inicial de Caja`, `Flujo Neto`, `Saldo Final Proyectado` / `SALDO FINAL DE CAJA` y tarjetas móviles.
- **QA Navegador / Playwright E2E:** Con seed `default` (`test@sistema.com` / `password123`), abrir `/reports/cash-flow` en desktop y móvil (`390px`), avanzar a **Anual 2030**, **Mensual 2030-03**, **Cuatrimestral** y **Semestral** iniciando en `2030-01`, verificar coincidencia del `Saldo Inicial` con el último cierre líquido de `2027-12` (y encadenamiento con cualquier cuota programada), inspeccionar consola/red (`0` errores) y confirmar en DB que `SELECT name, status FROM periods WHERE name >= '2028-01'` no muestra períodos `PLANNING` creados por la consulta.
- **Validación integral:** `npm run validate` con 0 errores y 0 warnings (incluyendo `coverageThreshold` en los 3 workspaces, ESLint 10, `jscpd`, `knip` y guardrails).

## Riesgos y Decisiones de Diseño

- **Decisión 1 — Flag `readOnlyCalendarPeriods` opt-in en lugar de modificar `ensureMonthlyPeriods`:** Cambiar el comportamiento de `ensureMonthlyPeriods` violaría su contrato nominal y alteraría `IncomeStatementForecastUseCase` (fuera de alcance en `01-spec.md`). El flag opt-in mantiene intacto el resto del módulo, reutiliza `findPeriodsByIdsOrNames` sin duplicar SQL y resuelve `REQ-04` / `INV-05` con cero escrituras.
- **Decisión 2 — Query dedicada `DISTINCT ON` parametrizada por `accountIds` faltantes:** En el caso común (períodos históricos/actuales con snapshots completos), `missingAccountIds` está vacío y no se ejecuta ninguna query extra. En períodos futuros o `PLANNING` vacíos, una sola consulta SQL con `INNER JOIN` resuelve el último cierre por cuenta líquida saltando automáticamente huecos y períodos sin snapshot.
- **Decisión 3 — Preservar `acc.isCashOrBank` sin filtro de `status`:** Alineado con `TypeOrmReportsQuery.findAccountPeriodBalancesWithAccounts` y el supuesto explícito de `01-spec.md` (`REQ-01`, `INV-01`), evitando divergencias con saldos históricos de cuentas líquidas inactivadas con remanente.
- **Riesgo de regresión en tests existentes con mocks parciales de `ReportsQueryPort`:** Identificado en el análisis; mitigado actualizando explícitamente los 7 specs con `jest.Mocked<ReportsQueryPort>` más `loans-reporting.spec.ts` (que incluye `ACC_BANK_ID` con `isCashOrBank: true` y mock de `findAccountPeriodBalancesWithAccounts` vacío).
- **Riesgo de uso de operadores falsy con cierres en `0`:** Mitigado usando `Map.has()` y nullish coalescing (`?? 0`) en `loadInitialOpeningCash`, nunca `||` sobre resultados resueltos de cuentas.
