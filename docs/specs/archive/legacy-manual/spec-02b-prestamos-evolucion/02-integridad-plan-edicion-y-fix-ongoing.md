# Sub-Spec 02: Integridad del Plan de Cuotas en Creación y Verbo 3 (`Editar préstamo`)

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** Sub-Spec 01 completada  
> **¿Requiere migración de BD?:** No

---

## 1. Problema de Producto que Resuelve

Al crear o editar un plan de cuotas en ContaWave existen hoy 4 grietas de consistencia:

1. **Bug `ONGOING` (`#13 → #1`) al recalcular:** en un préstamo "Ya lo venía pagando" cargado desde la cuota `#13`, si todavía no hay cuotas pagadas dentro de ContaWave (`paidRows.length === 0`) y el usuario presiona **Recalcular tabla** en _Editar préstamo_, la tabla se renumera desde `#1` en vez de `#13` (y si `#13` era `PARTIAL`, genera `#13, #2, #3...`).
2. **Saltos en la numeración al quitar filas:** en _Editar préstamo_ (y _Nuevo préstamo_), al eliminar una fila intermedia (ej. `#15` de `#13..#18`), queda un salto `#14 → #16` y `totalInstallmentsCount` se descalza del número más alto de cuota.
3. **Fechas hacia atrás que invierten el orden FIFO:** hoy se puede editar una cuota `#3` con fecha anterior a `#2`, o `#2` con fecha anterior a `#1` (pagada), rompiendo la cronología del préstamo y del orden de cobro.
4. **Eliminación de filas antes de cuotas bloqueadas:** no había validación backend explícita que impidiera enviar cuotas pendientes con `installmentNumber <= maxPaidInstallmentNumber` ni garantizar numeración estrictamente contigua.

---

## 2. Reglas de Negocio e Invariantes

1. **Orden primario FIFO por número de cuota (`@sistema-contable/shared`):**
   - En `getNextPayableLoanInstallment`, ordenar por `a.installmentNumber - b.installmentNumber || String(a.dueDate).localeCompare(String(b.dueDate))`.
2. **Numeración estrictamente contigua sin huecos:**
   - **En `CreateLoanUseCase`:** las cuotas ordenadas por `installmentNumber` deben ser estrictamente consecutivas (`min, min+1, ..., min+N-1`), donde `startInstallmentNumber = min` y `totalInstallmentsCount = Math.max(parsed.totalInstallmentsCount ?? max, max)`.
   - **En `UpdateLoanPlanUseCase`:**
     - Calcular `maxPaidNumber = paidInstallments.length > 0 ? Math.max(...paidInstallments.map(p => p.installmentNumber)) : 0`.
     - Calcular `expectedFirstPendingNumber = paidInstallments.length > 0 ? maxPaidNumber + 1 : loan.startInstallmentNumber`.
     - Si existen cuotas pendientes heredadas en BD con `installmentNumber < maxPaidNumber` (caso legacy previo a Sub-Spec 01), rechazar con `BadRequestException` guiando al usuario a regularizar las cuotas vencidas anteriores antes de reestructurar.
     - Cuando `parsed.installments.length > 0`, las cuotas entrantes ordenadas por `installmentNumber` deben cumplir:
       - Ninguna cuota puede tener `installmentNumber <= maxPaidNumber`.
       - La secuencia debe ser estrictamente contigua empezando en `expectedFirstPendingNumber` (`expected, expected + 1, expected + 2, ...`).
3. **Fechas de vencimiento no decrecientes (`dueDate`):**
   - **En `CreateLoanUseCase`:** para todo `i > 0` (en cuotas ordenadas por `installmentNumber`), exigir `rows[i].dueDate >= rows[i-1].dueDate` (permite mismo día, rechaza fechas anteriores).
   - **En `UpdateLoanPlanUseCase`:**
     - Exigir `incoming[i].dueDate >= incoming[i-1].dueDate`.
     - Si `paidInstallments.length > 0` y `incoming.length > 0`, exigir que `incoming[0].dueDate >= maxPaidDueDate` (donde `maxPaidDueDate` es la fecha de la cuota pagada con mayor `installmentNumber`).
4. **Cálculo consistente de `totalInstallmentsCount` y orden de persistencia:**
   - En `UpdateLoanPlanUseCase`, ejecutar `em.delete(LoanInstallmentEntity, idsToDelete)` **antes** de `em.save(LoanInstallmentEntity, toSaveInstallments)`.
   - Calcular `maxInstNum = Math.max(...paidInstallments.map(p => p.installmentNumber), ...parsed.installments.map(p => p.installmentNumber), 1)`.
   - Fijar `nextTotalInstallmentsCount = Math.max(maxInstNum, loan.startInstallmentNumber - 1 + paidInstallments.length + parsed.installments.length, 1)`.

---

## 3. Cambios Detallados por Capa

### 3.1 `@sistema-contable/shared` (`shared/src/index.ts`)

- Actualizar `getNextPayableLoanInstallment` para priorizar `installmentNumber ASC`, con `dueDate ASC` como desempate.
- Agregar helper puro compartido `validateLoanScheduleOrder(params)` (opcionalmente reutilizado por `CreateLoanUseCase`, `UpdateLoanPlanUseCase` y `LoanPlanForm`) que valide:
  - Contigüidad de `installmentNumber` a partir de `expectedStartNumber`.
  - No decrecimiento de `dueDate` respecto de `minAllowedDueDate` y entre cuotas consecutivas.
  - Devuelve `null` si es válido o el mensaje de error en español claro para mostrar al usuario.
- Compilar con `npm run shared:build`.

### 3.2 Backend

- **`backend/src/application/loans/create-loan.use-case.ts`:**
  - Validar contigüidad de `installmentNumber` y fechas `dueDate` no decrecientes en `sortedRows` antes de crear entidades (lanzando `BadRequestException` descriptiva).
- **`backend/src/application/loans/update-loan-plan.use-case.ts`:**
  - Verificar ausencia de huecos legacy previos a `maxPaidNumber`.
  - Validar contigüidad estricta de `parsed.installments` desde `expectedFirstPendingNumber` y fechas no decrecientes (incluyendo `>= lastPaid.dueDate`).
  - Mover `em.delete(LoanInstallmentEntity, idsToDelete)` antes de `em.save(LoanInstallmentEntity, toSaveInstallments)`.
  - Actualizar cálculo de `nextTotalInstallmentsCount` con `maxInstNum`.

### 3.3 Frontend (`frontend/src/components/loans/LoanPlanForm.tsx`)

1. **Fix `ONGOING` + Recalcular (`handleApplyCalculator`):**
   - Reemplazar:
     ```ts
     const nextStartNum = (paidRows[paidRows.length - 1]?.installmentNumber || 0) + 1;
     ```
     por:
     ```ts
     const nextStartNum =
       paidRows.length > 0
         ? Math.max(...paidRows.map((r) => r.installmentNumber)) + 1
         : (initialLoan?.startInstallmentNumber ?? 1);
     ```
   - Asegurar que `calcSnapshot.startNum` en `buildInitialEditData` use también `pendingRows[0]?.installmentNumber ?? (paidRows.length > 0 ? maxPaid + 1 : loan.startInstallmentNumber)`.
   - Si en modo edición existiera un hueco legacy (`rows.some(r => !r.isPaid && r.installmentNumber < maxPaidNumber)`), mostrar un aviso claro impidiendo que la calculadora desordene las fechas.
2. **Fix quitar fila (`handleRemoveRow`) y renumeración automática contigua:**
   - Calcular `maxLockedNumber`: el mayor `installmentNumber` entre filas con `isPaid || hasAllocations` (o `0` si ninguna).
   - Solo habilitar el botón `X` (`canRemove`) cuando `!row.isPaid && !row.hasAllocations && row.installmentNumber > maxLockedNumber && pendingRowsCount > 1`.
   - Al quitar una fila (tanto en modo `create` como `edit`), **renumerar automáticamente** todas las filas con `installmentNumber > maxLockedNumber` de forma estrictamente contigua desde:
     - `maxLockedNumber > 0 ? maxLockedNumber + 1 : (isEdit ? (initialLoan?.startInstallmentNumber ?? 1) : (prev[0]?.installmentNumber ?? 1))`.
   - Mantener intactos `id`, `clientRowKey`, `dueDate`, `principalAmount` y `charges` de las filas sobrevivientes.
3. **Validación previa al submit (`handleSubmit`):**
   - Ejecutar `validateLoanScheduleOrder(...)` antes de llamar a `api.loans.create` o `api.loans.updatePlan`, mostrando el error inline claro (ej. _"La cuota #4 no puede vencer antes que la cuota #3"_) sin esperar al round-trip HTTP.

---

## 4. Tests Requeridos

1. **Shared / Backend (`backend/src/application/loans/loans.spec.ts`):**
   - `CreateLoanUseCase`: rechaza numeración con saltos (`#1, #3`) y rechaza fechas decrecientes (`#2` anterior a `#1`).
   - `UpdateLoanPlanUseCase`:
     - Rechaza cuota entrante con `installmentNumber <= maxPaidNumber`.
     - Rechaza saltos en cuotas pendientes (`#2, #4` faltando `#3`).
     - Rechaza `dueDate` de `#3` anterior a `#2`, y `dueDate` de primera pendiente anterior a última `PAID`.
     - Acepta préstamo `ONGOING` (`startInstallmentNumber = 13`, 0 pagadas) editando cuotas `#13..#18` y preserva `totalInstallmentsCount = 18`.
     - Verifica que `em.delete` se invoque antes de `em.save` al eliminar filas.
2. **Frontend (`frontend/src/tests/LoansUI.test.tsx`):**
   - Test de `LoanPlanForm` en modo `edit` para préstamo `ONGOING` (`startInstallmentNumber = 13`, 0 pagadas): presionar **Recalcular tabla** mantiene numeración `#13, #14, ...` (NO vuelve a `#1`).
   - Test de `LoanPlanForm`: al quitar una fila intermedia (`#15` de `#13..#18`), las filas restantes se renumeran automáticamente a `#13, #14, #15, #16, #17` sin saltos.
   - Test de `LoanPlanForm`: al cargar una fecha anterior a la cuota previa, el formulario bloquea el submit y muestra el mensaje de validación claro.

---

## 5. Criterios de Aceptación (Definition of Done)

- [ ] Recalcular un préstamo `ONGOING` sin cuotas pagadas mantiene `startInstallmentNumber` (ej. `#13`).
- [ ] Quitar cualquier cuota pendiente renumera contiguamente sin crear saltos ni desfasar `totalInstallmentsCount`.
- [ ] Tanto backend como frontend impiden guardar fechas hacia atrás o huecos de numeración.
- [ ] `npm run shared:build && npm run validate && npm run format:check` pasan con 0 errores y 0 warnings.
- [ ] Marcar Sub-Spec 02 como `[x] Completado` en [`00-spec-padre.md`](./00-spec-padre.md).
