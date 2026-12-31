# [SCO-31] Reemplazar todos los alerts por modales

## Resumen del Pipeline

| Campo                  | Valor                                                      |
| :--------------------- | :--------------------------------------------------------- |
| **Spec ID**            | `SCO-31`                                                   |
| **Estado Factory**     | `READY_FOR_REVIEW`                                         |
| **Rama**               | `feature/SCO-31/reemplazar-alerts-por-modales` → `develop` |
| **Notion**             | https://app.notion.com/p/3bed233cf96280569070c9a9673c5025  |
| **Ciclos Review / QA** | Review: 1 · QA: 1                                          |
| **Spec Pack**          | `docs/specs/active/SCO-31-reemplazar-alerts-por-modales/`  |

## 1. Problema y Requisitos (`01-spec.md`)

La aplicación frontend aún utiliza `alert()` nativo del navegador al fallar el guardado de la matriz presupuestaria (`/budgets/matrix`). Esto rompe la consistencia visual con el sistema de diseño, bloquea el hilo de UI sin accesibilidad ni estilos de marca y mezcla patrones de feedback.

El objetivo es eliminar todos los usos de `alert()`/`window.alert` en código productivo del frontend, reemplazándolos por un componente modal reutilizable bajo `components/ui/` que siga el Manual de Marca y los patrones de modales existentes (`role="dialog"`, `aria-modal="true"`, cierre por Escape/backdrop, touch targets ≥ 44px).

### Requisitos Funcionales

- **REQ-01:** Crear un componente reutilizable `AlertModal` en `frontend/src/components/ui/` que reciba `isOpen`, `title`, `message` y `onClose`, y renderice un modal accesible (desktop centrado / mobile bottom sheet) con botón de cierre "Entendido" o "Cerrar".
- **REQ-02:** Reemplazar el `alert(...)` de `handleSave` en `frontend/src/app/budgets/matrix/page.tsx` por la apertura de `AlertModal` mostrando el título "Error al guardar cambios" y el mensaje obtenido vía `getErrorMessage(err, 'Intente nuevamente')`.
- **REQ-03:** Al cerrar el modal de error, la página vuelve a su estado normal: los cambios pendientes (`pendingUpdates`/`dirtyCells`) se conservan para permitir reintentar el guardado y no se muestra el mensaje de éxito.
- **REQ-04:** Actualizar la prueba de `BudgetMatrixPageCoverage` para verificar el modal (aparición, texto del error y cierre) y agregar prueba unitaria del componente `AlertModal`.

### Invariantes de Dominio

- **INV-01:** Cero usos de `alert(` / `window.alert` en código productivo de `frontend/src/` (tests y mocks permitidos).
- **INV-02:** El cambio es exclusivamente de presentación/feedback: no altera contratos de API, persistencia de presupuestos, cálculos ni snapshots contables. Un guardado fallido nunca debe reportarse como exitoso ni descartar ediciones pendientes.
- **INV-03:** El modal cumple accesibilidad: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, cierre con Escape y click en backdrop, foco visible y botones con altura mínima `min-h-11` (≥ 44px).

## 2. Qué se Implementó (`03-impl.md`)

Se eliminó el único `alert()` productivo del frontend (`frontend/src/app/budgets/matrix/page.tsx:464`) y se reemplazó por el nuevo componente reutilizable `AlertModal` en `frontend/src/components/ui/AlertModal.tsx`. Al fallar el guardado de la matriz presupuestaria se abre un modal accesible con el título "Error al guardar cambios" y el mensaje de `getErrorMessage(err, 'Intente nuevamente')`; al cerrarlo se conservan `pendingUpdates`/`dirtyCells` para reintentar y no se muestra el mensaje de éxito. Se añadió la prueba unitaria `AlertModal.test.tsx` y se actualizó `BudgetMatrixPageCoverage.test.tsx` para verificar el diálogo en lugar de `window.alert`. Todo el cambio es de presentación/feedback: no se alteran contratos de API, persistencia ni cálculos contables.

### Mapa de Cambios

| Archivo                                                | Acción     | Propósito                                                                                                                                                                 |
| :----------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/src/components/ui/AlertModal.tsx`            | Creado     | Componente modal accesible reutilizable (`role="dialog"`, `aria-modal="true"`, Escape/backdrop/botón de cierre, touch targets ≥ 44px).                                    |
| `frontend/src/app/budgets/matrix/page.tsx`             | Modificado | Estado `saveError`, `setSaveError(null)` al iniciar `handleSave`, reemplazo de `alert()` por `setSaveError(...)` y render de `<AlertModal />` junto a `AutofillModal`.    |
| `frontend/src/tests/AlertModal.test.tsx`               | Creado     | Prueba unitaria del modal: no renderiza cerrado, diálogo accesible, cierre por botón/Escape/backdrop, no cierra al hacer clic dentro de la tarjeta.                       |
| `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx` | Modificado | Sustituye aserción de `window.alert` por verificación del diálogo ("Error al guardar cambios" + "Fallo red"), cierre del modal, dirty preservado y reintento de guardado. |

### Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** Ninguna (cambio 100% frontend, sin entidades ni esquema).
- **Seeds / Variables de entorno:** Ninguna.

<details>
<summary>Git diff --stat</summary>

```text
.../00-intake.md                                   | 40 ++++++++++
 .../01-spec.md                                     | 56 ++++++++++++++
 .../02-plan.md                                     | 74 ++++++++++++++++++
 .../03-impl.md                                     | 44 +++++++++++
 .../04-review.md                                   | 33 ++++++++
 .../SCO-31-reemplazar-alerts-por-modales/05-qa.md  | 55 +++++++++++++
 .../evidence/.gitkeep                              |  0
 .../history.log.md                                 | 15 ++++
 .../state.json                                     | 90 ++++++++++++++++++++++
 frontend/src/app/budgets/matrix/page.tsx           | 13 +++-
 frontend/src/components/ui/AlertModal.tsx          | 84 ++++++++++++++++++++
 frontend/src/tests/AlertModal.test.tsx             | 64 +++++++++++++++
 .../src/tests/BudgetMatrixPageCoverage.test.tsx    | 19 ++++-
 scripts/__tests__/factory-orca.test.mjs            | 45 ++++++++++-
 14 files changed, 626 insertions(+), 6 deletions(-)
```

</details>

## 3. Revisión de Código Dual-Axis (`04-review.md`)

- **Estado final:** `APPROVE`
- **Acciones requeridas antes de QA:** Ninguna. Cero `blocker` y cero `major` en ambos ejes; los nits son mejoras no bloqueantes (usar `useId()` para el ID del título, diferenciar nombre accesible del botón X, alinear tipografía del `h2`, reforzar aserciones de tests y dejar constancia del fix de línea base en `scripts/__tests__/factory-orca.test.mjs`).

<details>
<summary>Detalle por eje (Standards + Spec Compliance)</summary>

### Standards

- **Veredicto:** `APPROVE`
- **Hallazgos (`blocker` / `major` / `nit`):** 0 blockers · 0 majors · 4 nits
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:21`: `titleId` está hardcodeado (`'alert-modal-title'`). Al ser un componente reutilizable bajo `components/ui/`, dos instancias montadas generarían IDs duplicados y un `aria-labelledby` ambiguo (`INV-03`; convención del repo en `AccountModal.tsx:147` y `GoogleSignInButton.tsx:158`). **Remediación:** usar `useId()` para derivar el ID del título y actualizar la aserción del test para verificar que `aria-labelledby` coincide con el `id` del `h2` renderizado.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:61` y `:78`: el botón icono (`aria-label="Cerrar"`) y el botón de acción (`{closeLabel}` = "Cerrar") comparten el mismo nombre accesible, lo que vuelve ambiguo el selector para tecnología asistiva y para `getByRole` (`AGENTS.md §3.3` a11y). **Remediación:** diferenciar el label del icono (p. ej. `aria-label="Cerrar ventana"`) o dejar un único control de cierre.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:53`: el título `h2` usa `text-base font-bold`, mientras el `Manual de Marca §4.2` sugiere `text-lg sm:text-xl` y `font-semibold` para títulos de modales. Es una desviación menor porque la tabla habla de clases "sugeridas" y replica el patrón existente de `DeleteLoanModal.tsx:105`. **Remediación:** alinear la escala tipográfica cuando se unifique el sistema de modales.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:23-34,37-45`: el scaffolding de modal (listener de Escape, overlay `fixed inset-0 z-50`, cierre por backdrop, botón X) duplica `DeleteLoanModal.tsx:46-55,89-119`. Es un smell de _Duplicated Code_ (baseline Fowler, judgement call) ya presente en ~10 modales del repo. **Remediación:** no bloqueante para SCO-31; evaluar un primitivo `Modal` compartido en un ticket de refactor dedicado.

### Spec Compliance

- **Veredicto:** `APPROVE`
- **Hallazgos (`blocker` / `major` / `nit`):** 0 blockers · 0 majors · 3 nits
  - **nit (scope creep documentado)** — `scripts/__tests__/factory-orca.test.mjs:336-371,426-470`: cambio fuera de la superficie declarada en `02-plan.md` ("cambio 100% frontend") y de `INV-02`. Es una reparación legítima de línea base: `e65c024` subió `max_review_cycles`/`max_qa_cycles` de 2 a 3 y el test original asumía 2; el cambio deriva los límites de `getStatus(specDir).limits`, agrega aserciones para el ciclo 3 y no debilita ni toca código productivo, y quedó declarado en `03-impl.md`. **Remediación:** dejarlo documentado en el PR (o moverlo a un commit/PR de fix de línea base si se prefiere), sin acción bloqueante.
  - **nit (cobertura de AC-03)** — `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx:357-368`: el estado dirty se verifica solo de forma indirecta por la presencia del botón "Cancelar" y el reintento por `toHaveBeenCalledTimes(2)`. `AC-03` queda cubierto funcionalmente (el botón Cancelar solo renderiza con `dirtyCells.size > 0` y `handleSave` vuelve a invocar la API), pero sería más fuerte aseverar el payload del reintento (`toHaveBeenLastCalledWith` con las celdas editadas) y/o el marcador dirty de la celda. **Remediación:** opcional, reforzar esas aserciones en la próxima iteración del test.
  - **nit (cobertura de REQ-01)** — `frontend/src/tests/AlertModal.test.tsx:31,38`: el test verifica el atributo `aria-labelledby` contra el string fijo y ubica el botón por `data-testid`, pero no verifica que el texto visible del botón sea "Cerrar" ni la relación real `aria-labelledby → id` del título (`REQ-01`, `AC-01`). **Remediación:** agregar `expect(screen.getByTestId('alert-modal-close')).toHaveTextContent('Cerrar')` y, con `useId()`, verificar que el `id` del `h2` coincide con `aria-labelledby`.

</details>

## 4. Verificación QA y Evidencia (`05-qa.md`)

| ID       | Caso de Prueba Ejecutado                                                                                                                                                                 | Tipo | Resultado | Evidencia                                              |
| :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- | :-------- | :----------------------------------------------------- |
| `AC-01`  | `AlertModal` con `isOpen=true`: renderiza `role="dialog"` y `aria-modal="true"` con título y mensaje; Escape, botón de cierre y clic en backdrop invocan `onClose`.                      | Unit | `PASS`    | `frontend/src/tests/AlertModal.test.tsx`               |
| `AC-02`  | `api.budgets.updateBudgetMatrix` rechaza con `Fallo red` al pulsar "Guardar Todo": se muestra modal con "Error al guardar cambios" + "Fallo red" y no se invoca `window.alert`.          | Int  | `PASS`    | `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx` |
| `AC-03`  | Al cerrar el modal de error, la matriz sigue dirty (botón "Cancelar" visible), no se muestra "¡Guardado con éxito!" y un nuevo guardado vuelve a llamar a la API.                        | Int  | `PASS`    | `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx` |
| `AC-04`  | Búsqueda de `alert(` en `frontend/src/` (excluyendo tests): cero coincidencias; suites `AlertModal` y `BudgetMatrixPageCoverage` pasan en verde.                                         | Int  | `PASS`    | `frontend/src/tests/`                                  |
| `INV-01` | Cero usos de `alert(` / `window.alert` en código productivo de `frontend/src/` (solo aparecen en tests/mocks como `window.alert = jest.fn()` y `expect(...).not.toHaveBeenCalled`).      | Int  | `PASS`    | grep + tests                                           |
| `INV-02` | Cambio exclusivamente de presentación/feedback: sin alterar contratos de API, persistencia ni cálculos; guardado fallido nunca se reporta como exitoso ni descarta ediciones pendientes. | Int  | `PASS`    | `03-impl.md`, `page.tsx` (`handleSave`)                |
| `INV-03` | Modal accesible: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, cierre con Escape/backdrop, foco visible (`autoFocus`), botones `min-h-11` (≥ 44px).                           | Unit | `PASS`    | `frontend/src/components/ui/AlertModal.tsx`            |

### Verificación Visual y de Navegador

- **Rutas verificadas:** No se pudo verificar en browser real. `requires_ui_qa: true` pero el entorno de este worker carece de `frontend/node_modules` (Next.js no instalado) y de Chromium de Playwright; no fue posible levantar frontend (puerto 3000) ni ejecutar `npx playwright test`.
- **Errores de consola / red:** No se pudo medir (sin servidor frontend levantado).
- **Capturas en `evidence/`:** Ninguna (sin ejecución de browser). Directorio `evidence/` creado vacío.

> Nota: la verificación de comportamiento del modal (aparición, texto, cierre, dirty preservado, ausencia de `window.alert`) está cubierta por los tests Jest en jsdom reportados verdes y aprobados en la revisión Dual-Axis. La verificación visual de browser queda pendiente para ejecutarse en un entorno con `frontend` instalado y Playwright Chromium disponibles, capturando desktop (1280x720) y móvil (375x812) en `SPEC_DIR/evidence/`.

## 5. Telemetría y Fricciones (Batch Learner)

> Los aprendizajes compuestos se consolidan fuera del flujo por ticket vía `batch-learner` (cada ~5 días).

### Fricciones Registradas

- `[impl/validate_fail]` npm run validate failed (tail): ✔ Factory v2 lifecycle works without 06-learnings.md and renders telemetry & frictions in PR_BODY (21.708625ms) ✔ collectBatchLearnings aggregates active & recent archive specs, ignores legacy & old specs, and detects empty signal (4.54225ms) ℹ tests 11 ℹ suites 0 ℹ pass 9 ℹ fail 2 ℹ cancelled 0 ℹ skipped 0 ℹ todo 0 ℹ duration_ms 97.079125 ✖ failing tests: test at
- `[qa/validate_fail]` npm run validate failed after QA (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm run test:integra
- `[pr/finalize_fail]` npm run validate failed during finalize (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm run test:

<details>
<summary>Histórico completo de ejecuciones (history.log.md)</summary>

# History Log — SCO-31 (reemplazar-alerts-por-modales)

| Timestamp (UTC)            | Stage    | Agent / Gate           | Result           | Notes                                                                                                                                                                                                                                                                                                                            |
| :------------------------- | :------- | :--------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2026-12-31T23:19:46.170Z` | `intake` | `factory-bootstrap`    | `READY`          | Branch `feature/SCO-31/reemplazar-alerts-por-modales` initialized from `develop`                                                                                                                                                                                                                                                 |
| `2026-12-31T23:19:53Z`     | `plan`   | `orca-factory`         | `BEGIN`          | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2026-12-31T23:20:45Z`     | `plan`   | `orca-factory`         | `READY`          | Spec + plan valid (requires_ui_qa=true)                                                                                                                                                                                                                                                                                          |
| `2026-12-31T23:20:47Z`     | `impl`   | `orca-factory`         | `BEGIN`          | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2026-12-31T23:25:05Z`     | `impl`   | `implementer+validate` | `CONTRACT_ERROR` | npm run validate failed (tail): ✔ Factory v2 lifecycle works without 06-learnings.md and renders telemetry & frictions in PR_BODY (21.708625ms) ✔ collectBatchLearnings aggregates active & recent archive specs, ignores legacy & old specs, and detects empty signal (4.54225ms) ℹ tests 11 ℹ suites 0 ℹ pass 9 ℹ fail 2 ℹ can |
| `2026-12-31T23:29:03Z`     | `impl`   | `implementer+validate` | `PASS`           | Deterministic format + validate gate passed                                                                                                                                                                                                                                                                                      |
| `2026-12-31T23:29:11Z`     | `review` | `orca-factory`         | `BEGIN`          | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2026-12-31T23:30:59Z`     | `review` | `code-reviewer`        | `APPROVE`        | Review cycle 1 approved both axes                                                                                                                                                                                                                                                                                                |
| `2026-12-31T23:31:05Z`     | `qa`     | `orca-factory`         | `BEGIN`          | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2026-12-31T23:34:58Z`     | `qa`     | `qa+validate`          | `FAIL`           | npm run validate failed after QA (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverag |
| `2026-12-31T23:36:03Z`     | `qa`     | `qa+validate`          | `PASS`           | QA cycle 1 passed and validate succeeded                                                                                                                                                                                                                                                                                         |
| `2026-12-31T23:36:14Z`     | `pr`     | `orca-factory`         | `FAIL`           | npm run validate failed during finalize (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- -- |

</details>

## Checklist de Revisión Humana

- [ ] Revisar diff de código y migraciones (si existen).
- [ ] Tras el merge, archivar la spec: `npm run spec:archive -- SCO-31-reemplazar-alerts-por-modales`.
