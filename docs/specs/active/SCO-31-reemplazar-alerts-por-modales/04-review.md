---
spec_id: SCO-31
stage: review
schema_version: 1
status: approved
author_agent: code-reviewer
updated_at: '2026-12-31T23:40:00Z'
iteration: 1
---

# Revisión de Código Dual-Axis: Reemplazar alerts nativos por modales

## Eje 1: Standards (`code-reviewer`)

- **Veredicto:** `APPROVE`
- **Hallazgos (`blocker` / `major` / `nit`):** 0 blockers · 0 majors · 4 nits
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:21`: `titleId` está hardcodeado (`'alert-modal-title'`). Al ser un componente reutilizable bajo `components/ui/`, dos instancias montadas generarían IDs duplicados y un `aria-labelledby` ambiguo (`INV-03`; convención del repo en `AccountModal.tsx:147` y `GoogleSignInButton.tsx:158`). **Remediación:** usar `useId()` para derivar el ID del título y actualizar la aserción del test para verificar que `aria-labelledby` coincide con el `id` del `h2` renderizado.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:61` y `:78`: el botón icono (`aria-label="Cerrar"`) y el botón de acción (`{closeLabel}` = "Cerrar") comparten el mismo nombre accesible, lo que vuelve ambiguo el selector para tecnología asistiva y para `getByRole` (`AGENTS.md §3.3` a11y). **Remediación:** diferenciar el label del icono (p. ej. `aria-label="Cerrar ventana"`) o dejar un único control de cierre.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:53`: el título `h2` usa `text-base font-bold`, mientras el `Manual de Marca §4.2` sugiere `text-lg sm:text-xl` y `font-semibold` para títulos de modales. Es una desviación menor porque la tabla habla de clases "sugeridas" y replica el patrón existente de `DeleteLoanModal.tsx:105`. **Remediación:** alinear la escala tipográfica cuando se unifique el sistema de modales.
  - **nit** — `frontend/src/components/ui/AlertModal.tsx:23-34,37-45`: el scaffolding de modal (listener de Escape, overlay `fixed inset-0 z-50`, cierre por backdrop, botón X) duplica `DeleteLoanModal.tsx:46-55,89-119`. Es un smell de _Duplicated Code_ (baseline Fowler, judgement call) ya presente en ~10 modales del repo. **Remediación:** no bloqueante para SCO-31; evaluar un primitivo `Modal` compartido en un ticket de refactor dedicado.

## Eje 2: Spec Compliance (`code-reviewer`)

- **Veredicto:** `APPROVE`
- **Hallazgos (`blocker` / `major` / `nit`):** 0 blockers · 0 majors · 3 nits
  - **nit (scope creep documentado)** — `scripts/__tests__/factory-orca.test.mjs:336-371,426-470`: cambio fuera de la superficie declarada en `02-plan.md` ("cambio 100% frontend") y de `INV-02`. Es una reparación legítima de línea base: `e65c024` subió `max_review_cycles`/`max_qa_cycles` de 2 a 3 y el test original asumía 2; el cambio deriva los límites de `getStatus(specDir).limits`, agrega aserciones para el ciclo 3 y no debilita ni toca código productivo, y quedó declarado en `03-impl.md`. **Remediación:** dejarlo documentado en el PR (o moverlo a un commit/PR de fix de línea base si se prefiere), sin acción bloqueante.
  - **nit (cobertura de AC-03)** — `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx:357-368`: el estado dirty se verifica solo de forma indirecta por la presencia del botón "Cancelar" y el reintento por `toHaveBeenCalledTimes(2)`. `AC-03` queda cubierto funcionalmente (el botón Cancelar solo renderiza con `dirtyCells.size > 0` y `handleSave` vuelve a invocar la API), pero sería más fuerte aseverar el payload del reintento (`toHaveBeenLastCalledWith` con las celdas editadas) y/o el marcador dirty de la celda. **Remediación:** opcional, reforzar esas aserciones en la próxima iteración del test.
  - **nit (cobertura de REQ-01)** — `frontend/src/tests/AlertModal.test.tsx:31,38`: el test verifica el atributo `aria-labelledby` contra el string fijo y ubica el botón por `data-testid`, pero no verifica que el texto visible del botón sea "Cerrar" ni la relación real `aria-labelledby → id` del título (`REQ-01`, `AC-01`). **Remediación:** agregar `expect(screen.getByTestId('alert-modal-close')).toHaveTextContent('Cerrar')` y, con `useId()`, verificar que el `id` del `h2` coincide con `aria-labelledby`.

## Veredicto Consolidado

- **Estado final:** `APPROVE`
- **Acciones requeridas antes de QA:** Ninguna. Cero `blocker` y cero `major` en ambos ejes; los nits son mejoras no bloqueantes (usar `useId()` para el ID del título, diferenciar nombre accesible del botón X, alinear tipografía del `h2`, reforzar aserciones de tests y dejar constancia del fix de línea base en `scripts/__tests__/factory-orca.test.mjs`).
