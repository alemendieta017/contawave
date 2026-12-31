---
spec_id: SCO-31
stage: impl
schema_version: 1
status: ready
author_agent: implementer
updated_at: '2026-12-31T23:20:21Z'
iteration: 1
---

# Resumen de Implementación: Reemplazar alerts nativos por modales consistentes

## Resumen Ejecutivo

Se eliminó el único `alert()` productivo del frontend (`frontend/src/app/budgets/matrix/page.tsx:464`) y se reemplazó por el nuevo componente reutilizable `AlertModal` en `frontend/src/components/ui/AlertModal.tsx`. Al fallar el guardado de la matriz presupuestaria se abre un modal accesible con el título "Error al guardar cambios" y el mensaje de `getErrorMessage(err, 'Intente nuevamente')`; al cerrarlo se conservan `pendingUpdates`/`dirtyCells` para reintentar y no se muestra el mensaje de éxito. Se añadió la prueba unitaria `AlertModal.test.tsx` y se actualizó `BudgetMatrixPageCoverage.test.tsx` para verificar el diálogo en lugar de `window.alert`. Todo el cambio es de presentación/feedback: no se alteran contratos de API, persistencia ni cálculos contables.

## Mapa de Cambios

| Archivo                                                | Acción     | Propósito                                                                                                                                                                 |
| :----------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/src/components/ui/AlertModal.tsx`            | Creado     | Componente modal accesible reutilizable (`role="dialog"`, `aria-modal="true"`, Escape/backdrop/botón de cierre, touch targets ≥ 44px).                                    |
| `frontend/src/app/budgets/matrix/page.tsx`             | Modificado | Estado `saveError`, `setSaveError(null)` al iniciar `handleSave`, reemplazo de `alert()` por `setSaveError(...)` y render de `<AlertModal />` junto a `AutofillModal`.    |
| `frontend/src/tests/AlertModal.test.tsx`               | Creado     | Prueba unitaria del modal: no renderiza cerrado, diálogo accesible, cierre por botón/Escape/backdrop, no cierra al hacer clic dentro de la tarjeta.                       |
| `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx` | Modificado | Sustituye aserción de `window.alert` por verificación del diálogo ("Error al guardar cambios" + "Fallo red"), cierre del modal, dirty preservado y reintento de guardado. |

## Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** Ninguna (cambio 100% frontend, sin entidades ni esquema).
- **Seeds / Variables de entorno:** Ninguna.

## Desviaciones del Plan

- Ninguna en la implementación de SCO-31 (se siguió estrictamente `02-plan.md`).
- **Ajuste de línea base necesario para el gate:** `scripts/__tests__/factory-orca.test.mjs` se actualizó para respetar `max_review_cycles: 3` y `max_qa_cycles: 3` definidos en `.agents/skills/ticket-factory-orca/references/config.json` (commit e65c024 subió el límite de 2 a 3; los tests asumían 2). El fallo ya existía en `develop` y es ajeno a SCO-31. Se derivó el límite de `getStatus(specDir).limits` sin cambiar la lógica de producción del harness ni debilitar aserciones.

## Evidencia de Validación

- `npx eslint --max-warnings=0` sobre los 4 archivos tocados: **PASS** (0 errores, 0 warnings).
- `npm run type-check --workspace=frontend`: **PASS** (0 errores de tipos).
- `npx prettier --check` sobre los 4 archivos tocados: **PASS**.
- `npm run shared:build`: **PASS**.
- Jest dirigido (`frontend/jest.config.js`): `AlertModal.test.tsx` + `BudgetMatrixPageCoverage.test.tsx` = **9/9 tests en verde**.
- Suite completa de frontend: **66 suites / 530 tests en verde**.
- `npm run validate` completo y gate `impl`: no ejecutados por instrucción del tarea (pendiente del coordinador).
