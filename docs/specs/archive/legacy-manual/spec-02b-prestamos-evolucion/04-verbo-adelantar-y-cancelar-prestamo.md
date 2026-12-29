# Sub-Spec 04: Verbo 2 (`Adelantar / Cancelar`) + Cancelación Total Anticipada

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** Sub-Specs 01, 02 y 03 completadas  
> **¿Requiere migración de BD?:** No _(reutiliza `loan_plan_events` de la Sub-Spec 03)_

---

## 1. Problema de Producto que Resuelve

Hasta la Sub-Spec 03 ya están resueltos el Verbo 1 determinista, la integridad del Verbo 3 y el Rollback LIFO con KPIs coherentes. Sin embargo, todavía falta el **Verbo 2 dedicado (`Adelantar / Cancelar`)** que resuelve 4 dolores críticos de UX y negocio:

1. **Cancelación total anticipada bloqueada:** hoy `LoanPlanForm` exige `>= 1` cuota pendiente con capital `> 0`, por lo que un usuario literalmente **no puede cerrar/precancelar un préstamo antes de tiempo** (y menos aún si todavía tenía `0` cuotas pagadas).
2. **Un débito bancario partido en dos asientos:** cuando el banco cobra comisión de precancelación o intereses corridos al día junto con el adelanto, `UpdateLoanPlanUseCase` solo registra `Pasivo / Banco` y obliga a cargar otro asiento manual para el gasto.
3. **Carga cognitiva invertida:** el usuario tiene en la mano el comprobante que dice _"Adelanté ₲ 4.000.000"_, pero `Editar préstamo` le obliga a restar mentalmente el saldo restante y modificar celdas a mano.
4. **Caso LatAm / Cooperativas ("pagar cuotas de atrás para adelante sin interés"):** descontar capital desde las últimas cuotas eliminándolas limpiamente del Rolling Forecast sin dejar cuotas fantasma ni intereses futuros inventados.

---

## 2. Reglas de Negocio y Motor de Dominio

### 2.1 Contrato de Entrada (`PrepayLoanRequestSchema` en `@sistema-contable/shared`)

```ts
export const LoanPrepaymentModeSchema = z.enum(['PARTIAL', 'FULL']);
export type LoanPrepaymentMode = z.infer<typeof LoanPrepaymentModeSchema>;

export const LoanPrepaymentStrategySchema = z.enum([
  'SHORTEN_TERM', // Descontar desde las últimas cuotas (acortar plazo)
  'LOWER_INSTALLMENT', // Mantener cantidad de cuotas y recalcular borrador
  'MANUAL_LATER', // Aplicar rebaja limpia ahora y abrir Editar préstamo (delta=0)
]);
export type LoanPrepaymentStrategy = z.infer<typeof LoanPrepaymentStrategySchema>;

export const PrepayLoanRequestSchema = z.object({
  mode: LoanPrepaymentModeSchema,
  paymentAccountId: z.string().uuid(),
  paidAt: z.string().regex(ISO_DATE_REGEX),
  principalAmount: z.number().positive('El capital a adelantar debe ser mayor a 0'),
  strategy: LoanPrepaymentStrategySchema.optional(), // Obligatoria si mode === 'PARTIAL'
  extraCharges: z.array(LoanPaymentExtraChargeInputSchema).optional().default([]),
});
```

### 2.2 Modo `FULL` — Cancelación Total Anticipada

- Requiere `loan.status === 'ACTIVE'` y `pendingPrincipal > 0.0001`.
- Valida que `Math.abs(parsed.principalAmount - pendingPrincipal) <= 0.0001` (o exige exactamente `pendingPrincipal` para evitar confusiones con adelantos parciales).
- **Un único asiento contable compuesto (`postMultiEntry`):**
  - `DEBIT` `loan.liabilityAccountId` por `pendingPrincipal * rateToBase`.
  - Por cada `extraCharge`: `DEBIT` `extra.expenseAccountId` por `extra.amount * rateToBase`.
  - `CREDIT` `paymentAccountId` por la suma total desembolsada.
  - Descripción: `[Préstamo] Cancelación total anticipada · ${loan.name}`.
- **Actualización limpia de cuotas (sin perder historial real):**
  - Captura `previousStateSnapshotJson` completo **antes** de mutar.
  - Cuotas `PAID`: intocables.
  - Si alguna cuota estaba `PARTIAL` (`paidPrincipal > 0` y `< principalAmount`): actualiza su `principalAmount = paidPrincipal` (pasando a `PAID` y conservando todas sus `allocations` e historial intacto!).
  - Todas las cuotas sin pagos (`allocations.length === 0`): **eliminadas físicamente** (`em.delete`). _(Funciona perfectamente incluso cuando `paidInstallments === 0`, dejando `0` cuotas pendientes y `0` filas en Rolling Forecast)._
- **Estado del préstamo y evento trazable:**
  - Actualiza `loan.status = 'SETTLED'` y `loan.totalInstallmentsCount = Math.max(1, remainingPaidInstallmentsCount)` (o mantiene el valor nominal si `0` cuotas pagadas, respetando `@Check("total_installments_count" >= 1)`).
  - Guarda `LoanPlanEventEntity`: `eventType = 'EARLY_PAYOFF'`, `adjustmentType = 'CASH_TRANSFER'`, `deltaPrincipal = -pendingPrincipal`, `extraChargesJson`, `counterpartAccountId = paymentAccountId`, `eventDate = paidAt`, `strategy = 'FULL_PAYOFF'`, `previousStateSnapshotJson`.
  - **Rollback LIFO garantizado:** si el usuario se equivocó, desde el detalle hace clic en **Revertir** (Sub-Spec 03) y el préstamo vuelve a `ACTIVE` con todas las cuotas futuras y el saldo bancario restaurados bit-a-bit!

### 2.3 Modo `PARTIAL` — Adelanto Parcial de Capital

- Requiere `loan.status === 'ACTIVE'` y `0 < parsed.principalAmount < pendingPrincipal - 0.0001` (si `>= pendingPrincipal`, rechazar con `BadRequestException` indicando que use modo _Cancelación total_).
- Requiere `strategy` (`'SHORTEN_TERM' | 'LOWER_INSTALLMENT' | 'MANUAL_LATER'`).
- **Asiento compuesto único (`postMultiEntry`):**
  - `DEBIT` `loan.liabilityAccountId` por `parsed.principalAmount * rateToBase`.
  - Por cada `extraCharge`: `DEBIT` `extra.expenseAccountId` por `extra.amount * rateToBase`.
  - `CREDIT` `paymentAccountId` por total desembolsado.
  - Descripción: `[Préstamo] Adelanto de capital · ${loan.name}`.
- **Actualización del plan futuro según `strategy` (garantizando Regla de Oro $\sum \text{pendingPrincipal} = \text{newPendingPrincipal}$ y cero cuotas fantasma de `₲ 1`):**
  1. **`SHORTEN_TERM` (Acortar plazo — descontar desde las últimas cuotas):**
     - Función pura en `backend/src/domain/loans/loan-calculator.ts`: `applyShortenTermPrepayment(...)`.
     - Recorre las cuotas pendientes desde la **última hacia la primera**:
       - Si la cuota no tiene pagos (`paidPrincipal === 0`) y `remainingToAbsorb >= inst.principalAmount - 0.0001`: **la elimina por completo** (capital, intereses y seguros futuros desaparecen del Rolling Forecast).
       - Si la cuota tiene pagos (`PARTIAL`) y `remainingToAbsorb >= inst.pendingPrincipal - 0.0001`: la cierra reduciendo `principalAmount = paidPrincipal` (pasa a `PAID`, historial intacto) — siempre asegurando que al menos 1 cuota siga con capital pendiente `> 0` porque `newPendingPrincipal > 0`!
       - En la cuota frontera donde `0 < remainingToAbsorb < available`: descuenta `remainingToAbsorb` de `principalAmount`. Si tras el descuento quedara un residuo `<= 0.0001`, la elimina (o cierra si es `PARTIAL`) y consolida cualquier redondeo en la cuota inmediatamente anterior.
     - Recalcula `totalInstallmentsCount = Math.max(1, maxRemainingInstallmentNumber)`.
  2. **`LOWER_INSTALLMENT` (Mantener plazo — bajar cuota):**
     - Conserva la misma cantidad de cuotas pendientes (incluyendo cualquier cuota `PARTIAL` con su `id` y `paidPrincipal`).
     - Ejecuta `calculateFrenchAmortizationSchedule` sobre `principal = newPendingPrincipal`, `annualRate = loan.annualRate`, `count = pendingInstallments.length`, `firstDueDate = pendingInstallments[0].dueDate`, `startInstallmentNumber = pendingInstallments[0].installmentNumber`, `decimalPlaces`.
     - Para cada cuota `i`:
       - `principalAmount = paidPrincipal + sched[i].principalAmount`.
       - Actualiza el monto de la primera columna de cargo activa (Interés, `sortOrder` más bajo) a `Math.max(sched[i].interestAmount, paidCharges[firstCol.id] || 0)` y preserva las demás columnas activas (`Math.max(existing, paid)`).
  3. **`MANUAL_LATER` (Registrar pago hoy y copiar cuadro del banco después):**
     - En backend, aplica la misma reducción determinista sin cuotas fantasma que `SHORTEN_TERM` para que la base de datos cumpla la Regla de Oro al instante (sin riesgo de descalce si el usuario cierra el navegador).
     - En frontend, al recibir éxito con `strategy === 'MANUAL_LATER'`, navega automáticamente a `/loans/${loan.id}/edit?fromPrepay=1`, donde el delta de capital ya es `0` y el usuario puede transcribir el PDF exacto del banco sin volver a emitir ningún movimiento bancario.
- **Evento trazable:** guarda `LoanPlanEventEntity` con `eventType = 'PREPAYMENT'`, `adjustmentType = 'CASH_TRANSFER'`, `deltaPrincipal = -parsed.principalAmount`, `extraChargesJson`, `counterpartAccountId = paymentAccountId`, `eventDate = paidAt`, `strategy`, `previousStateSnapshotJson`.

---

## 3. Cambios Detallados por Capa

### 3.1 `@sistema-contable/shared` (`shared/src/index.ts`)

- Exportar `LoanPrepaymentModeSchema`, `LoanPrepaymentStrategySchema`, `PrepayLoanRequestSchema` y sus tipos inferidos.
- Compilar con `npm run shared:build`.

### 3.2 Backend

- **`backend/src/domain/loans/loan-calculator.ts`:**
  - Implementar funciones puras 100% testeadas:
    - `applyShortenTermPrepayment(...)`
    - `applyLowerInstallmentPrepayment(...)`
  - Verificar 100% de cobertura de tests unitarios (exigido por `AGENTS.md §5.4` para motores de cálculo financiero).
- **`backend/src/application/loans/prepay-loan.use-case.ts` (nuevo):**
  - Implementa `PrepayLoanUseCase.execute(userId, loanId, dto)` en transacción `SERIALIZABLE`.
  - Valida cuenta líquida (`isCashOrBank && !isControlAccount && status === 'ACTIVE'`) y cuentas de gasto operables para `extraCharges`.
- **`backend/src/infrastructure/controllers/loan.controller.ts` y `loans.module.ts`:**
  - Registrar `PrepayLoanUseCase` en `LoansModule`.
  - Agregar endpoint `POST /api/loans/:id/prepay` con `ParseUUIDPipe` y `ZodValidationPipe(PrepayLoanRequestSchema)`.

### 3.3 Frontend

- **Cliente API (`frontend/src/services/api.ts`):**
  - Agregar `api.loans.prepay(loanId: string, data: PrepayLoanRequest): Promise<LoanDto>`.
- **Nuevo Modal (`frontend/src/components/loans/PrepayLoanModal.tsx`):**
  - Sigue el mismo lenguaje visual limpio de `PayLoanInstallmentModal` y `Manual de Marca`:
    - **Selector de modo (2 tabs/pills):** `Adelanto parcial` | `Cancelación total`.
    - **Cuenta de pago** (`AccountPickerSheet` con `filterMode="CASH_BANK"`, default `loan.defaultPaymentAccountId`) + **Fecha del pago** (`paidAt`, default hoy).
    - **Capital a adelantar** (`tabular-nums`, `font-bold tracking-tight`; en modo `FULL` muestra `loan.pendingPrincipal` bloqueado con badge _"Salda el 100% pendiente"_).
    - **Estrategia para el plan futuro** (visible solo en modo `PARTIAL`, 3 opciones claras con vista previa resumida):
      1. _Acortar plazo_ (descontar desde las últimas cuotas — muestra cuántas cuotas se eliminan).
      2. _Mantener plazo y bajar cuota_ (recalcula borrador de cuotas pendientes).
      3. _Registrar pago ahora y editar cuotas a mano_ (te lleva a _Editar préstamo_ con `delta = 0` para copiar el cuadro del banco).
    - **Cargos puntuales opcionales (`+ Agregar cargo`):** exactamente igual que en `PayLoanInstallmentModal` (ej. _"Comisión precancelación"_, _"Interés al día"_ con `AccountPickerSheet` en modo `EXPENSES` priorizando gastos financieros).
    - **Footer con `Total a debitar`** (`capital + extraCharges`), soporte de teclado (`Esc` y `Ctrl+Enter`), touch targets `>= 44px` (`min-h-11`).
    - Acepta prop opcional `initialAmount?: number` para pre-llenar si el usuario llegó desde el aviso de exceso de capital en `PayLoanInstallmentModal`.
- **Integración en pantallas existentes:**
  - **`frontend/src/app/loans/[id]/page.tsx`:**
    - Cambiar el botón del header _"Adelantar capital"_ (que antes era un `<Link href="/loans/${loan.id}/edit?intent=prepay">`) por un botón **"Adelantar / Cancelar"** que abre `PrepayLoanModal`.
    - Si `PayLoanInstallmentModal` dispara el CTA _"Ir a Adelantar / Cancelar"_ con un monto excedente, cierra `PayLoanInstallmentModal` y abre directamente `PrepayLoanModal` pre-llenado con ese excedente (`initialAmount`).
  - **`frontend/src/components/loans/LoanPlanForm.tsx` y `frontend/src/app/loans/[id]/edit/page.tsx`:**
    - Soportar `?fromPrepay=1` mostrando un banner informativo limpio: _"Tu adelanto ya quedó registrado en tu Balance. Modificá las cuotas según el nuevo cuadro de tu banco y guardá (sin volver a debitar tu cuenta bancaria)."_
- **Sincronización de Documentación:**
  - Actualizar [`docs/specs/spec-02-prestamos.md`](../spec-02-prestamos.md) para reflejar la arquitectura consolidada de los 3 Verbos, la tabla `loan_plan_events`, el Rollback LIFO y el nuevo endpoint `POST /api/loans/:id/prepay` + `DELETE /api/loans/events/:id`.

---

## 4. Tests Requeridos

1. **Dominio (`loans.spec.ts` — 100% cobertura en `loan-calculator.ts`):**
   - `applyShortenTermPrepayment`: adelanto exacto que elimina 4 cuotas finales (cero cuotas de `₲ 1`); adelanto con residuo que acorta y ajusta cuota frontera; adelanto cuando hay cuota `PARTIAL` sin bajar de `paidPrincipal`; precisión multi-decimal (`USD`, 2 decimales).
   - `applyLowerInstallmentPrepayment`: conserva cantidad de cuotas, suma exacta de capital igual a `newPendingPrincipal`, respeta `paidPrincipal` y `paidCharges` en cuotas `PARTIAL`.
2. **Caso de uso `PrepayLoanUseCase` (`loans.spec.ts`):**
   - `PARTIAL` + `SHORTEN_TERM` + `extraCharges`: emite 1 asiento compuesto balanceado (`Dr Pasivo` + `Dr Gasto` / `Cr Banco`), elimina cuotas absorbidas, guarda `LoanPlanEventEntity` (`PREPAYMENT`) con snapshot y mantiene `ACTIVE`.
   - `PARTIAL` + `LOWER_INSTALLMENT`: recalcula capital e interés de cuotas pendientes manteniendo el conteo.
   - `PARTIAL` + `MANUAL_LATER`: mantiene la Regla de Oro intacta en BD al guardar.
   - `FULL` (Cancelación total) con `0` cuotas pagadas y con cuotas `PAID` + `PARTIAL`: cierra cuota `PARTIAL` en `paidPrincipal` sin borrar allocations, borra cuotas sin pagos, marca `SETTLED`, emite 1 asiento compuesto con cargos de cierre y guarda `EARLY_PAYOFF` reversible.
   - **Round-trip Rollback LIFO:** ejecutar `PrepayLoanUseCase` (`FULL` o `PARTIAL`) → ejecutar `RollbackLoanEventUseCase` → verificar que el préstamo vuelve a `ACTIVE` con las mismas cuotas y saldos exactos.
   - Rechazos: monto `>= pendingPrincipal` en `PARTIAL`, monto distinto a `pendingPrincipal` en `FULL`, préstamo ya `SETTLED`, cuenta inactiva o no líquida.
3. **Frontend (`LoansUI.test.tsx`):**
   - `LoanDetailPage`: clic en **"Adelantar / Cancelar"** abre `PrepayLoanModal`.
   - `PrepayLoanModal`: flujo `PARTIAL` con `SHORTEN_TERM` + cargo puntual llama a `api.loans.prepay`; flujo `FULL` pre-rellena 100% pendiente y envía `mode: 'FULL'`; flujo `MANUAL_LATER` redirige a `/loans/[id]/edit?fromPrepay=1`.
   - Flujo desde `PayLoanInstallmentModal` excediendo capital → clic en CTA abre `PrepayLoanModal` con monto pre-cargado.

---

## 5. Criterios de Aceptación (Definition of Done)

- [ ] Un usuario puede hacer una **cancelación total anticipada** en 1 paso (incluso con `0` cuotas pagadas o una cuota `PARTIAL`) dejando el préstamo `SETTLED` y limpiando el Rolling Forecast.
- [ ] Un adelanto parcial con comisión/interés al día genera **1 solo asiento contable compuesto** fiel al comprobante bancario, nunca crea cuotas de `₲ 1`, actualiza KPIs al instante y puede revertirse en 1 clic por Rollback LIFO.
- [ ] Cobertura del 100% en `backend/src/domain/loans/loan-calculator.ts`.
- [ ] [`docs/specs/spec-02-prestamos.md`](../spec-02-prestamos.md) actualizado y coherente.
- [ ] `npm run shared:build && npm run validate && npm run format:check` pasan con 0 errores y 0 warnings.
- [ ] Marcar Sub-Spec 04 como `[x] Completado` en [`00-spec-padre.md`](./00-spec-padre.md).
