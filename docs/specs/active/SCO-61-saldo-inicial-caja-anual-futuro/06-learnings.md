---
spec_id: SCO-61
stage: learnings
schema_version: 1
status: ready
author_agent: learner
updated_at: '2026-12-30T02:45:00Z'
---

# Propuestas de Aprendizaje Compuesto: Saldo inicial en caja anual en 0 cuando me voy muchos periodos hacia el futuro

> Este informe es **solo propuesta** (el agente `learner` no modifica guardrails, docs ni código automáticamente). El revisor humano decide qué promover en el PR o en una tarea posterior (por ejemplo vía `/learn`).

## Resumen de Fricciones del Ciclo

- **Falsos `FAIL` en QA por Prettier sobre `05-qa.md` (2 ciclos extra):** Tanto en QA ciclo 1 (`02:36:26Z`) como en QA ciclo 2 (`02:40:42Z`), todos los criterios `AC-01`..`AC-08` e invariantes `INV-01`..`INV-05` pasaron funcionalmente, pero el paso post-QA `run_monorepo_validate()` (`.agents/workflows/ticket-factory/run.py:595-601`) ejecutó `npm run validate` (`prettier --check .`) y reprobó ambos ciclos porque `05-qa.md` (que no está en `.prettierignore`) no había sido formateado por Prettier. El cierre requirió un ciclo adicional de `implementer` (`02:39:25Z`) y un formateo manual final (`02:42:11Z`).
- **Artefactos volátiles de `next dev` bloqueando `check:guardrails`:** Durante QA ciclo 1, levantar el frontend con `next dev` mutó `frontend/next-env.d.ts` (referenciando `.next/dev/types`) y generó/alteró `frontend/AGENTS.md`, provocando un fallo de `check:guardrails` (`scripts/check-guardrails.mjs:7-16`) que obligó a revertir ambos archivos en el ciclo 2 de `implementer`.
- **Dos pausas de `budget-guard` por límite de tokens insuficiente:** En `history.log.md`, la corrida se detuvo dos veces por `PAUSED_BUDGET`: primero en `plan` tras `2.500.000` tokens (`02:12:38Z`) y luego en `impl` tras `6.000.000` tokens (`02:29:08Z`), muy por encima del ejemplo `max_tokens: 2500000` para las 6 fases documentado en `.agents/skills/ticket-factory/SKILL.md:98` y `.agents/workflows/ticket-factory/run.py:32`.
- **Diagnóstico impreciso de la observación visual `2030` vs `Ene 2029..May 2029` en `05-qa.md`:** `05-qa.md` atribuyó el desfase de `-1` año en `evidence/desktop-annual-2030.png` a un supuesto parseo UTC de `YYYY-MM-01` en timezone `UTC-3`. La inspección directa del código descarta esa causa: `formatMonthHeader` (`frontend/src/components/reports/forecast-helpers.ts:79-86`) usa únicamente regex sobre el string `YYYY-MM` (sin `new Date()`). El desfase real proviene de una condición de carrera de respuestas HTTP obsoletas entre `e2e/cash-flow-future-opening-balance.spec.ts:61-86` (hace clic en `Anual` sin esperar la respuesta `2026-01` y luego usa `waitForResponse` sin filtrar `startPeriod`) y `ForecastReportWorkspace.tsx:129-151,173` (no usa `AbortController`/secuencia y actualiza `navigatorLabel` de forma síncrona).
- **Revisión Dual-Axis limpia (`APPROVE` en ciclo 1):** `04-review.md` no encontró blockers ni majors; dejó nits de precisión decimal (`toFixed(4)`), flag argument/DRY en `forecast-periods.helper.ts`, rigor de `typeorm-reports.query.spec.ts` y profundidad de tests menores (los E2E de `AC-05` y `AC-06` ya fueron cerrados en QA ciclo 1).
- **Subagente `browser` ausente:** QA tuvo que detectar en tiempo de ejecución que `browser` no estaba registrado y recurrir directamente a Playwright Chromium.

## Propuestas de Guardrails Deterministas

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

## Propuestas para Verdad Viva y ADRs

7. **[P7 — Medio ROI] Actualizar `docs/architecture/FEATURE_MAP.md` (sección `3.12 reports`):**
   - **Objetivo:** `docs/architecture/FEATURE_MAP.md:207`.
   - **Cambio concreto:** Documentar brevemente que `GET /api/reports/cash-flow/real-vs-projected` opera en modo solo lectura (`readOnlyCalendarPeriods: true`, sin crear períodos `PLANNING` huérfanos) y arrastra el último `closing_balance` de cuentas `isCashOrBank = true` con `start_date < periods[0].startDate`. Dejar explícito que `income-statement/real-vs-projected` aún usa `ensureMonthlyPeriods` hasta su migración en ticket separado.
   - **ADR:** No se requiere un ADR nuevo; el contrato cabe en la sección `3.12` existente.

8. **[P8 — Bajo ROI] Registrar ticket de seguimiento para `IncomeStatementForecastUseCase` read-only y nits opcionales de cobertura:**
   - **Objetivo:** Backlog Notion (`Tablero de tareas`).
   - **Cambio concreto:** Agrupar en un ticket pequeño: (a) evaluar y migrar `IncomeStatementForecastUseCase` (`backend/src/reports/application/use-cases/income-statement-forecast.use-case.ts:79-89`) a lectura read-only para eliminar el flag booleano `readOnlyCalendarPeriods`; (b) cubrir opcionalmente los dos nits restantes de `04-review.md` (`AC-05` con período `PLANNING` persistido y `[]` filas en `cash-flow-statement.use-case.spec.ts`, y selección `Mensual 2030-03` en `ForecastReportWorkspace.test.tsx`). Nota: los E2E de `AC-05` y `AC-06` señalados en `04-review.md` ya quedaron cubiertos en QA ciclo 1.

## Propuestas para Skills y Reglas

9. **[P9 — Bajo ROI] Ajustar `.agents/skills/ticket-factory/SKILL.md` y el prompt de `qa` en `run.py` (sin tocar `AGENTS.md`):**
   - **Objetivo:** `.agents/skills/ticket-factory/SKILL.md:98` y `.agents/workflows/ticket-factory/run.py:561-579` (`AGENTS.md` se mantiene intacto en `17.841` bytes, muy por debajo del tope de `24 KB`).
   - **Cambio concreto:**
     - En `SKILL.md:98`, recalibrar el valor de ejemplo `max_tokens` (separando recomendaciones según complejidad `Facil`/`Medio`/`Dificil`, reflejando que tickets `Medio` con E2E consumieron `> 6M` tokens acumulados).
     - En el prompt del subagente `qa` (`run.py:561-579`), añadir tres reglas breves: (1) ejecutar `npx prettier --write` sobre `05-qa.md` y tests creados antes de cerrar; (2) preferir `next build && next start` (o revertir `frontend/next-env.d.ts` y `frontend/AGENTS.md` si se usó `next dev`); (3) usar Playwright Chromium directamente cuando el subagente `browser` no esté registrado, filtrando siempre los parámetros de query relevantes (`startPeriod`, etc.) en `page.waitForResponse`.
