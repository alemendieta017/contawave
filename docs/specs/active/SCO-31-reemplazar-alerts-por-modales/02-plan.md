---
spec_id: SCO-31
stage: plan
schema_version: 1
status: ready
author_agent: planner
updated_at: '2026-12-31T23:20:21Z'
requires_ui_qa: true
---

# Plan Técnico: Reemplazar alerts nativos por modales consistentes

## Bounded Contexts y Superficie Impactada

- **Bounded contexts backend:** Ninguno (cambio 100% frontend; sin tocar `backend/` ni `shared/`).
- **Paquete compartido (`shared`):** Ninguno.
- **Frontend (`frontend`):**
  - Nuevo: `frontend/src/components/ui/AlertModal.tsx` (Client Component reutilizable).
  - Editado: `frontend/src/app/budgets/matrix/page.tsx` (reemplazo del `alert()` en `handleSave`, línea ~464).
  - Tests: nuevo `frontend/src/tests/AlertModal.test.tsx`; actualización de `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx`.

## Diseño por Capas

### Shared (`@sistema-contable/shared`)

- Sin cambios. No se requieren contratos ni validaciones nuevas.

### Backend (`domain` → `application` → `infrastructure`)

- Sin cambios.

### Frontend (Next.js + Tailwind + Manual de Marca)

- **`AlertModal` (`'use client'`, `components/ui/AlertModal.tsx`):**
  - Props: `isOpen: boolean`, `title: string`, `message: string`, `onClose: () => void`, `closeLabel?: string` (default `'Cerrar'`).
  - Retorna `null` si `!isOpen`.
  - Estructura consistente con `components/loans/DeleteLoanModal.tsx`: overlay `fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4`; tarjeta `bg-card border border-border rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-md max-h-dvh overflow-y-auto p-5 sm:p-6 space-y-4`.
  - A11y: contenedor overlay con `role="dialog"`, `aria-modal="true"`, `aria-labelledby` apuntando al `h2` del título; `useEffect` con listener `keydown` para Escape solo cuando `isOpen`; cierre por click en backdrop (`e.target === e.currentTarget`); botón de cierre `min-h-11` con `focus-visible:ring-2 focus-visible:ring-ring` y `autoFocus`; icono `AlertCircle` en contenedor `rounded-xl` con tokens semánticos (evitar bracketed values arbitrarios; usar clases estándar como `bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400` ya usadas en `DeleteLoanModal`). `message` con `text-sm text-muted-foreground whitespace-pre-line`.
  - Botón único de acción "Cerrar" (`closeLabel`), `min-h-11`, `rounded-lg`, `bg-primary text-primary-foreground` o estilo neutro consistente; cierra el modal.
- **`/budgets/matrix/page.tsx`:**
  - Agregar estado `saveError: string | null` inicializado en `null`.
  - En `handleSave`: `setSaveError(null)` al iniciar; en `catch`: `setSaveError(getErrorMessage(err, 'Intente nuevamente'))` (eliminar `alert`). No tocar `pendingUpdates` ni `dirtyCells`; no setear `saveSuccessMessage` en el catch.
  - Renderizar `<AlertModal isOpen={saveError !== null} title="Error al guardar cambios" message={saveError ?? ''} onClose={() => setSaveError(null)} />` junto a `AutofillModal` al final del JSX.
- **Estilo y ergonomía:** usar tokens semánticos (`bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`), `rounded-xl`/`rounded-lg`, sin valores arbitrarios nuevos; mobile-first bottom sheet (`items-end` → `sm:items-center`).

## Persistencia, Migraciones y Seeds

- **Cambios de esquema DB:** No.
- **Impacto en seeds:** No.

## Trazabilidad y Plan de Tareas

| Tarea                                                    | Capa / Archivos clave                                                                                      | Cubre (`REQ` / `INV`)          |
| :------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :----------------------------- |
| T1: Crear componente modal reutilizable accesible         | `frontend/src/components/ui/AlertModal.tsx`                                                                | `REQ-01`, `INV-03`             |
| T2: Reemplazar `alert()` de guardado en matriz            | `frontend/src/app/budgets/matrix/page.tsx`                                                                 | `REQ-02`, `REQ-03`, `INV-01`, `INV-02` |
| T3: Test unitario del modal                               | `frontend/src/tests/AlertModal.test.tsx`                                                                   | `REQ-01`, `REQ-04`, `INV-03`   |
| T4: Actualizar test de página para modal de error         | `frontend/src/tests/BudgetMatrixPageCoverage.test.tsx`                                                     | `REQ-02`, `REQ-03`, `REQ-04`, `INV-01`, `INV-02` |

## Estrategia de Pruebas

- **Unitarios / Integración / E2E Backend:** No aplica (sin cambios backend); `npm run validate` debe seguir pasando en todos los workspaces.
- **Unitarios Frontend (Happy DOM):**
  - `AlertModal.test.tsx`: no renderiza con `isOpen=false`; renderiza `role="dialog"` + `aria-modal="true"` + título/mensaje; cierra con botón, Escape y click en backdrop; no cierra con click dentro de la tarjeta.
  - `BudgetMatrixPageCoverage.test.tsx`: reemplazar la aserción `window.alert` por verificación del diálogo con "Error al guardar cambios" y "Fallo red"; verificar cierre del modal; mantener cobertura de save exitoso, dirty state y reintento. Quitar override `window.alert = jest.fn()` si ya no se usa (o mantenerlo para asegurar que no se invoque).
  - Cobertura frontend ≥ 80% S/B/F/L se mantiene al cubrir ramas del nuevo componente.
- **QA Navegador / Playwright E2E:** simular fallo de `PUT /api/budgets/matrix` (intercept) en `/budgets/matrix`, editar una celda, pulsar "Guardar Todo", verificar modal visible, foco, cierre por Escape/backdrop/botón, que no hay diálogo nativo y que los cambios siguen pendientes para reintentar.

## Riesgos y Decisiones de Diseño

- **Reutilización vs modal inline:** se elige componente en `components/ui/` para centralizar accesibilidad y permitir futuros usos sin duplicar markup.
- **Sin portal:** se mantiene el patrón del repo (overlay `fixed` dentro del árbol) para consistencia y simplicidad; el z-index `z-50` evita solapamiento con layout.
- **Regresión de UX:** conservar el texto completo del error (`getErrorMessage`) y el estado dirty evita pérdida de trabajo del usuario y mantiene el flujo de reintento.
- **Alcance de `confirm()`:** explícitamente fuera de alcance; si se requiere luego, debería abordarse en ticket separado con su propio diseño de confirmación.
