# Sub-Spec 01: Verbo 1 (`Pagar cuota`) 100% Determinista + Borrado LIFO de Pagos

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** Ninguna (primera sub-spec en ejecutarse)  
> **¿Requiere migración de BD?:** No

---

## 1. Problema de Producto que Resuelve

Hoy el modal **Pagar cuota** y la acción **Eliminar pago** tienen 3 problemas que rompen la armonía determinista entre la contabilidad y el plan futuro:

1. **Huecos al borrar pagos anteriores:** se exige pagar en orden FIFO (`#1 → #2 → #3`), pero se permite eliminar cualquier pago pasado (ej. borrar `#1` dejando `#2` y `#3` pagadas). Esto crea huecos ("queso gruyere") que rompen recálculos posteriores y pueden silenciar fallos en `canRestoreAll`.
2. **Cuotas fantasma de `₲ 1`:** al escribir un capital mayor al previsto en el modal de pago, la UI marca automáticamente _"Dar cuota por saldada"_ (`markInstallmentSettled = true`), drenando las últimas cuotas hasta `minUnit` (`₲ 1` / `$0.01`) mientras deja intactos todos sus intereses y seguros proyectados en el Rolling Forecast.
3. **Diferencias ocultas contra Patrimonio en la última cuota:** cuando `markInstallmentSettled` se usa en la última cuota con capital excedente, manda la diferencia en silencio a `Dr Capital` (Patrimonio) en vez de reflejar un cargo puntual explícito en Gastos.

**Decisión de diseño:** **Verbo 1 (`Pagar cuota`) nunca modifica el plan de cuotas.** Solo paga capital `0 <= allocatedPrincipal <= pendingPrincipal` (total o abono parcial) y cargos del mes 100% flexibles (rubros del plan + cargos puntuales con `+ Agregar cargo`). Todo cambio al plan de pagos ocurre exclusivamente en Verbo 2 (_Adelantar / Cancelar_) o Verbo 3 (_Editar préstamo_).

---

## 2. Reglas de Negocio e Invariantes

### 2.1 Verbo 1 Determinista (`PayLoanInstallmentUseCase`)

- Mantiene **FIFO estricto**: solo se puede pagar la próxima cuota exigible devuelta por `getNextPayableLoanInstallment`.
- **Invariante de capital estricto:** `allocatedPrincipal` debe cumplir `0 <= allocatedPrincipal <= derived.pendingPrincipal` (con tolerancia numérica `0.0001`).
  - Si `allocatedPrincipal > derived.pendingPrincipal + 0.0001`: rechazar con `BadRequestException`:
    > `"El capital pagado no puede superar el capital pendiente de la cuota. Para adelantar capital o cancelar el préstamo antes de tiempo, usá «Adelantar / Cancelar»."`
  - Si `allocatedPrincipal < derived.pendingPrincipal`: se registra como pago parcial normal (`PARTIAL`, o `PENDING` si `allocatedPrincipal === 0` y solo se pagan cargos). **No** se modifica `principalAmount` de esta ni de ninguna otra cuota.
- **Eliminación del flujo `markInstallmentSettled`:**
  - Quitar `markInstallmentSettled` de `PayLoanInstallmentRequestSchema`, `PayLoanInstallmentUseCase` y `PayLoanInstallmentModal`.
  - `principalAdjustmentsJson` en nuevas imputaciones se persiste siempre como `[]` (no se elimina la columna en BD para evitar migraciones innecesarias y conservar compatibilidad con registros históricos).
  - Los asientos emitidos por `PayLoanInstallmentUseCase` ya nunca tocan la cuenta `CAPITAL` (Patrimonio): siempre son estrictamente `Dr Pasivo Préstamo (allocatedPrincipal)` + `Dr Gastos (allocatedCharges + extraCharges)` / `Cr Cuenta líquida (total)`.

### 2.2 Borrado LIFO Estricto (`DeleteLoanPaymentUseCase`)

- **Regla de la pila de platos (LIFO):** solo se puede eliminar el **último pago registrado del préstamo**.
- **Definición determinista del último pago (`getLatestDeletableLoanAllocation` en `@sistema-contable/shared`):**
  1. Filtrar cuotas que tengan al menos una imputación (`allocations.length > 0`).
  2. Elegir la cuota con mayor `installmentNumber` (desempate por `dueDate` DESC) — exactamente el orden inverso al FIFO de cobro.
  3. Dentro de esa cuota, elegir la imputación más reciente ordenando por: `createdAt` DESC → `paidAt` DESC → `id` DESC.
- Si `allocationId !== latestDeletable.id`: rechazar con `BadRequestException`:
  > `"Solo podés eliminar el pago más reciente del préstamo (cuota #X). Eliminá primero los pagos posteriores para mantener el orden del plan."`
- **Compatibilidad con `principalAdjustmentsJson` históricos (sin fallos silenciosos):**
  - Si una imputación heredada anterior a esta spec tiene `principalAdjustmentsJson.length > 0`:
    - Si `!allExist` o `!canRestoreAll`: **NO** omitir en silencio; lanzar `BadRequestException` indicando que las cuotas afectadas fueron modificadas posteriormente y deben conciliarse desde _Editar préstamo_.
    - Si `allExist && canRestoreAll`: restaurar exactamente como antes.

---

## 3. Cambios Detallados por Capa

### 3.1 `@sistema-contable/shared` (`shared/src/index.ts`)

1. Quitar `markInstallmentSettled` (y su `superRefine` asociada) de `PayLoanInstallmentRequestSchema`.
2. Agregar helper puro compartido:

   ```ts
   export interface LatestDeletableLoanAllocationRef {
     allocationId: string;
     installmentId: string;
     installmentNumber: number;
     paidAt: string;
     createdAt: string;
   }

   export function getLatestDeletableLoanAllocation<...>(
     installments: readonly T[],
   ): LatestDeletableLoanAllocationRef | null
   ```

3. Compilar con `npm run shared:build`.

### 3.2 Backend

- **`backend/src/application/loans/pay-loan-installment.use-case.ts`:**
  - Eliminar toda la rama `markSettled` / `unabsorbedPrincipalDelta` / absorción hacia atrás con `minUnit` / débito-crédito a `CAPITAL`.
  - Mantener la validación simple: `if (allocatedPrincipal > derived.pendingPrincipal + 0.0001)` → `BadRequestException` guiando a _"Adelantar / Cancelar"_.
  - Emitir `principalAdjustmentsJson: []`.
- **`backend/src/application/loans/delete-loan-payment.use-case.ts`:**
  - Usar `getLatestDeletableLoanAllocation(allInstallments)` antes de borrar para exigir LIFO estricto (`BadRequestException` si no coincide).
  - En el bloque de restauración de `principalAdjustmentsJson` históricos, reemplazar el `if (allExist && canRestoreAll)` silencioso por `throw new BadRequestException(...)` cuando exista `adjustments.length > 0` y no se pueda restaurar íntegro.

### 3.3 Frontend

- **`frontend/src/components/loans/PayLoanInstallmentModal.tsx`:**
  - Eliminar el estado `markInstallmentSettled`, su auto-activación en `onChange` del input de capital y el bloque checkbox _"Dar cuota #X por saldada"_.
  - Cuando `principalAmount > installment.pendingPrincipal + 0.0001`:
    - Mostrar un aviso claro dentro del formulario (usando tokens semánticos `border-border bg-card-tint`, sin brackets arbitrarios):
      - Texto: _"El capital ingresado supera el pendiente de la cuota #X. Para pagar capital adicional sin distorsionar tus cuotas futuras, registrá un adelanto."_
      - Enlace/botón CTA: **`Ir a Adelantar capital`** → navega a `/loans/${loan.id}/edit?intent=prepay` (nota: en la Sub-Spec 04 se conectará con el modal `PrepayLoanModal` directamente).
    - Deshabilitar el botón `Confirmar pago` mientras `principalAmount > installment.pendingPrincipal + 0.0001`.
  - Si `principalAmount < installment.pendingPrincipal` (y `> 0`), mostrar una nota informativa discreta: _"Se registrará como abono parcial. Si tu banco cambió el capital de esta cuota, actualizalo en Editar préstamo."_
- **`frontend/src/app/loans/[id]/page.tsx`:**
  - Calcular `latestDeletableAllocation = getLatestDeletableLoanAllocation(loan.installments)`.
  - En cada fila de cuota con `hasAllocations`:
    - Si `latestDeletableAllocation?.installmentId === inst.id`: mostrar el botón activo **"Eliminar pago"** (abre `DeleteLoanPaymentModal`).
    - Si tiene pagos pero **no** es la cuota más reciente: mostrar un indicador/botón deshabilitado discreto (o texto con `title`) indicando _"Eliminá primero el pago de la cuota #X"_.
- **`frontend/src/components/loans/DeleteLoanPaymentModal.tsx`:**
  - Eliminar los radio buttons que permitían elegir un pago parcial anterior fuera de orden.
  - Seleccionar automáticamente el último pago LIFO de esa cuota (usando `createdAt` DESC / último de la lista).
  - Si `allocations.length > 1`, mostrar una nota clara: _"Esta cuota tiene N pagos registrados. Se eliminará el más reciente; luego podrás eliminar los anteriores en orden inverso."_

---

## 4. Tests Requeridos

1. **Backend (`backend/src/application/loans/loans.spec.ts`):**
   - Actualizar el test existente que verificaba `markInstallmentSettled` (antes líneas ~798-843): ahora verificar que **pagar `allocatedPrincipal > pendingPrincipal` siempre lanza `BadRequestException`** guiando a adelanto, y que pagar `< pendingPrincipal` deja la cuota en `PARTIAL` sin mutar `principalAmount` de ninguna cuota.
   - Agregar test en `DeleteLoanPaymentUseCase`:
     - Rechaza borrar pago de `#1` cuando `#2` ya tiene pago registrado (LIFO entre cuotas).
     - Rechaza borrar pago parcial antiguo `alloc-1` de `#2` cuando `alloc-2` más reciente existe en `#2` (LIFO intra-cuota).
     - Permite borrar el último pago (`alloc-2`, luego `alloc-1`, luego `#1`) limpiamente.
     - Rechaza con `BadRequestException` si una imputación histórica con `principalAdjustmentsJson` no puede restaurar todas sus cuotas (`!allExist || !canRestoreAll`).
2. **Frontend (`frontend/src/tests/LoansUI.test.tsx`):**
   - Preservar intactos los cambios locales existentes del usuario en `DeleteLoanModal` tests.
   - Actualizar el test de `PayLoanInstallmentModal`: verificar que **no existe** el checkbox _"Dar cuota por saldada"_, que al superar `pendingPrincipal` se deshabilita `Confirmar pago` y aparece el CTA hacia adelanto, y que al pagar menos de `pendingPrincipal` + `extraCharges` se envía sin `markInstallmentSettled`.
   - Agregar test en `LoanDetailPage` y `DeleteLoanPaymentModal`: cuando `#1` y `#2` tienen pagos, solo `#2` tiene el botón habilitado _"Eliminar pago"_, y `DeleteLoanPaymentModal` con 2 pagos parciales elimina automáticamente el más reciente sin radio buttons para pagos viejos.

---

## 5. Criterios de Aceptación (Definition of Done)

- [ ] Ninguna acción desde `Pagar cuota` puede mutar `loan_installments.principal_amount` ni crear cuotas de `₲ 1`.
- [ ] Ningún pago de cuota emite líneas contra `CAPITAL` (Patrimonio).
- [ ] Es imposible crear huecos de cuotas pagadas mediante borrado de pagos (validado tanto en backend como en UI).
- [ ] `npm run shared:build && npm run validate && npm run format:check` pasan con 0 errores y 0 warnings.
- [ ] Marcar Sub-Spec 01 como `[x] Completado` en [`00-spec-padre.md`](./00-spec-padre.md).
