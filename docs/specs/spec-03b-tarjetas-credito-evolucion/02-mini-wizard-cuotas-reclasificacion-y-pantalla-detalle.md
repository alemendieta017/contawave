# Sub-Spec 02: Mini-Wizard de Cuotas (2 Pasos), Reclasificación de Saldo Inicial y Pantalla Dedicada de Detalle/Edición de Plan

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** [`01-onboarding-4-datos-vencimientos-y-can-delete.md`](./01-onboarding-4-datos-vencimientos-y-can-delete.md) completada. **Requiere 1 migración TypeORM mínima** (`installments_count >= 1` en `credit_card_installment_plans`).  
> **Objetivo de entrega:** Reemplazar por completo la carga actual de cuotas previas por una experiencia limpia, determinista y de baja fricción: (1) motor puro de cronogramas (sin interés, francés directo, francés inverso PV desde valor de cuota y bisección por cuota aprox.), (2) desglose por resta en el formulario compartido de alta (`/onboarding` y `Nueva tarjeta`), (3) reclasificación atómica `Cuotas ya existentes` sin duplicar deuda ni alterar tasas/fechas históricas, y (4) pantalla dedicada `/credit-cards/[id]/installments/[planId]` con **Wizard Helper / Calculadora** y tabla editable de cuotas pendientes inspirada en _Préstamos_ con libertad total para mover/saltear meses manteniendo cerrado el capital pendiente.

---

## 1. Motor Puro de Cuotas y Contratos en `@sistema-contable/shared`

### 1.1 Función Pura `buildCreditCardInstallmentSchedule` (`shared/src/credit-cards.ts`)

Motor determinista reutilizado tanto en el Mini-Wizard de alta, en _Tab Cuotas_, en _QuickTransactionForm_ como en el _Wizard Helper_ de la pantalla dedicada del plan:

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
4. **Casos borde numéricos obligatorios:**
   - Si `annualRate <= 0` (evitar división `0 / 0` en `(1 - (1 + r)^-n) / r`): resolver automáticamente como `0%` interés (cuotas iguales).
   - Si `installmentsCount === 1` con interés (`PMT > C`): generar 1 sola fila con `principalAmount = C` e `interestAmount = round(PMT - C, decimals)`.
   - Si en UI el usuario ingresa `PMT * n < Capital`, mostrar feedback claro en lugar de silenciarlo.

### 1.2 Contratos Zod y DTOs (`shared/src/credit-cards.ts`)

1. Nuevo schema de fila explícita de cuota:
   ```typescript
   export const CreditCardInstallmentRowInputSchema = z.object({
     installmentNumber: z.number().int().min(1),
     targetStatementPeriod: z.string().regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM'),
     principalAmount: z.number().positive('El capital de cada cuota debe ser mayor a 0'),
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
     interestExpenseAccountId: z
       .string()
       .uuid('Categoría de interés inválida')
       .nullable()
       .optional(),
     pendingInstallments: z
       .array(CreditCardInstallmentRowInputSchema)
       .min(1, 'El plan activo debe conservar al menos una cuota pendiente'),
   });
   ```
5. En **`CreditCardInstallmentDto`**:
   - Agregar `isLocked: boolean;` (calculado en `credit-card-mapper.ts`: `true` si `inst.status !== 'SCHEDULED'`, o `Boolean(inst.interestTransactionId)`, o el extracto `inst.targetStatementPeriod` ya tiene `closedAt !== null`).

---

## 2. Cambios en Base de Datos y Backend (`credit-cards` + `onboarding`)

### 2.0 Migración TypeORM Mínima (`installments_count >= 1`)

- Actualizar el decorador `@Check` en `backend/src/credit-cards/infrastructure/persistence/entities/credit-card-installment-plan.entity.ts` de `@Check('"installments_count" >= 2')` a `@Check('"installments_count" >= 1')` (manteniendo `@Check('"principal_amount" > 0')` en `credit-card-installment.entity.ts`).
- Generar la migración TypeORM reversible (`up` y `down`) en `backend/src/shared/infrastructure/database/migrations/` para reemplazar el constraint `CHECK` en `credit_card_installment_plans`, y aplicarla con `npm run migration:run --workspace=backend`.

### 2.1 Desglose por Resta (Carve-out) en `CreateCreditCardUseCase`

Cuando se crea una tarjeta con `preexistingInstallments.length > 0` y `nextClosingDate`/`nextDueDate` (nuevo flujo de 4 datos donde `openingBalance` representa **`Deuda total hoy`**):

1. Calcular `plansCapitalSum = sum(planTotalCapital de cada preexistingInstallment)`.
2. **Validación estricta:** si `plansCapitalSum > totalDebtToday + CREDIT_CARD_BALANCE_TOLERANCE`, lanzar `DomainValidationException('El capital de las cuotas supera tu deuda total hoy.')`.
3. Calcular `openingStatementBalance = roundCreditCardMoney(totalDebtToday - plansCapitalSum, decimals)`.
4. Calcular `closedPeriodInstallmentsCapital`: suma de `principalAmount` de todas las cuotas de `preexistingInstallments` cuyo `targetStatementPeriod === schedule.openingStatementPeriod` (cuando `schedule.shouldPersistClosedOpeningStatement === true`).
   - **Nota sobre proyección en Flujo de Caja:** tanto las cuotas ubicadas en el extracto ya cerrado impago (`schedule.openingStatementPeriod`, ej. cerró `18/12` y vence `06/01`) como las ubicadas en el próximo cierre (`schedule.openCyclePeriod`, ej. cierra `18/01` y vence `06/02`) **se proyectan en el Flujo de Caja Proyectado** (ambas son pagos pendientes de salir del banco). Lo que define `firstStatementPeriod` es únicamente **en qué mes de caja cae ese pago** (enero vs. febrero).
   - **Protección de interés `A1` en extracto ya cerrado:** si alguna cuota preexistente se ubica en `schedule.openingStatementPeriod` (extracto ya cerrado antes del alta), marcar esa fila puntual con `absorbedByCatchup = true` para que su interés estimado no se sume encima de un extracto cuyo cierre real ya ocurrió y ya está reflejado en `Deuda total hoy`.
5. **Asientos balanceados y extracto inicial:**
   - Si `openingStatementBalance > 0`: crear `openingTransaction` por `openingStatementBalance` (en `accountingDate: openingDate`, con `cycleOverride` si `schedule.requiresOpeningCycleOverride` es `true`).
   - Si `schedule.shouldPersistClosedOpeningStatement` y `openingStatementBalance + closedPeriodInstallmentsCapital > CREDIT_CARD_BALANCE_TOLERANCE`: persistir el statement cerrado `schedule.openingStatementPeriod` con `lastClosedTotal = roundCreditCardMoney(openingStatementBalance + closedPeriodInstallmentsCapital, decimals)` (vence exactamente en `schedule.openingStatementDueDate`).
   - Si `openingStatementBalance === 0` **y** `closedPeriodInstallmentsCapital === 0`: **NO** crear `openingTransaction` ni un extracto cerrado vacío en `0`; abrir directamente en `schedule.openCyclePeriod` (persistiendo fechas exactas `openCycleClosingDate`/`openCycleDueDate` con `closedAt: null`).
   - Por cada plan en `preexistingInstallments`: crear su `purchaseTransaction` por `planTotalCapital` (contra `CAPITAL`), y guardar sus filas exactas en `credit_card_installments` (usando `item.installments[]` si viene informado, o generando desde `item.firstStatementPeriod || schedule.openCyclePeriod`).
   - **Verificación:** `sum(Pasivo Tarjeta en Ledger) === totalDebtToday` al centavo/guaraní, y el Flujo de Caja Proyectado de cada mes coincide exacto tanto para deuda 100% cuotas como para deuda mixta (consumos normales + cuotas).
6. **Compatibilidad con tests legacy de Spec 03:** cuando la llamada NO envía `nextClosingDate`/`nextDueDate` (llamada legacy con `defaultClosingDay`/`defaultDueDay` y sin `installments[]`), preservar el comportamiento legacy de `CreateCreditCardUseCase` (o añadir flag explícito `openingBalanceIncludesInstallments?: boolean`, que es `true` por defecto cuando vienen `nextClosingDate`/`nextDueDate` y `false` en llamadas legacy sin esas fechas) para no romper tests existentes de Spec 03.

### 2.2 Reclasificación Atómica en `CreateInstallmentPlanUseCase` (`Cuotas ya existentes`)

Cuando `parsed.isPreexisting === true && parsed.reclassifyFromOpeningBalance === true` dentro de la transacción `SERIALIZABLE`:

1. Verificar que `card.openingTransactionId` exista y cargar su transacción original (`originalOpeningTx`); extraer:
   - `openingBalanceRemaining` (en moneda nativa de la tarjeta).
   - `originalAccountingDate = originalOpeningTx.accountingDate` (para **no** mover deuda de un mes pasado a hoy).
   - `originalOpeningBase` y `historicalRate = originalOpeningBase / openingBalanceRemaining` (para **no** alterar `Capital` ni `Pasivo Tarjeta` en moneda base por variaciones del tipo de cambio en tarjetas multi-moneda!).
2. **Validación estricta:** si `totalCapital > openingBalanceRemaining + CREDIT_CARD_BALANCE_TOLERANCE`, lanzar `DomainValidationException('El capital de las cuotas supera el saldo inicial disponible para detallar.')`.
3. Calcular `newOpeningNative = roundCreditCardMoney(openingBalanceRemaining - totalCapital, decimals)`, `purchaseAmountBase = newOpeningNative < CREDIT_CARD_BALANCE_TOLERANCE ? originalOpeningBase : roundCreditCardMoney(totalCapital * historicalRate, 4)`, y `newOpeningBase = roundCreditCardMoney(originalOpeningBase - purchaseAmountBase, 4)`.
   - Garantiza matemáticamente `newOpeningBase + purchaseAmountBase === originalOpeningBase` al cuarto decimal.
4. Actualizar la transacción de apertura manteniendo integridad total de snapshots:
   - Eliminar el asiento previo `card.openingTransactionId` vía `this.systemAccountService.deleteTransactionWithBalances(userId, card.openingTransactionId)`.
   - Si `newOpeningNative >= CREDIT_CARD_BALANCE_TOLERANCE`:
     - Re-emitir `openingTransaction` con la **misma `originalAccountingDate`**, misma cuenta contrapartida original (`CAPITAL`) y monto base `newOpeningBase` (preservando el monto nativo exacto `newOpeningNative`), actualizar `card.openingTransactionId`, y si tenía un `cycleOverride` previo, re-asociar ese `cycleOverride` al nuevo `transactionId`.
     - Si el statement de apertura existía con `closedAt !== null`: si cumple `isUntouchedOnboardingStatement`, actualizar `lastClosedTotal = newOpeningNative` sin marcar `needsReview`; si ya había sido editado/cerrado manualmente por el usuario, marcar `needsReview = true` para alertar el cambio.
   - Si `newOpeningNative < CREDIT_CARD_BALANCE_TOLERANCE`:
     - Setear `card.openingTransactionId = null` (y borrar su `cycleOverride` si existía).
     - Si el statement de apertura existía como `isUntouchedOnboardingStatement` y queda sin movimientos ni cuotas asignadas, eliminarlo; si ya tenía movimientos/ediciones manuales, marcar `needsReview = true`.
5. Crear el `purchaseTransaction` del plan en **`accountingDate: originalAccountingDate`** por `purchaseAmountBase` (nativo `totalCapital`), el registro en `credit_card_installment_plans` y las filas en `credit_card_installments` (respetando `parsed.installments[]` si viene informado).
6. **Resultado contable en todo punto del tiempo:** $\Delta \text{Pasivo Tarjeta} \equiv 0$, $\Delta \text{Capital} \equiv 0$, $\Delta \text{Patrimonio Neto} \equiv 0$ (tanto en moneda nativa como en moneda base y en el mes original de apertura).

### 2.3 Nuevo Caso de Uso `UpdateInstallmentPlanUseCase` (`PATCH /api/credit-cards/:id/installment-plans/:planId`)

Crear `backend/src/credit-cards/application/update-installment-plan.use-case.ts` y registrar ruta `@Patch(':id/installment-plans/:planId')` en `CreditCardController` + `CreditCardsModule`. Agregar además el método `deleteInstallmentsByIds(ids: string[]): Promise<void>` en `CreditCardRepository` y `TypeOrmCreditCardRepository`.

Ejecuta en transacción **`SERIALIZABLE`**:

1. Cargar tarjeta y plan (validar pertenencia al usuario y `card.status === 'ACTIVE'`, `plan.status === 'ACTIVE'`).
2. Determinar el conjunto de períodos cerrados de la tarjeta (`closedPeriods = new Set(statements.filter(s => s.closedAt !== null).map(s => s.statementPeriod))`).
3. Particionar las cuotas existentes del plan:
   - `lockedInstallments`: `status !== 'SCHEDULED' || interestTransactionId !== null || closedPeriods.has(targetStatementPeriod)`.
   - `editableInstallments`: resto (`status === 'SCHEDULED' && !interestTransactionId && !closedPeriods.has(targetStatementPeriod)`).
4. Si `editableInstallments.length === 0`: lanzar `DomainValidationException('Todas las cuotas de este plan ya fueron facturadas y no pueden modificarse.')`.
5. Calcular `originalPendingPrincipal = round(sum(editableInstallments.principalAmount), decimals)`.
6. Validar `parsed.pendingInstallments`:
   - Al menos 1 cuota, y cada fila con `principalAmount > 0`.
   - Ningún `targetStatementPeriod` pertenece a `closedPeriods` (lanzar `DomainValidationException('No se pueden asignar cuotas a un extracto ya cerrado.')`).
   - Ningún `targetStatementPeriod` colisiona con los períodos de `lockedInstallments` ni es anterior al máximo período de `lockedInstallments`.
   - Períodos únicos y en orden cronológico ascendente (**permitiendo explícitamente saltear meses**, p. ej. `2027-02`, `2027-04`, para que el usuario acomode sus cuotas libremente en el Forecast).
   - **Invariante de Capital Cerrado:**
     `newPendingPrincipal = round(sum(parsed.pendingInstallments.principalAmount), decimals)`.
     Si `Math.abs(newPendingPrincipal - originalPendingPrincipal) >= CREDIT_CARD_BALANCE_TOLERANCE`:
     lanzar `DomainValidationException('La suma de capital de las cuotas pendientes debe coincidir con el capital pendiente del plan.')`.
7. Calcular la base de numeración preservando el origen del plan (evita bugs como `"Cuota 10/9"` en planes preexistentes sin cuotas cerradas):
   - `baseNumber = lockedInstallments.length > 0 ? Math.max(...lockedInstallments.map(i => i.installmentNumber)) : plan.startInstallmentNumber - 1`.
   - Eliminar **primero** únicamente las filas `editableInstallments` vía `deleteInstallmentsByIds(editableInstallments.map(i => i.id))` (evitando colisiones con `UNIQUE (plan_id, installment_number)`), y luego insertar las nuevas filas `SCHEDULED` numeradas `baseNumber + 1`, `baseNumber + 2`, ..., `baseNumber + newPending.length`.
8. Actualizar en el plan: `description` (si cambió), `interestExpenseAccountId` (asegurando cuenta por defecto si ahora hay algún `interestAmount > 0`), `installmentsCount = baseNumber + newPending.length`, `withInterest = anyInstallmentHasInterest`.
9. Devolver `buildCreditCardDetail(...)` actualizado.

_(Nota sobre `DeleteInstallmentPlanUseCase`: mantiene su comportamiento limpio actual de Spec 03 — borra físicamente `purchaseTransaction`, intereses asentados y el plan en `SERIALIZABLE` y marca `needsReview = true` si afectó un extracto cerrado)._

---

## 3. Cambios en Frontend (UI/UX SUPERB, DRY y Cero AI Smell)

### 3.1 Componente Compartido `CreditCardInstallmentWizard.tsx` (Mini-Wizard de 2 Pasos)

Ubicación: `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx`.

Reutilizado en **3 contextos**: (a) inline en `CreditCardOnboardingForm` (`/onboarding` y `Nueva tarjeta`), (b) al crear desde Tab `Cuotas` (_Cuotas ya existentes_ / _Nueva compra en cuotas_), y (c) su lógica de cálculo como _Wizard Helper_ dentro de la pantalla dedicada del plan.

- **Paso 1 — Datos de la compra:**
  1. `¿Qué compraste?` (texto libre, ej. `Heladera`, `Celular`).
  2. Grilla 2 columnas:
     - `¿Cuántas cuotas te faltan?` (o `Cantidad de cuotas` si es compra nueva).
     - Campo numérico adaptable con enlace de 1 clic al lado del label:
       - Default en **Cuotas ya existentes**: **`Valor de cada cuota`** (`Usar monto total ⇄`).
       - Default en **Nueva compra en cuotas**: **`Monto de la compra`** (`Usar valor cuota ⇄`).
  3. Pregunta binaria limpia **`¿Esta compra tiene intereses?`**:
     - **`No, sin interés`** _(cuotas iguales, 0% recargo)_.
     - **`Sí, con interés`** _(cuotificación / sistema francés)_.
  4. **Condicional (solo si elige `Sí, con interés`):**
     - `¿Qué dato adicional ves en tu banco?` con chips claros:
       - Si partió de `Valor de cuota`: **`Tasa anual aprox. (%)`** | **`Capital pendiente`** | **`No lo tengo (solo la cuota)`**.
       - Si partió de `Capital / Monto`: **`Valor de cuota aprox.`** | **`Tasa anual aprox. (%)`**.
     - Muestra un único input numérico acorde al chip seleccionado.
  5. **Dirección de la próxima cuota (explícita, humana, cero magia oculta):**
     - **Label contextual (evita confusión en compras ya en curso):**
       - En **Cuotas ya existentes**: **`¿Cuándo pagás la próxima cuota?`** (nunca _"Primera cuota"_, porque el usuario ya pagó cuotas anteriores).
       - En **Nueva compra en cuotas**: **`Primera cuota en`** (junto al selector de categoría de gasto `AccountPickerSheet` filtrado a `EXPENSE` / `ASSET` no líquida).
     - **Control visual adaptable al estado del calendario:**
       - **Si existe un extracto cerrado impago (`shouldPersistClosedOpeningStatement === true`, p. ej. cerró `18/12` y vence `06/01`):** renderizar **2 chips/tarjetas claras lado a lado** (con ícono `Calendar`) + enlace discreto `Otro mes ▾` para períodos de gracia:
         1. **`Vence 06/01`** — subtexto `Extracto Dic 2026 (ya cerró)`
         2. **`Vence 06/02`** _(seleccionado por defecto)_ — subtexto `Extracto Ene 2027 (próximo cierre)`
       - **Si el ciclo actual está abierto normal:** renderizar un `<select>` compacto de 1 línea preseleccionado en el ciclo abierto actual (`Extracto Dic 2026 · vence 06/01`), con los siguientes meses disponibles para período de gracia (0/30/60d).
     - **Feedback visual en vivo (1 línea corta con ícono `Calendar`, cero párrafos técnicos):** muestra exactamente el rango de pagos que se proyectará en el Flujo de Caja, p. ej.: `Se proyectarán 3 pagos: Ene 2027 → Mar 2027` (o `Feb 2027 → Abr 2027` según el chip elegido).
  6. Pill resumen en vivo (1 línea): `6 cuotas de ~₲ 350.000 · Capital ₲ 1.960.501 · Interés est. ₲ 139.499`.
  7. Acciones: `Cancelar`, `Agregar directo` _(disponible cuando es sin interés para ahorrar 1 clic)_ y CTA primario **`Ver preview de cuotas →`**.

- **Paso 2 — Preview editable de cuotas (inspirado en `LoanPlanForm`):**
  - Tabla limpia (`Cuota` | `Extracto (Vence)` | `Capital` | `Interés est.` _(solo si tiene interés)_ | `Total cuota`) con `<MoneyInput />` editable inline por celda, totales al pie (`tabular-nums`) y botón `↺ Recalcular automático` si el usuario editó alguna celda.
  - Acciones: `← Volver a datos` y **`Confirmar cuotas`**.

### 3.2 Integración en `CreditCardOnboardingForm.tsx` (`/onboarding` y `Nueva tarjeta`)

- Solo cuando `Deuda total hoy > 0`: muestra un check discreto `Una parte de esta deuda está en cuotas` _(Opcional)_.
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
   - `Interés estimado restante` (aclaración breve: _se confirma al cierre_)
   - `Próxima cuota` (monto + período y fecha de vencimiento)
3. **Wizard Helper / Calculadora colapsable (solo si el plan está `ACTIVE` y tiene cuotas pendientes):**
   - Panel limpio estilo _"Calculadora de plan de pagos"_ de `LoanPlanForm` (colapsado por defecto bajo botón **`Recalcular cuotas pendientes ▾`**):
   - Permite elegir nueva cantidad de cuotas pendientes, alternar `Sin interés` vs `Con interés` (`Tasa anual %` o `Valor de cuota aprox.`) y presionar **`Aplicar a cuotas pendientes`** (conservando fijo el `Capital pendiente` del plan, sin tocar jamás cuotas facturadas 🔒, con botón **`Deshacer`** inmediato si el usuario quiere revertir!).
4. **Tabla editable de cronograma (Desktop tabla / Mobile cards apiladas):**
   - Toolbar con toggle **`Solo pendientes`** / **`Incluir facturadas`** (igual que `LoanPlanForm`) y botón **`+ Agregar cuota`** (para redistribuir en un mes adicional).
   - **Filas facturadas (`isLocked === true`):** visual atenuado, badge `Facturada`, ícono `Lock` 🔒, 100% no editables.
   - **Filas pendientes (`isLocked === false`):**
     - `Extracto` editable (selector de período `YYYY-MM`, bloqueando períodos con extracto cerrado y **permitiendo saltear meses** libremente para proyectar el Forecast a gusto del usuario).
     - `Capital` (`<MoneyInput />`, exigiendo `> 0`) e `Interés est.` (`<MoneyInput />`) editables inline con resaltado suave en celdas modificadas.
     - `Total cuota` calculado en vivo (`font-bold tracking-tight tabular-nums`).
     - Botón `✕` para quitar una cuota pendiente (oculto/deshabilitado si queda solo 1 cuota pendiente).
   - **Matriz de reglas de edición (acordada en diseño):**
     - **Permitido libremente:** mover cuotas a otros meses abiertos, saltear meses, redistribuir capital entre cuotas pendientes, agregar/quitar cuotas pendientes y ajustar interés estimado `A1`.
     - **Restringido por integridad contable:** (a) la suma del capital pendiente debe igualar exactamente al `pendingPrincipal` original (evita pasivo huérfano en Balance), (b) ninguna cuota puede tener `capital = 0`, y (c) las cuotas de extractos cerrados (🔒) son inmutables.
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
     - Carve-out mixto y 100% cuotas con extracto cerrado impago (`today = 2026-12-19`, `nextClosingDate = '2027-01-18'`, `nextDueDate = '2027-01-06'`):
       - Caso A (`firstStatementPeriod = '2026-12'`, 100% cuotas = `1.5M` en 3 cuotas de `500k`): `openingTransactionId = null`, persiste statement cerrado `2026-12` (`lastClosedTotal = 500k`, vence `06/01`), Forecast proyecta `500k` en Ene, Feb y Mar (y si tiene interés `A1`, la cuota de `2026-12` queda `absorbedByCatchup = true` para no inflar el cierre ya ocurrido).
       - Caso B (deuda mixta `2.5M` = `1.0M` compras normales + `1.5M` en 3 cuotas con `firstStatementPeriod = '2026-12'`): `openingTransaction = 1.0M` en `2026-12` + Cuota 1 (`500k`) en `2026-12` → `lastClosedTotal = 1.5M` exacto en `06/01`, `500k` en Feb y Mar.
       - Caso C (`firstStatementPeriod = '2027-01'`, 100% cuotas): `openingTransactionId = null`, cero statement cerrado vacío.
     - Rechazo con `DomainValidationException` cuando `sum(planCapital) > Deuda total`.
   - `create-installment-plan.use-case.spec.ts`:
     - Reclasificación `reclassifyFromOpeningBalance = true`: reduce `openingTransaction` y crea `purchaseTransaction` en `SERIALIZABLE` manteniendo **exactamente constante** el saldo de `Pasivo Tarjeta` y `Capital`, **incluyendo caso multi-moneda (`USD`) con cambio de tasa y salto de mes** (preserva fecha y tasa original del asiento de apertura!).
     - Reclasificación total que lleva `openingBalanceRemaining` a `0` elimina `openingTransaction` y el statement de apertura intacto si quedó vacío.
     - Rechazo con `DomainValidationException` cuando `totalCapital > openingBalanceRemaining`.
     - Persistencia fiel de `installments[]` con montos variables (curva francesa / editados), incluyendo planes preexistentes de **1 sola cuota restante**.
   - Nuevo `update-installment-plan.use-case.spec.ts`:
     - Edita `description`, redistribuye `pendingInstallments` (cambiando cantidad, salteando un mes y ajustando `interestAmount`) preservando `lockedInstallments` intactas y validando `sum(pendingPrincipal) === originalPendingPrincipal`.
     - Plan preexistente (`startInstallmentNumber = 4`, `installmentsCount = 12`) con `0` cuotas bloqueadas conserva `installmentsCount = 12` (nunca `"Cuota 10/9"`!).
     - Rechaza con `DomainValidationException` cualquier intento de: (a) exceder o alterar el capital pendiente total, (b) poner `principalAmount <= 0`, (c) mover una cuota a un extracto ya cerrado o colisionar con una cuota bloqueada, (d) dejar 0 cuotas pendientes, o (e) editar un plan `DECAYED` / `REFUNDED` o sin cuotas pendientes.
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
