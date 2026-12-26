# Sub-Spec 02: Mini-Wizard de Cuotas (2 Pasos), Reclasificación de Saldo Inicial y Pantalla Dedicada de Detalle/Edición de Plan

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** [`01-onboarding-4-datos-vencimientos-y-can-delete.md`](./01-onboarding-4-datos-vencimientos-y-can-delete.md) completada. **No requiere migración de BD.**  
> **Objetivo de entrega:** Reemplazar por completo la carga actual de cuotas previas por una experiencia limpia, determinista y de baja fricción: (1) motor puro de cronogramas (sin interés, francés directo, francés inverso PV desde valor de cuota y bisección por cuota aprox.), (2) desglose por resta en el formulario compartido de alta (`/onboarding` y `Nueva tarjeta`), (3) reclasificación atómica `Cuotas ya existentes` sin duplicar deuda, y (4) pantalla dedicada `/credit-cards/[id]/installments/[planId]` con **Wizard Helper / Calculadora** y tabla editable de cuotas pendientes inspirada en *Préstamos*.

---

## 1. Motor Puro de Cuotas y Contratos en `@sistema-contable/shared`

### 1.1 Función Pura `buildCreditCardInstallmentSchedule` (`shared/src/credit-cards.ts`)

Motor determinista reutilizado tanto en el Mini-Wizard de alta, en *Tab Cuotas*, en *QuickTransactionForm* como en el *Wizard Helper* de la pantalla dedicada del plan:

```typescript
export type CreditCardInstallmentBaseInput = 'PMT' | 'CAPITAL';
export type CreditCardInstallmentExtraKnowledge = 'RATE' | 'CAPITAL' | 'PMT' | 'ONLY_PMT';

export interface BuildCreditCardInstallmentScheduleInput {
  installmentsCount: number; // >= 1, <= 60
  startInstallmentNumber?: number; // default 1
  firstStatementPeriod: string; // YYYY-MM
  defaultClosingDay: number;
  defaultDueDay: number;
  firstCycleDueDateOverride?: string | null; // fecha exacta si difiere del día default
  decimalPlaces: number;
  baseInput: CreditCardInstallmentBaseInput;
  installmentAmount?: number; // valor de cuota mensual (PMT)
  capitalAmount?: number; // capital pendiente o monto contado
  hasInterest: boolean;
  extraKnowledge?: CreditCardInstallmentExtraKnowledge;
  annualRate?: number; // % anual (ej. 24)
}

export interface ComputedCreditCardInstallmentRow {
  installmentNumber: number;
  targetStatementPeriod: string;
  dueDate: string;
  principalAmount: number;
  interestAmount: number;
  totalAmount: number;
}
```

**Fórmulas exactas (100% cobertura unitaria):**

1. **`hasInterest === false` (Sin interés — 0%):**
   - Si `baseInput === 'PMT'`: `capital = round(installmentAmount * n, decimals)`; cada fila recibe `principalAmount = round(installmentAmount, decimals)`, `interestAmount = 0`.
   - Si `baseInput === 'CAPITAL'`: distribuir `capital` en `n` cuotas con residuo de redondeo en la última cuota (`principalAmount`), `interestAmount = 0`.
2. **`hasInterest === true` + `baseInput === 'PMT'`:**
   - **`extraKnowledge === 'RATE'` (Fórmula Francesa Inversa — Valor Presente):**
     $$r = \frac{\text{annualRate}}{100 \times 12}, \qquad \text{Capital} = \text{round}\!\left(\text{PMT} \times \frac{1 - (1 + r)^{-n}}{r}\right)$$
     Luego iterar `i = 0..n-1` generando curva francesa con saldo remanente `rem`: `interest_i = round(rem * r)`, `principal_i = i === n-1 ? rem : clamp(round(PMT - interest_i), 0, rem)`. Garantiza $\sum \text{principal}_i \equiv \text{Capital}$ exacto.
   - **`extraKnowledge === 'CAPITAL'`:** despejar tasa mensual implícita $r \in [0, 0.5]$ por **bisección determinista (40 iteraciones)** tal que $\text{PMT}(C, r, n) \approx \text{installmentAmount}$ (si $\text{PMT} \times n \le C$, $r = 0$). Generar curva francesa garantizando $\sum \text{principal}_i \equiv C$.
   - **`extraKnowledge === 'ONLY_PMT'`:** el usuario solo conoce su cuota mensual. `Capital = round(PMT * n)`, `interestAmount = 0` por fila (el Forecast proyecta exacto `PMT/mes` y el interés real se concilia al cerrar cada extracto).
3. **`hasInterest === true` + `baseInput === 'CAPITAL'`:**
   - **`extraKnowledge === 'RATE'` (Fórmula Francesa Directa):** $r = \text{annualRate}/1200$, $\text{PMT} = C \cdot r / (1 - (1+r)^{-n})$, iteración estándar garantizando $\sum \text{principal}_i \equiv C$.
   - **`extraKnowledge === 'PMT'`:** despejar tasa implícita por bisección desde $(C, \text{PMT}, n)$ y generar curva francesa con $\sum \text{principal}_i \equiv C$.

### 1.2 Contratos Zod y DTOs (`shared/src/credit-cards.ts`)

1. Nuevo schema de fila explícita de cuota:
   ```typescript
   export const CreditCardInstallmentRowInputSchema = z.object({
     installmentNumber: z.number().int().min(1),
     targetStatementPeriod: z.string().regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM'),
     principalAmount: z.number().min(0, 'El capital no puede ser negativo'),
     interestAmount: z.number().min(0, 'El interés no puede ser negativo').default(0),
   });
   export type CreditCardInstallmentRowInput = z.infer<typeof CreditCardInstallmentRowInputSchema>;
   ```
2. En **`PreexistingInstallmentInputSchema`**:
   - Permitir `installmentsCount: z.number().int().min(1)` (cuando se crea un plan preexistente al que solo le resta **1 cuota**!).
   - Agregar `installments?: CreditCardInstallmentRowInput[]` (opcional; si viene informado, el backend usa esos `principalAmount`/`interestAmount`/`targetStatementPeriod` exactos fila por fila en lugar de montos planos, y deriva `totalCapital = sum(principalAmount)`).
   - Mantener los campos anteriores (`principalPerInstallment`, `interestPerInstallment`) como opcionales cuando `installments` está presente, para retrocompatibilidad con tests existentes de Spec 03.
3. En **`CreateCreditCardInstallmentPlanRequestSchema`**:
   - Permitir `installmentsCount >= 1` cuando `isPreexisting === true` (mantener `>= 2` para compras nuevas `isPreexisting === false`).
   - Agregar `installments?: CreditCardInstallmentRowInput[]` (opcional; si viene, respeta el cronograma editado por el usuario verificando `sum(principalAmount) === totalCapital` con tolerancia `CREDIT_CARD_BALANCE_TOLERANCE`).
   - Agregar `reclassifyFromOpeningBalance?: boolean` (opcional, default `false`; usado por **`Cuotas ya existentes`** en Tab `Cuotas` para reclasificar desde el saldo inicial sin duplicar deuda).
4. Nuevo **`UpdateCreditCardInstallmentPlanRequestSchema`** (para `PATCH /api/credit-cards/:id/installment-plans/:planId`):
   ```typescript
   export const UpdateCreditCardInstallmentPlanRequestSchema = z.object({
     description: z.string().trim().min(1, 'La descripción es obligatoria').max(200).optional(),
     interestExpenseAccountId: z.string().uuid('Categoría de interés inválida').nullable().optional(),
     pendingInstallments: z
       .array(CreditCardInstallmentRowInputSchema)
       .min(1, 'El plan activo debe conservar al menos una cuota pendiente'),
   });
   ```
5. En **`CreditCardInstallmentDto`**:
   - Agregar `isLocked: boolean;` (calculado en `credit-card-mapper.ts`: `true` si `inst.status !== 'SCHEDULED'`, o `Boolean(inst.interestTransactionId)`, o el extracto `inst.targetStatementPeriod` ya tiene `closedAt !== null`).

---

## 2. Cambios en Backend (`credit-cards` + `onboarding`)

### 2.1 Desglose por Resta (Carve-out) en `CreateCreditCardUseCase`

Cuando se crea una tarjeta con `preexistingInstallments.length > 0` y `nextClosingDate`/`nextDueDate` (nuevo flujo de 4 datos donde `openingBalance` representa **`Deuda total hoy`**):

1. Calcular `plansCapitalSum = sum(planTotalCapital de cada preexistingInstallment)`.
2. **Validación estricta:** si `plansCapitalSum > totalDebtToday + CREDIT_CARD_BALANCE_TOLERANCE`, lanzar `DomainValidationException('El capital de las cuotas supera tu deuda total hoy.')`.
3. Calcular `openingStatementBalance = roundCreditCardMoney(totalDebtToday - plansCapitalSum, decimals)`.
4. **Asientos balanceados:**
   - Si `openingStatementBalance > 0`: crear `openingTransaction` por `openingStatementBalance` (en `accountingDate: openingDate`, con `cycleOverride` si corresponde al extracto cerrado anterior) y persistir el statement inicial con `lastClosedTotal = openingStatementBalance`.
   - Si `openingStatementBalance === 0`: **NO** crear `openingTransaction` ni un extracto cerrado vacío en `$0`; abrir directamente en `schedule.openCyclePeriod` (persistiendo fechas exactas `openCycleClosingDate`/`openCycleDueDate` con `closedAt: null`).
   - Por cada plan en `preexistingInstallments`: crear su `purchaseTransaction` por `planTotalCapital` (contra `CAPITAL`), y guardar sus filas exactas en `credit_card_installments` (usando `item.installments[]` si viene informado, o generando desde `schedule.openCyclePeriod`).
   - **Verificación:** `sum(Pasivo Tarjeta en Ledger) === totalDebtToday` al centavo/guaraní.
5. **Compatibilidad con tests legacy de Spec 03:** cuando la llamada NO envía `nextClosingDate`/`nextDueDate` (llamada legacy con `defaultClosingDay`/`defaultDueDay` y sin `installments[]`), preservar el comportamiento legacy de `CreateCreditCardUseCase` (o añadir flag explícito `openingBalanceIncludesInstallments?: boolean`, que es `true` por defecto cuando vienen `nextClosingDate`/`nextDueDate` y `false` en llamadas legacy sin esas fechas) para no romper tests existentes de Spec 03.

### 2.2 Reclasificación Atómica en `CreateInstallmentPlanUseCase` (`Cuotas ya existentes`)

Cuando `parsed.isPreexisting === true && parsed.reclassifyFromOpeningBalance === true` dentro de la transacción `SERIALIZABLE`:

1. Verificar que `card.openingTransactionId` exista y cargar su transacción; calcular `openingBalanceRemaining` (en moneda nativa de la tarjeta).
2. **Validación estricta:** si `totalCapital > openingBalanceRemaining + CREDIT_CARD_BALANCE_TOLERANCE`, lanzar `DomainValidationException('El capital de las cuotas supera el saldo inicial disponible para detallar.')`.
3. Calcular `newOpeningNative = roundCreditCardMoney(openingBalanceRemaining - totalCapital, decimals)`.
4. Actualizar la transacción de apertura manteniendo integridad total de snapshots:
   - Eliminar el asiento previo `card.openingTransactionId` vía `this.systemAccountService.deleteTransactionWithBalances(userId, card.openingTransactionId)`.
   - Si `newOpeningNative >= CREDIT_CARD_BALANCE_TOLERANCE`:
     - Re-emitir `openingTransaction` con la **misma `accountingDate` original**, misma cuenta contrapartida original (`CAPITAL`) y nuevo monto `newOpeningNative` (`amountBase = round(newOpeningNative * rateToBase, 4)`), actualizar `card.openingTransactionId`, y si tenía un `cycleOverride` previo, re-asociar ese `cycleOverride` al nuevo `transactionId`.
     - Si el statement de apertura existía con `closedAt !== null` (auto-cerrado en onboarding), actualizar su `lastClosedTotal = newOpeningNative` (sin marcar `needsReview = true`!).
   - Si `newOpeningNative < CREDIT_CARD_BALANCE_TOLERANCE`:
     - Setear `card.openingTransactionId = null` (y borrar su `cycleOverride` si existía).
     - Si el statement de apertura existía como statement intacto de onboarding con `0` movimientos restantes, eliminarlo o actualizar `lastClosedTotal = 0`.
5. Crear normalmente el `purchaseTransaction` del plan por `totalCapital`, el registro en `credit_card_installment_plans` y las filas en `credit_card_installments` (respetando `parsed.installments[]` si viene informado).
6. **Resultado contable:** $\Delta \text{Pasivo Tarjeta} \equiv 0$, $\Delta \text{Capital} \equiv 0$, Forecast actualizado inmediatamente.

### 2.3 Nuevo Caso de Uso `UpdateInstallmentPlanUseCase` (`PATCH /api/credit-cards/:id/installment-plans/:planId`)

Crear `backend/src/credit-cards/application/update-installment-plan.use-case.ts` y registrar ruta `@Patch(':id/installment-plans/:planId')` en `CreditCardController` + `CreditCardsModule`:

Ejecuta en transacción **`SERIALIZABLE`**:

1. Cargar tarjeta y plan (validar pertenencia al usuario y `card.status === 'ACTIVE'`, `plan.status === 'ACTIVE'`).
2. Determinar el conjunto de períodos cerrados de la tarjeta (`closedPeriods = new Set(statements.filter(s => s.closedAt !== null).map(s => s.statementPeriod))`).
3. Particionar las cuotas existentes del plan:
   - `lockedInstallments`: `status !== 'SCHEDULED' || interestTransactionId !== null || closedPeriods.has(targetStatementPeriod)`.
   - `editableInstallments`: resto (`status === 'SCHEDULED' && !interestTransactionId && !closedPeriods.has(targetStatementPeriod)`).
4. Si `editableInstallments.length === 0`: lanzar `DomainValidationException('Todas las cuotas de este plan ya fueron facturadas y no pueden modificarse.')`.
5. Calcular `originalPendingPrincipal = round(sum(editableInstallments.principalAmount), decimals)`.
6. Validar `parsed.pendingInstallments`:
   - Al menos 1 cuota.
   - Ningún `targetStatementPeriod` pertenece a `closedPeriods` (lanzar `DomainValidationException('No se pueden asignar cuotas a un extracto ya cerrado.')`).
   - Períodos únicos y en orden cronológico ascendente.
   - **Invariante de Capital Cerrado:**
     `newPendingPrincipal = round(sum(parsed.pendingInstallments.principalAmount), decimals)`.
     Si `Math.abs(newPendingPrincipal - originalPendingPrincipal) >= CREDIT_CARD_BALANCE_TOLERANCE`:
     lanzar `DomainValidationException('La suma de capital de las cuotas pendientes debe coincidir con el capital pendiente del plan.')`.
7. Eliminar únicamente las filas `editableInstallments` en `credit_card_installments` e insertar las nuevas filas `SCHEDULED` con numeración contigua posterior al máximo `installmentNumber` de `lockedInstallments` (o `plan.startInstallmentNumber` si no hay bloqueadas).
8. Actualizar en el plan: `description` (si cambió), `interestExpenseAccountId` (asegurando cuenta por defecto si ahora hay algún `interestAmount > 0`), `installmentsCount = lockedMax + newPending.length` (ajustando `startInstallmentNumber` si corresponde), `withInterest = anyInstallmentHasInterest`.
9. Devolver `buildCreditCardDetail(...)` actualizado.

*(Nota sobre `DeleteInstallmentPlanUseCase`: mantiene su comportamiento limpio actual de Spec 03 — borra físicamente `purchaseTransaction`, intereses asentados y el plan en `SERIALIZABLE` y marca `needsReview = true` si afectó un extracto cerrado).*

---

## 3. Cambios en Frontend (UI/UX SUPERB, DRY y Cero AI Smell)

### 3.1 Componente Compartido `CreditCardInstallmentWizard.tsx` (Mini-Wizard de 2 Pasos)

Ubicación: `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx`.

Reutilizado en **3 contextos**: (a) inline en `CreditCardOnboardingForm` (`/onboarding` y `Nueva tarjeta`), (b) al crear desde Tab `Cuotas` (*Cuotas ya existentes* / *Nueva compra en cuotas*), y (c) su lógica de cálculo como *Wizard Helper* dentro de la pantalla dedicada del plan.

- **Paso 1 — Datos de la compra:**
  1. `¿Qué compraste?` (texto libre, ej. `Heladera`, `Celular`).
  2. Grilla 2 columnas:
     - `¿Cuántas cuotas te faltan?` (o `Cantidad de cuotas` si es compra nueva).
     - Campo numérico adaptable con enlace de 1 clic al lado del label:
       - Default en **Cuotas ya existentes**: **`Valor de cada cuota`** (`Usar monto total ⇄`).
       - Default en **Nueva compra en cuotas**: **`Monto de la compra`** (`Usar valor cuota ⇄`).
  3. Pregunta binaria limpia **`¿Esta compra tiene intereses?`**:
     - **`No, sin interés`** *(cuotas iguales, 0% recargo)*.
     - **`Sí, con interés`** *(cuotificación / sistema francés)*.
  4. **Condicional (solo si elige `Sí, con interés`):**
     - `¿Qué dato adicional ves en tu banco?` con chips claros:
       - Si partió de `Valor de cuota`: **`Tasa anual aprox. (%)`** | **`Capital pendiente`** | **`No lo tengo (solo la cuota)`**.
       - Si partió de `Capital / Monto`: **`Valor de cuota aprox.`** | **`Tasa anual aprox. (%)`**.
     - Muestra un único input numérico acorde al chip seleccionado.
  5. En **Nueva compra en cuotas** (desde Tab `Cuotas`): incluir selector de categoría de gasto (`AccountPickerSheet` filtrado a `EXPENSE` / `ASSET` no líquida) y `Primera cuota en` (para período de gracia 0/30/60d).
  6. Pill resumen en vivo (1 línea): `6 cuotas de ~₲ 350.000 · Capital ₲ 1.960.501 · Interés est. ₲ 139.499`.
  7. Acciones: `Cancelar`, `Agregar directo` *(disponible cuando es sin interés para ahorrar 1 clic)* y CTA primario **`Ver preview de cuotas →`**.

- **Paso 2 — Preview editable de cuotas (inspirado en `LoanPlanForm`):**
  - Tabla limpia (`Cuota` | `Extracto (Vence)` | `Capital` | `Interés est.` *(solo si tiene interés)* | `Total cuota`) con `<MoneyInput />` editable inline por celda, totales al pie (`tabular-nums`) y botón `↺ Recalcular automático` si el usuario editó alguna celda.
  - Acciones: `← Volver a datos` y **`Confirmar cuotas`**.

### 3.2 Integración en `CreditCardOnboardingForm.tsx` (`/onboarding` y `Nueva tarjeta`)

- Solo cuando `Deuda total hoy > 0`: muestra un check discreto `Una parte de esta deuda está en cuotas` *(Opcional)*.
- Al marcarlo:
  - Muestra cada plan agregado como una **tarjeta compacta de 1 línea** (`Nombre`, `N × ~₲ cuota · Capital ₲ X`, acciones `Editar` y `✕`) — nunca apila tablas gigantes dentro del formulario de tarjeta.
  - Botón `+ Agregar compra en cuotas` que abre `CreditCardInstallmentWizard` inline reemplazando temporalmente el cuerpo del modal/card (o en un modal limpio sobre el paso en `/onboarding`) sin perder el estado de los 4 datos.
  - Validación viva clara si `sum(capital) > Deuda total hoy`.
  - Al guardar, envía `preexistingInstallments` con sus `installments[]` exactos tanto desde `NewCreditCardModal` como desde `StepCreditCards` (`/onboarding`).

### 3.3 Refactor de Tab `Cuotas` (`InstallmentPlansTab.tsx`)

- Eliminar `PreexistingInstallmentModal.tsx` (reemplazado por `CreditCardInstallmentWizard`).
- Mantener el header limpio con las 2 acciones claras:
  - **`Cuotas ya existentes`** (si `card.openingBalanceRemaining > 0`, reclasifica implícitamente del saldo inicial sin duplicar deuda; si es `0`, informa limpiamente o permite cargar como deuda adicional con aviso claro).
  - **`+ Nueva compra en cuotas`** (abre el Mini-Wizard en modo nueva compra o navega a `/transactions/new` alineado).
- Empty state simple (1 línea limpia; si hay `openingBalanceRemaining > 0`, menciona el monto disponible con tono natural).
- Cada tarjeta de plan en Tab `Cuotas` es **clickeable completa** y navega a la pantalla dedicada **`/credit-cards/[id]/installments/[planId]`** (con indicador visual `Ver y editar cuotas →`).

### 3.4 Nueva Pantalla Dedicada `/credit-cards/[id]/installments/[planId]` (y alias `/tarjetas/[id]/cuotas/[planId]`)

Inspirada directamente en `frontend/src/components/loans/LoanPlanForm.tsx` y `StatementCloseWorkspace.tsx`:

1. **Header:** breadcrumb `← Volver a [Tarjeta]`, título del plan (editable inline), badges (`En curso` / `Adelantado` / `Anulado`, `Con interés` / `Sin interés`), y acciones: `Adelantar cuotas`, `Devolución`, `Eliminar` (con confirmación), y CTA primario **`Guardar cambios`**.
2. **3 `<KpiCard />`:**
   - `Capital pendiente` (hero o destacado)
   - `Interés estimado restante` (aclaración breve: *se confirma al cierre*)
   - `Próxima cuota` (monto + período y fecha de vencimiento)
3. **Wizard Helper / Calculadora colapsable (solo si el plan está `ACTIVE` y tiene cuotas pendientes):**
   - Panel limpio estilo *"Calculadora de plan de pagos"* de `LoanPlanForm` (colapsado por defecto bajo botón **`Recalcular cuotas pendientes ▾`**):
   - Permite elegir nueva cantidad de cuotas pendientes, alternar `Sin interés` vs `Con interés` (`Tasa anual %` o `Valor de cuota aprox.`) y presionar **`Aplicar a cuotas pendientes`** (conservando fijo el `Capital pendiente` del plan, sin tocar jamás cuotas facturadas 🔒, con botón **`Deshacer`** inmediato si el usuario quiere revertir!).
4. **Tabla editable de cronograma (Desktop tabla / Mobile cards apiladas):**
   - Toolbar con toggle **`Solo pendientes`** / **`Incluir facturadas`** (igual que `LoanPlanForm`) y botón **`+ Agregar cuota`** (para redistribuir en un mes adicional).
   - **Filas facturadas (`isLocked === true`):** visual atenuado, badge `Facturada`, ícono `Lock` 🔒, 100% no editables.
   - **Filas pendientes (`isLocked === false`):**
     - `Extracto` editable (selector de período `YYYY-MM`, bloqueando períodos con extracto cerrado).
     - `Capital` (`<MoneyInput />`) e `Interés est.` (`<MoneyInput />`) editables inline con resaltado suave en celdas modificadas.
     - `Total cuota` calculado en vivo (`font-bold tracking-tight tabular-nums`).
     - Botón `✕` para quitar una cuota pendiente (oculto/deshabilitado si queda solo 1 cuota pendiente).
   - **Barra de cuadre de capital (invariante en vivo):**
     - Si `sum(Capital pendiente editado) !== originalPendingPrincipal`: muestra alerta clara (`Faltan asignar ₲ X` o `Excede el capital en ₲ X`), **deshabilita `Guardar cambios`**, y ofrece botón de 1 clic **`Cuadrar en última cuota`** para igualar al guaraní sin hacer cuentas manuales.
   - **Sticky footer de cambios sin guardar** (cuando `isDirty === true`): `Descartar` + `Guardar cambios` (`Ctrl+Enter`).

### 3.5 Alineación en `QuickTransactionForm.tsx`

- En el bloque de cuotas de tarjeta (`installmentsCount >= 2`):
  - Reemplazar los controles viejos de `PER_INSTALLMENT` vs `TOTAL_INSTALLMENT_AMOUNT` por el mismo lenguaje limpio (`Sin interés` vs `Con interés` por `Valor de cuota aprox.` o `Tasa anual %`), generando las filas con `buildCreditCardInstallmentSchedule` y mostrando un resumen compacto (`N cuotas de ~₲ X`) + link desplegable `Ver cuotas ▾`.
  - Enviar `installments[]` en `CreateCreditCardInstallmentPlanRequest`.

---

## 4. Tests Obligatorios y Definition of Done

1. **Unit tests en `@sistema-contable/shared` (`credit-card-calculator.spec.ts`):**
   - `buildCreditCardInstallmentSchedule`: 100% cobertura en:
     - Sin interés (desde `PMT` y desde `CAPITAL`, redondeo en última cuota).
     - Francés directo (`CAPITAL + RATE`) verificando $\sum \text{principal} \equiv \text{CAPITAL}$ e intereses decrecientes.
     - Francés inverso PV (`PMT + RATE`) verificando cálculo de capital pendiente y $\sum \text{principal} \equiv \text{PV}$ con cuota constante.
     - Bisección implícita (`CAPITAL + PMT`) verificando convergencia exacta y caso límite `PMT * n <= CAPITAL` → `interest = 0`.
     - `ONLY_PMT` (`interest = 0`, Forecast exacto).
2. **Backend Use-Case tests (`backend/test/credit-cards/application/`):**
   - `create-credit-card.use-case.spec.ts`:
     - Carve-out en alta (`Deuda total = 4.2M`, 2 planes con capital `900k` y `1.96M` → `openingTransaction = 1.34M`, total Pasivo Tarjeta en Ledger = `4.2M` exacto, Forecast de cada mes exacto).
     - Carve-out al 100% (`Deuda total = 900k`, 1 plan de `900k` → `openingTransactionId = null`, cero statement cerrado vacío).
     - Rechazo con `DomainValidationException` cuando `sum(planCapital) > Deuda total`.
   - `create-installment-plan.use-case.spec.ts`:
     - Reclasificación `reclassifyFromOpeningBalance = true`: reduce `openingTransaction` y crea `purchaseTransaction` en `SERIALIZABLE` manteniendo **exactamente constante** el saldo de `Pasivo Tarjeta` y `Capital`.
     - Reclasificación total que lleva `openingBalanceRemaining` a `0` elimina `openingTransaction`.
     - Rechazo con `DomainValidationException` cuando `totalCapital > openingBalanceRemaining`.
     - Persistencia fiel de `installments[]` con montos variables (curva francesa / editados).
   - Nuevo `update-installment-plan.use-case.spec.ts`:
     - Edita `description`, redistribuye `pendingInstallments` (cambiando cantidad y `interestAmount`) preservando `lockedInstallments` intactas y validando `sum(pendingPrincipal) === originalPendingPrincipal`.
     - Rechaza con `DomainValidationException` cualquier intento de: (a) exceder o alterar el capital pendiente total, (b) mover una cuota a un extracto ya cerrado, (c) dejar 0 cuotas pendientes, o (d) editar un plan `DECAYED` / `REFUNDED` o sin cuotas pendientes.
   - `complete-onboarding.use-case.spec.ts`: verifica creación de tarjeta con `preexistingInstallments` desde `/onboarding` manteniendo `initialLiabilities === Deuda total hoy` (sin duplicar!).
3. **Frontend tests (`CreditCardsUI.test.tsx`, `OnboardingWizard.test.tsx`, `QuickTransactionForm.test.tsx`):**
   - `CreditCardInstallmentWizard`: flujo 2 pasos desde `Valor de cuota` (sin interés y con interés francés inverso), switch `Usar monto total ⇄`, edición inline en Paso 2 y `↺ Recalcular`.
   - `NewCreditCardModal` y `OnboardingWizard`: ambos usan el mismo formulario con desglose por resta y validan que las cuotas no excedan `Deuda total hoy`.
   - Tab `Cuotas` (`Cuotas ya existentes` y `+ Nueva compra en cuotas`, clic en card navegando al detalle).
   - Pantalla dedicada `/credit-cards/[id]/installments/[planId]`: filas facturadas 🔒 de solo lectura, Wizard Helper recalculando cuotas pendientes + `Deshacer`, validación de cuadre de capital + botón `Cuadrar en última cuota`, y guardado vía `PATCH`.
4. **Quality Gates obligatorios:**
   ```bash
   npm run shared:build && npm run validate && npm run format:check
   ```
