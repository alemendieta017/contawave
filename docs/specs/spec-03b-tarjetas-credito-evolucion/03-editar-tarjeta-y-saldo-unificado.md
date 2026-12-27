# Sub-Spec 03: Edición Unificada de Tarjeta y Saldo (`Editar tarjeta`, estilo *Editar Préstamo*)

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Dependencias previas:** [`01-onboarding-4-datos-vencimientos-y-can-delete.md`](./01-onboarding-4-datos-vencimientos-y-can-delete.md) completada (puede ejecutarse en paralelo o inmediatamente después de Sub-Spec `02`). **No requiere migración de BD.**  
> **Objetivo de entrega:** Eliminar la fricción actual que impide editar el saldo de una tarjeta fuera del cierre de extracto. Unificar toda la edición de la tarjeta (nombre, línea de crédito, días de cierre/vencimiento y **`Deuda total hoy`**) bajo un único verbo humano (**`Editar`**) con divulgación progresiva de la contrapartida contable —espejando la experiencia de *Editar Préstamo*— y habilitar el acceso directo desde `/accounts` sin romper la propiedad de sub-ledger.

---

## 1. Cambios en `@sistema-contable/shared`

### 1.1 Extensión de Contratos Zod (`shared/src/credit-cards.ts`)

1. Crear **`CreditCardBalanceAdjustmentInputSchema`** reutilizando `CreditCardCounterpartTypeSchema` (`'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT'`):
   ```typescript
   export const CreditCardBalanceAdjustmentInputSchema = z
     .object({
       targetTotalDebt: z.number(), // Permite 0 o valores negativos (saldo a favor)
       counterpartType: CreditCardCounterpartTypeSchema,
       counterpartAccountId: z
         .string()
         .uuid('Cuenta contrapartida inválida')
         .nullable()
         .optional(),
       adjustmentDate: z
         .string()
         .regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD')
         .optional(),
       note: z.string().trim().max(200).nullable().optional(),
     })
     .superRefine((data, ctx) => {
       if (data.counterpartType !== 'CAPITAL_ADJUSTMENT' && !data.counterpartAccountId) {
         ctx.addIssue({
           code: z.ZodIssueCode.custom,
           message: 'Debe seleccionar una cuenta contrapartida para el ajuste',
           path: ['counterpartAccountId'],
         });
       }
     });
   export type CreditCardBalanceAdjustmentInput = z.infer<
     typeof CreditCardBalanceAdjustmentInputSchema
   >;
   ```
2. Extender **`UpdateCreditCardRequestSchema`** con el bloque opcional `balanceAdjustment`:
   ```typescript
   export const UpdateCreditCardRequestSchema = z.object({
     name: z.string().trim().min(1, 'El nombre de la tarjeta es obligatorio').max(100).optional(),
     defaultClosingDay: z.number().int().min(1).max(31).optional(),
     defaultDueDay: z.number().int().min(1).max(31).optional(),
     creditLimit: z.number().positive('La línea de crédito debe ser mayor a 0').nullable().optional(),
     balanceAdjustment: CreditCardBalanceAdjustmentInputSchema.nullable().optional(),
   });
   export type UpdateCreditCardRequest = z.infer<typeof UpdateCreditCardRequestSchema>;
   ```

### 1.2 Clasificación de Ajustes de Saldo en el Motor de Extractos (`shared/src/credit-cards.ts`)

1. En **`RawCardLedgerMovement`**, agregar `'BALANCE_ADJUSTMENT'` a la unión de `kind`:
   ```typescript
   kind: 'OPENING_BALANCE' | 'PURCHASE' | 'PAYMENT' | 'REFUND' | 'BALANCE_ADJUSTMENT';
   ```
2. En **`computeCreditCardStatementChain`** (Paso 1, colocación de `ledgerMovements`):
   - Cuando `mv.kind === 'BALANCE_ADJUSTMENT'`:
     - `originModule: 'BALANCE_ADJUSTMENT'`
     - `canEditInline: false`
     - `canDeferToNext: false`
     - `canRevertDefer: false`
   - En el acumulador de totales del ciclo, `mv.kind === 'BALANCE_ADJUSTMENT'` ya se suma a `balanceAdjustment` (y por ende impacta limpiamente en `totalStatement` y `totalDebt` sin contaminar `purchasesAndInstallmentsGross` ni `paymentsRealized`).

---

## 2. Cambios en Backend (`credit-cards`)

### 2.1 Reconocimiento en `extractLedgerMovementsForCard` (`backend/src/credit-cards/domain/credit-card-calculator.ts`)

En `extractLedgerMovementsForCard`:

```typescript
let kind: RawCardLedgerMovement['kind'];
if (openingTransactionId && tx.id === openingTransactionId) {
  kind = 'OPENING_BALANCE';
} else if (tx.originModule === 'BALANCE_ADJUSTMENT') {
  kind = 'BALANCE_ADJUSTMENT';
} else if (netCredit < 0) {
  kind = touchesCash ? 'PAYMENT' : 'REFUND';
} else {
  kind = 'PURCHASE';
}
```

- Con esto, cualquier ajuste de saldo registrado vía `Editar tarjeta` se clasifica con `kind: 'BALANCE_ADJUSTMENT'` (y `touchesCash: false`), evitando que aparezca disfrazado como una "Compra" o "Devolución" en el detalle del extracto.

### 2.2 Ajuste Atómico de Saldo en `UpdateCreditCardUseCase` (`backend/src/credit-cards/application/update-credit-card.use-case.ts`)

Dentro de la transacción `SERIALIZABLE` de `UpdateCreditCardUseCase.execute(userId, cardId, dto, timezoneOffset)`:

1. **Actualizar metadatos** (`name` con sincronización de nombre único en la cuenta de pasivo, `defaultClosingDay`, `defaultDueDay`, `creditLimit`) exactamente como hoy.
2. **Evaluar `parsed.balanceAdjustment` (solo si viene definido y no es `null`):**
   - Si `card.status !== 'ACTIVE'`, lanzar `DomainValidationException('No se puede editar el saldo de una tarjeta archivada.')`.
   - Resolver `rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId)`.
   - Calcular el estado actual exacto dentro de la misma transacción mediante:
     ```typescript
     const preDetail = await buildCreditCardDetail(this.creditCardRepository, userId, card.id, {
       timezoneOffset,
       rateToBase,
     });
     ```
   - Obtener `currentTotalDebt = preDetail.card.totalDebt`.
   - Calcular `targetTotalDebt = roundCreditCardMoney(parsed.balanceAdjustment.targetTotalDebt, decimals)` y `delta = roundCreditCardMoney(targetTotalDebt - currentTotalDebt, decimals)`.
   - **Si `Math.abs(delta) < CREDIT_CARD_BALANCE_TOLERANCE`:** no generar ningún asiento contable (idempotente).
   - **Si `Math.abs(delta) >= CREDIT_CARD_BALANCE_TOLERANCE`:**
     1. **Protección de extractos cerrados:**
        - Identificar el ciclo abierto actual (`openCycle = preDetail.cycles.find((c) => c.derivedStatus === 'OPEN') ?? preDetail.cycles[preDetail.cycles.length - 1]`) y la última fecha de cierre de cualquier extracto ya cerrado (`latestClosedClosingDate`).
        - Resolver `todayIso = resolveTodayIso(timezoneOffset)` y `adjustmentDate = parsed.balanceAdjustment.adjustmentDate || todayIso`.
        - Si el usuario envió `parsed.balanceAdjustment.adjustmentDate` explícitamente y `latestClosedClosingDate && adjustmentDate <= latestClosedClosingDate`, lanzar `DomainValidationException('No se puede registrar un ajuste de saldo en una fecha perteneciente a un extracto ya cerrado.')`.
        - Si usó la fecha por defecto (`todayIso`) y `latestClosedClosingDate && adjustmentDate <= latestClosedClosingDate` (por ejemplo, cierre anticipado registrado hoy mismo), guardar igualmente el asiento en `todayIso` **y** persistir automáticamente un `CreditCardTransactionCycleOverride` apuntando a `openCycle.period` para garantizar que el ajuste caiga en el ciclo abierto sin activar `needsReview` en el extracto cerrado.
     2. **Validación estricta de la contrapartida (espejando `UpdateLoanPlanUseCase`):**
        - `isIncrease = delta > 0`
        - **`CAPITAL_ADJUSTMENT`:** `counterpartAcc = await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL')`.
        - **`CASH_TRANSFER`:** buscar `counterpartAccountId`, verificar que exista (`EntityNotFoundException`), esté `ACTIVE`, no sea cuenta de control (`!isControlAccount(acc)`) y tenga `acc.isCashOrBank === true` (si no, `DomainValidationException('Para pago o transferencia debe seleccionar una cuenta de Caja o Banco.')`).
        - **`CATEGORY`:** buscar `counterpartAccountId`, verificar que exista (`EntityNotFoundException`), esté `ACTIVE`, `!isControlAccount(acc)`, `!acc.isCashOrBank`, y que su tipo coincida con la dirección del ajuste:
          - `expectedType = isIncrease ? 'EXPENSE' : 'INCOME'`
          - Si `acc.type !== expectedType`, lanzar `DomainValidationException` clara indicando que para aumentos de deuda se requiere una categoría de Gasto y para rebajas una categoría de Ingreso.
     3. **Asiento contable de partida doble:**
        - `debitAccountId = isIncrease ? counterpartAcc.id : card.liabilityAccountId`
        - `creditAccountId = isIncrease ? card.liabilityAccountId : counterpartAcc.id`
        - `amountBase = roundCreditCardMoney(Math.abs(delta) * rateToBase, 4)`
        - `description = parsed.balanceAdjustment.note?.trim() || \`[Tarjeta] Ajuste de saldo · \${card.name}\``
        - Registrar vía `this.systemAccountService.postDoubleEntry(userId, { accountingDate: adjustmentDate, description, debitAccountId, creditAccountId, amountBase, originModule: 'BALANCE_ADJUSTMENT', originEntityId: card.id })`.
3. Retornar el `CreditCardDetailResponse` actualizado (verificando que `card.totalDebt === targetTotalDebt` tras el ajuste).

### 2.3 Preservación de Ownership en `accounts`

- **NO** modificar `allowManualBalanceAdjustment: false` en `shared/src/account-policies.ts` ni abrir `POST /api/accounts/:id/adjust-balance` para tarjetas.
- En `AdjustAccountBalanceUseCase`, actualizar el mensaje de error informativo si algún cliente legacy llama al endpoint genérico:
  `La cuenta "${account.name}" pertenece a una tarjeta de crédito. Editá su saldo desde Tarjetas de Crédito.`
- Toda mutación de saldo de tarjeta ocurre exclusivamente en su bounded context dueño (`PATCH /api/credit-cards/:id`).

---

## 3. Cambios en Frontend (UX Unificada en «Editar»)

### 3.1 Modal Unificado `EditCreditCardModal` (Refactor de `CreditCardConfigModal.tsx`)

Evolucionar `frontend/src/components/credit-cards/CreditCardConfigModal.tsx` a **`EditCreditCardModal.tsx`** (re-exportando el símbolo si algún punto temporal lo referencia, y limpiando imports antiguos):

- **Props:**
  ```typescript
  export interface EditCreditCardModalProps {
    isOpen: boolean;
    onClose: () => void;
    card: CreditCardListItemDto;
    accounts: AccountOption[];
    initialFocus?: 'name' | 'balance';
    onUpdated: (detail: CreditCardDetailResponse) => void;
    onDeleted: () => void;
    onAccountsChanged?: (accounts: AccountOption[]) => void;
  }
  ```
- **Encabezado:**
  - Título: **`Editar tarjeta`** (ícono `Pencil`, sin usar las palabras *Configurar* ni *Conciliar*).
  - Subtítulo: `{card.name} · {card.currencyCode}`.
- **Campos principales:**
  1. `Nombre de la tarjeta`
  2. Grid 2 columnas (`grid-cols-1 sm:grid-cols-2`):
     - `Línea de crédito (opcional)` (`MoneyInput`)
     - **`Deuda total hoy`** (`MoneyInput` con `allowNegative`, `decimalPlaces={card.decimalPlaces}`):
       - Inicializado con `String(card.totalDebt)`.
       - Helper en 1 línea: `Saldo actual en ContaWave: {formatCurrency(card.totalDebt, cardCurrency)}`.
       - Si `initialFocus === 'balance'`, hace `focus()` + `select()` al abrir.
       - Si `card.status === 'INACTIVE'`, deshabilitado con nota breve: `Reactivá la tarjeta para editar su saldo.`
  3. Grid 2 columnas:
     - `Día aprox. de cierre` (`1..31`)
     - `Día aprox. de vencimiento` (`1..31`)
- **Aviso suave no bloqueante sobre cuotas futuras:**
  - Cuando `card.futureInstallments > CREDIT_CARD_BALANCE_TOLERANCE` y `parsedDebt < card.futureInstallments - CREDIT_CARD_BALANCE_TOLERANCE`, mostrar aviso con tokens semánticos:
    - Título: `Tenés {formatCurrency(card.futureInstallments, cardCurrency)} en cuotas futuras pendientes`
    - Cuerpo (1 línea): `Tus cuotas no se modifican automáticamente. Al bajar la deuda por debajo de ese monto, el extracto abierto quedará con saldo a favor.`
- **Panel de Divulgación Progresiva (solo visible cuando `hasDebtDelta === true`, espejo exacto de `LoanPlanForm.tsx`):**
  - Encabezado: `La deuda cambió en {isDecrease ? '−' : '+'} {formatCurrency(Math.abs(delta), cardCurrency)}` + pill tabular con el delta.
  - Subtítulo: `Elegí cómo reflejar esta diferencia al guardar para mantener tu Balance al día.`
  - 3 tarjetas radio (`role="radiogroup"`, `grid-cols-1 sm:grid-cols-3`):
    1. **`Ajuste contra Capital`** (`CAPITAL_ADJUSTMENT`, seleccionada por defecto): *"Corrección de saldo sin mover caja ni gastos."*
    2. **Dinámica por signo (`CATEGORY`):**
       - Si sube (`delta > 0`): **`Gasto o cargo no registrado`** — *"Imputa la diferencia a una categoría de Gasto."*
       - Si baja (`delta < 0`): **`Descuento o devolución`** — *"Imputa la diferencia a una categoría de Ingreso."*
    3. **Dinámica por signo (`CASH_TRANSFER`):**
       - Si sube (`delta > 0`): **`Adelanto a mi cuenta`** — *"Ingresó efectivo o transferencia desde la tarjeta."*
       - Si baja (`delta < 0`): **`Pagué desde mi cuenta`** — *"Salió dinero de tu banco o efectivo hacia la tarjeta."*
  - **Selector condicional de contrapartida (`AccountPickerSheet`):**
    - Si `counterpartType === 'CATEGORY'`: mostrar `AccountPickerSheet` filtrado a `EXPENSES` (si `delta > 0`) o `INCOMES` (si `delta < 0`), reseteando la selección automáticamente si el usuario cambia el signo del delta.
    - Si `counterpartType === 'CASH_TRANSFER'`: mostrar `AccountPickerSheet` filtrado a `CASH_BANK`.
  - **Nota opcional:** input de texto breve (`Nota (opcional)`, placeholder `Ej. Comisiones y diferencias de cambio`).
- **Limpieza:**
  - **Eliminar** el bloque antiguo *"¿Tu saldo no coincide con el banco? Ajusta la diferencia desde tu último extracto →"*.
  - Mantener al pie, separada con borde sutil, la zona de **Archivar / Reactivar** y **Eliminar tarjeta** (con confirmación inline).
- **Guardado:**
  - Si `!hasDebtDelta`, enviar `PATCH /api/credit-cards/:id` solo con `{ name, defaultClosingDay, defaultDueDay, creditLimit }`.
  - Si `hasDebtDelta`, incluir `balanceAdjustment: { targetTotalDebt, counterpartType, counterpartAccountId, note }`.
  - Cumplir estrictamente `AGENTS.md §3`: tokens semánticos (`bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`), `tabular-nums`, `min-h-11`, `rounded-xl` / `rounded-lg`, cero brackets arbitrarios y cero scroll horizontal en `320px+`.

### 3.2 Ficha de Tarjeta (`frontend/src/app/credit-cards/[id]/page.tsx`)

1. Reemplazar el botón del header **`Configurar`** (`Settings`) por **`Editar`** (`Pencil`) para unificar terminología con `/loans/[id]`.
2. En la tarjeta KPI **`Deuda Total`**, agregar una acción discreta **`Editar saldo`** (visible cuando `card.status === 'ACTIVE'`) que abre `EditCreditCardModal` con `initialFocus="balance"`.
3. Soportar query params `?edit=true` y `?edit=balance`: si están presentes al cargar la ficha, abrir automáticamente `EditCreditCardModal` (con foco en saldo cuando `edit === 'balance'`) y limpiar el query param al cerrar.

### 3.3 Acceso Directo desde `/accounts` (`AccountsList.tsx`, `accounts/page.tsx` y `AdjustBalanceModal.tsx`)

1. **`frontend/src/components/AccountsList.tsx`:**
   - Agregar prop opcional `onEditCreditCardBalance?: (account: AccountSummary) => void`.
   - En el menú de acciones de una cuenta con `a.controlType === 'CREDIT_CARD' && a.linkedCreditCardId && !isInactive`, renderizar el botón **`Editar saldo`** (ícono `Pencil` o `SlidersHorizontal`) justo debajo de `Ver en Tarjetas de Crédito`.
2. **`frontend/src/app/accounts/page.tsx`:**
   - Al invocar `onEditCreditCardBalance(acc)`: cargar `api.creditCards.get(acc.linkedCreditCardId)` (con estado de carga liviano) y abrir directamente **`EditCreditCardModal`** (`initialFocus="balance"`) sin sacar al usuario de `/accounts`.
   - En `onUpdated` y `onDeleted`: cerrar el modal y refrescar `loadData()` (`api.accounts.summary()`) para actualizar saldos y Patrimonio Neto al instante.
3. **`frontend/src/components/AdjustBalanceModal.tsx`:**
   - Actualizar el banner defensivo cuando `isBlockedCreditCard === true`:
     - Copy: `Editá el saldo de esta tarjeta desde Editar tarjeta.`
     - Link: `/credit-cards/${account.linkedCreditCardId}?edit=balance` con texto `Editar tarjeta →`.

---

## 4. Plan de Pruebas Obligatorio (Espejo 1:1 + Frontend)

### 4.1 Tests Unitarios en `shared` y `backend/test/`
- `shared/src/__tests__/credit-cards.spec.ts` (o suite equivalente de `shared`):
  - `computeCreditCardStatementChain` procesa un `RawCardLedgerMovement` de tipo `BALANCE_ADJUSTMENT` sumándolo a `cycle.balanceAdjustment` y `cycle.totalDebt`, marcando `canEditInline: false`, `canDeferToNext: false`, `canRevertDefer: false`.
- `backend/test/credit-cards/domain/credit-card-calculator.spec.ts`:
  - `extractLedgerMovementsForCard` etiqueta como `kind: 'BALANCE_ADJUSTMENT'` (y `touchesCash: false`) toda transacción con `originModule === 'BALANCE_ADJUSTMENT'`.
- `backend/test/credit-cards/application/update-credit-card.use-case.spec.ts`:
  - Edición de solo metadatos (o `balanceAdjustment` con `targetTotalDebt === currentTotalDebt`): actualiza campos, **cero** asientos contables creados.
  - Aumento de deuda (`delta > 0`) con `CAPITAL_ADJUSTMENT`, `CATEGORY` (`EXPENSE`) y `CASH_TRANSFER` (`isCashOrBank`): verifica partida doble exacta (`Dr Contrapartida / Cr Pasivo`), `originModule: 'BALANCE_ADJUSTMENT'`, `originEntityId: card.id`, y `totalDebt === targetTotalDebt`.
  - Reducción de deuda (`delta < 0`) con `CAPITAL_ADJUSTMENT`, `CATEGORY` (`INCOME`) y `CASH_TRANSFER`: verifica partida doble exacta (`Dr Pasivo / Cr Contrapartida`), incluyendo caso de `targetTotalDebt < 0` (saldo a favor) y `targetTotalDebt < futureInstallments`.
  - Multi-moneda (ej. tarjeta `USD`, base `PYG`): `amountBase` convertido por `rateToBase` y `totalDebt` nativo exacto.
  - Protecciones y rechazos (`DomainValidationException`):
    - `CATEGORY` con tipo invertido (`INCOME` al aumentar deuda, `EXPENSE` al bajar deuda).
    - `CASH_TRANSFER` con cuenta que no es Caja/Banco o es cuenta de control.
    - Tarjeta archivada (`status: 'INACTIVE'`).
    - `adjustmentDate` explícita `<= latestClosedClosingDate`.
  - Edge case de cierre anticipado el mismo día (`todayIso <= latestClosedClosingDate`, sin fecha explícita): persiste `cycleOverride` hacia el ciclo abierto y **no** activa `needsReview` en el extracto cerrado.

### 4.2 Tests de Integración / E2E Backend
- `PATCH /api/credit-cards/:id` con `balanceAdjustment` → `GET /api/credit-cards/:id` refleja el nuevo `totalDebt`, la línea aparece en el ciclo abierto con `kind: 'BALANCE_ADJUSTMENT'`, el Balance General cuadra ($\sum \text{Debe} = \sum \text{Haber}$) y los extractos cerrados previos permanecen intactos.

### 4.3 Tests Frontend (`frontend/src/tests/`)
- `CreditCardsUI.test.tsx`:
  - El header de `/credit-cards/[id]` muestra el botón **`Editar`** (no `Configurar`) y el KPI `Deuda Total` muestra **`Editar saldo`**.
  - En `EditCreditCardModal`: cambiar solo nombre o límite **no** despliega el panel de contrapartida; cambiar `Deuda total hoy` despliega el panel con los 3 radio cards y cambia los labels dinámicamente al pasar de delta positivo a negativo.
  - Si el nuevo saldo es menor a `futureInstallments`, se muestra el aviso no bloqueante y permite guardar.
  - Query param `?edit=balance` abre el modal automáticamente.
- `AdjustBalanceModal.test.tsx` (y test de `AccountsList`):
  - En `/accounts`, una cuenta de tarjeta activa muestra la acción **`Editar saldo`** sin quedar bloqueada.
  - El banner defensivo de `AdjustBalanceModal` enlaza a `/credit-cards/:id?edit=balance`.

---

## 5. Quality Gates de Cierre

Antes de marcar esta Sub-Spec como completada en [`00-spec-padre.md`](./00-spec-padre.md):

```bash
npm run shared:build
npm run validate
npm run format:check
```

- `0 errors` y `0 warnings` en ESLint, TypeScript, Prettier y toda la suite de tests.
