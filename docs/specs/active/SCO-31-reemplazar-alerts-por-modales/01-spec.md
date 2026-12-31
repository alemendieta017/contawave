---
spec_id: SCO-31
stage: spec
schema_version: 1
status: ready
author_agent: planner
updated_at: '2026-12-31T23:20:21Z'
ambiguity_score: 0
---

# Especificación: Reemplazar alerts nativos por modales consistentes

## Problema y Objetivo

La aplicación frontend aún utiliza `alert()` nativo del navegador al fallar el guardado de la matriz presupuestaria (`/budgets/matrix`). Esto rompe la consistencia visual con el sistema de diseño, bloquea el hilo de UI sin accesibilidad ni estilos de marca y mezcla patrones de feedback.

El objetivo es eliminar todos los usos de `alert()`/`window.alert` en código productivo del frontend, reemplazándolos por un componente modal reutilizable bajo `components/ui/` que siga el Manual de Marca y los patrones de modales existentes (`role="dialog"`, `aria-modal="true"`, cierre por Escape/backdrop, touch targets ≥ 44px).

## Requisitos Funcionales

- **REQ-01:** Crear un componente reutilizable `AlertModal` en `frontend/src/components/ui/` que reciba `isOpen`, `title`, `message` y `onClose`, y renderice un modal accesible (desktop centrado / mobile bottom sheet) con botón de cierre "Entendido" o "Cerrar".
- **REQ-02:** Reemplazar el `alert(...)` de `handleSave` en `frontend/src/app/budgets/matrix/page.tsx` por la apertura de `AlertModal` mostrando el título "Error al guardar cambios" y el mensaje obtenido vía `getErrorMessage(err, 'Intente nuevamente')`.
- **REQ-03:** Al cerrar el modal de error, la página vuelve a su estado normal: los cambios pendientes (`pendingUpdates`/`dirtyCells`) se conservan para permitir reintentar el guardado y no se muestra el mensaje de éxito.
- **REQ-04:** Actualizar la prueba de `BudgetMatrixPageCoverage` para verificar el modal (aparición, texto del error y cierre) y agregar prueba unitaria del componente `AlertModal`.

## Invariantes de Dominio y Contables

- **INV-01:** Cero usos de `alert(` / `window.alert` en código productivo de `frontend/src/` (tests y mocks permitidos).
- **INV-02:** El cambio es exclusivamente de presentación/feedback: no altera contratos de API, persistencia de presupuestos, cálculos ni snapshots contables. Un guardado fallido nunca debe reportarse como exitoso ni descartar ediciones pendientes.
- **INV-03:** El modal cumple accesibilidad: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, cierre con Escape y click en backdrop, foco visible y botones con altura mínima `min-h-11` (≥ 44px).

## Criterios de Aceptación

- **AC-01 (cubre REQ-01, INV-03):** Dado `AlertModal` con `isOpen=true`, cuando se renderiza, entonces existe un elemento con `role="dialog"` y `aria-modal="true"` con el título y mensaje, y al pulsar Escape, el botón de cierre o el backdrop se invoca `onClose`.
- **AC-02 (cubre REQ-02, INV-01):** Dado que `api.budgets.updateBudgetMatrix` rechaza con `Fallo red` en `/budgets/matrix`, cuando el usuario pulsa "Guardar Todo", entonces se muestra un modal de diálogo con el texto que contiene "Error al guardar cambios" y "Fallo red", y no se invoca `window.alert`.
- **AC-03 (cubre REQ-03, INV-02):** Dado el modal de error abierto tras un fallo de guardado, cuando se cierra, entonces la matriz sigue marcada como dirty, no se muestra "¡Guardado con éxito!" y un nuevo intento de guardado vuelve a llamar a la API.
- **AC-04 (cubre REQ-04, INV-01):** Dado el código fuente de `frontend/src/` (excluyendo tests), cuando se busca `alert(`, entonces no hay coincidencias; las suites `AlertModal` y `BudgetMatrixPageCoverage` pasan en verde.

## Fuera de Alcance

- Reemplazar `window.confirm`/`confirm` por modales de confirmación (el intake acota explícitamente a `alert()`).
- Reemplazar regiones inline `role="alert"` (errores de formulario ya accesibles).
- Cambios en backend, `shared`, esquemas de base de datos o migraciones.
- Nuevo sistema de toasts o rediseño de pantallas no relacionadas con `alert()`.

## Definition of Done

- [ ] Todos los `REQ-XX`, `INV-XX` y `AC-XX` implementados y verificados.
- [ ] `npm run validate` pasa con 0 errores y 0 warnings.
- [ ] Revisión Dual-Axis (`Standards` + `Spec`) aprobada.
- [ ] QA funcional/visual y tests de regresión en verde.

## Supuestos y Preguntas Bloqueantes

- **Supuestos adoptados:** Solo existe un `alert()` productivo (`frontend/src/app/budgets/matrix/page.tsx:464`), confirmado por búsqueda global; `confirm()` queda fuera de alcance según la redacción del intake; el título del modal será "Error al guardar cambios" y su botón "Cerrar"; el modal se implementa como componente cliente reutilizable en `components/ui/` siguiendo el patrón de `DeleteLoanModal` (sin portal ni librería externa).
- **Preguntas bloqueantes:** Ninguna.
