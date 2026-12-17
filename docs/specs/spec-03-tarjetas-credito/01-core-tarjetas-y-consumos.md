# Sub-Spec 01: Core de Tarjetas, `account.capabilities`, Consumos (1 Pago y Cuotas A1), Pagos y Reintegros

> **Spec Padre:** [`00-spec-padre.md`](./00-spec-padre.md)  
> **Mockup referencia:** [`docs/mocks/tarjetas-credito-mock.html`](../../mocks/tarjetas-credito-mock.html) (Screens 1, 2 [Tabs 1 y 2], 4; Modals 1, 2, 4, 5, 6)  
> **Dependencias previas:** Ninguna (base del módulo de Tarjetas de Crédito).

---

## 1. Objetivo

Entregar el núcleo completo y 100% operable del módulo **Tarjetas de Crédito**:

1. Contrato transversal `account.capabilities` en `@sistema-contable/shared`, backend (`GET /api/accounts`, `transaction-guards.ts`) y frontend (`AccountPickerSheet`, `AccountsList`, `AdjustBalanceModal`, `BudgetAccountModal`).
2. Persistencia base (`credit_cards`, `credit_card_statements`, `credit_card_installment_plans`, `credit_card_installments`) con migración TypeORM reversible.
3. Alta de tarjetas (**Nueva** y **Ya la vengo usando** con selector de 3 cuadritos + planes en cuotas vigentes), configuración, archivo/reactivación y eliminación limpia.
4. Motor puro de **cuenta corriente continua** derivada del Libro Diario, separando estrictamente **Pagos realizados (`touchesCash = true`)** de **Reintegros y devoluciones (`touchesCash = false`)**.
5. Integración en **Transacción Rápida** (1 pago y N cuotas con período de gracia y carga unificada de interés `A1`), registro rápido de **Pagos** y **Reintegros**, y pantallas `/credit-cards` (alias `/tarjetas`) + `/credit-cards/[id]` (Tab 1 `Movimientos y Extractos` + Tab 2 `Compras en Cuotas`).

---

## 2. Contrato `account.capabilities` (`@sistema-contable/shared` + Backend + Frontend)

### 2.1 Función pura compartida en `@sistema-contable/shared`

Crear `AccountCapabilities` y `getAccountCapabilities(account)`:

```typescript
export interface AccountCapabilities {
  allowManualEntry: boolean;
  allowManualBudget: boolean;
  allowManualBalanceAdjustment: boolean;
  allowDirectManagement: boolean;
}
```

Reglas deterministas:

- Si `account.status === 'INACTIVE'`: todas en `false` _(excepto reactivación en `allowDirectManagement` si no es cuenta de control ni de sistema)_.
- Si `account.controlType === 'CREDIT_CARD'`:
  - `allowManualEntry: true`
  - `allowManualBudget: false`
  - `allowManualBalanceAdjustment: false`
  - `allowDirectManagement: false`
- Si `account.isControlAccount` (con `controlType` en `'LOAN' | 'RECEIVABLE' | 'PAYABLE'` o `systemRole` en `'ACCOUNTS_RECEIVABLE' | 'ACCOUNTS_PAYABLE'`): todas `false`.
- Si `account.systemRole === 'NET_INCOME'`: todas `false`.
- Si `account.systemRole === 'CAPITAL' | 'RETAINED_EARNINGS'`: `allowManualEntry: true`, el resto `false`.
- Cuentas normales: `allowManualEntry: true`, `allowManualBudget: !account.isCashOrBank && account.type !== 'EQUITY'`, `allowManualBalanceAdjustment: true`, `allowDirectManagement: true`.

### 2.2 Aplicación en Backend

1. **`GET /api/accounts` (`GetAccountsSummaryUseCase`):** adjuntar `capabilities: getAccountCapabilities(acc)` en cada cuenta devuelta (y `creditCardId?: string | null` si aplica, o devolverlo en endpoint de tarjetas).
2. **`backend/src/application/ledger/transaction-guards.ts`:**
   - Actualizar `assertAccountOperableForManualEntry(account)` para consultar `getAccountCapabilities(account).allowManualEntry`: permitir cuentas `controlType === 'CREDIT_CARD'` y mantener bloqueadas `LOAN`, `RECEIVABLE`, `PAYABLE` y `NET_INCOME`.
   - Actualizar `assertTransactionMutationAllowed(em, tx)` para incluir verificación defensiva contra tablas de tarjetas (`credit_card_installment_plans.purchase_transaction_id`, `credit_card_statements.closing_charges_transaction_id`, `credit_card_statements.balance_adjustment_transaction_id`, `credit_card_installments.interest_transaction_id`, `credit_cards.opening_transaction_id`).
3. **`UpdateAccountUseCase`, `DeleteAccountUseCase`, `AdjustAccountBalanceUseCase`:** validar contra `capabilities.allowDirectManagement` y `capabilities.allowManualBalanceAdjustment` con mensaje claro indicando gestionar la cuenta desde **Tarjetas de Crédito**.

### 2.3 Aplicación en Frontend

- **`AccountPickerSheet.tsx`:** desbloquear cuentas con `capabilities.allowManualEntry === true` (las tarjetas aparecen seleccionables como medio de pago en _Transacción Rápida_ y _Libro Diario_, con badge `Tarjeta`).
- **`AccountsList.tsx` / `AdjustBalanceModal.tsx`:** bloquear renombrar/archivar/eliminar/ajustar saldo directo cuando `!capabilities.allowDirectManagement` / `!capabilities.allowManualBalanceAdjustment`, mostrando enlace directo a `/credit-cards`.
- **`BudgetAccountModal.tsx`:** filtrar cuentas usando `capabilities.allowManualBudget === true` (excluye tarjetas, préstamos y compromisos).

---

## 3. Base de Datos y Migración TypeORM

Crear migración reversible (`up` y `down`) con timestamp secuencial posterior a la última migración en `backend/src/infrastructure/database/migrations/`:

### 3.1 `credit_cards`

- `id` (`uuid` PK), `user_id` (`uuid` FK `users.id` `ON DELETE CASCADE`), `name` (`varchar(100)`), `currency_id` (`uuid` FK `currencies.id`), `liability_account_id` (`uuid` `UNIQUE` FK `accounts.id` `ON DELETE RESTRICT`), `default_closing_day` (`int` `CHECK 1..31`), `default_due_day` (`int` `CHECK 1..31`), `credit_limit` (`numeric(18,4) NULL`), `opening_date` (`date`), `opening_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `status` (`varchar(15)` default `'ACTIVE'`), `created_at`, `updated_at`.
- Índices: `(user_id, status)`.

### 3.2 `credit_card_statements`

- `id` (`uuid` PK), `credit_card_id` (`uuid` FK `credit_cards.id` `ON DELETE CASCADE`), `statement_period` (`varchar(7)`), `closing_date` (`date`), `due_date` (`date`), `next_closing_date` (`date NULL`), `next_due_date` (`date NULL`), `minimum_payment` (`numeric(18,4) NULL`), `closing_charges_json` (`jsonb` default `'[]'`), `closing_charges_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `balance_adjustment_meta_json` (`jsonb NULL`), `balance_adjustment_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `closed_at` (`timestamptz NULL`), `closed_by_catchup` (`boolean` default `false`), `needs_review` (`boolean` default `false`), `last_closed_total` (`numeric(18,4) NULL`), `created_at`, `updated_at`.
- Constraint: `UNIQUE (credit_card_id, statement_period)`. **Cero columna `status`.**

### 3.3 `credit_card_installment_plans`

- `id` (`uuid` PK), `credit_card_id` (`uuid` FK `credit_cards.id` `ON DELETE CASCADE`), `purchase_transaction_id` (`uuid` `UNIQUE` FK `transactions.id` `ON DELETE RESTRICT`), `description` (`varchar(200)`), `category_account_id` (`uuid` FK `accounts.id`), `interest_expense_account_id` (`uuid NULL` FK `accounts.id` `ON DELETE SET NULL`), `purchase_date` (`date`), `total_capital` (`numeric(18,4)`), `start_installment_number` (`int` default `1`), `installments_count` (`int` `CHECK >= 2`), `with_interest` (`boolean` default `false`), `is_preexisting` (`boolean` default `false`), `status` (`varchar(15)` default `'ACTIVE'`), `terminated_at_date` (`date NULL`), `terminated_statement_period` (`varchar(7) NULL`), `accelerated_capital_amount` (`numeric(18,4) NULL`), `refunded_billed_capital` (`numeric(18,4) NULL`), `decay_fee_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `refund_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `termination_snapshot_json` (`jsonb NULL`), `created_at`, `updated_at`.

### 3.4 `credit_card_installments`

- `id` (`uuid` PK), `plan_id` (`uuid` FK `credit_card_installment_plans.id` `ON DELETE CASCADE`), `installment_number` (`int`), `target_statement_period` (`varchar(7)`), `principal_amount` (`numeric(18,4)`), `interest_amount` (`numeric(18,4)` default `0`), `interest_transaction_id` (`uuid NULL` FK `transactions.id` `ON DELETE SET NULL`), `absorbed_by_catchup` (`boolean` default `false`), `status` (`varchar(15)` default `'SCHEDULED'`).
- Índices: `UNIQUE (plan_id, installment_number)` y `(target_statement_period)`.

### 3.5 Limpieza y Operaciones Transversales

- Actualizar `backend/src/infrastructure/database/seeds/run-seeder.ts` (`TRUNCATE`), `DeleteUserAccountUseCase` y `FactoryResetUseCase` para limpiar estas tablas en el orden correcto de FKs.

---

## 4. Motor de Dominio Puro (`domain/credit-cards/` + `@sistema-contable/shared`)

1. **Generación perezosa de períodos y ventanas contiguas:**
   - Dado `opening_date`, `default_closing_day`, `default_due_day`, `todayIso` y los `credit_card_statements` persistidos:
     - Genera la serie cronológica de períodos desde el período de `opening_date` (o la transacción más antigua en `liability_account_id`) hasta el ciclo actual abierto (`todayIso <= closing_date`) más el siguiente ciclo abierto si el anterior ya cerró.
     - Regla de precedencia de fechas: si el statement $P$ existe en BD, manda su `closing_date`/`due_date`; si no existe pero $P-1$ tiene `next_closing_date`/`next_due_date`, mandan esas fechas; si no, se calcula clamping `min(default_closing_day, lastDayOfMonth(P))` y `due_date` en el mes correspondiente (`due_day <= closing_day` → mes $P+1$, `due_day > closing_day` → mismo mes $P$).
     - Ventana de inclusión del ciclo $P$: `(closing_date(P-1), closing_date(P)]`. Para el primer ciclo de la tarjeta, `<= closing_date(P_0)`.
2. **Clasificación de movimientos del Libro Diario en moneda nativa (`entry.amount`):**
   - Leer todas las transacciones que tengan un `JournalEntry` sobre `card.liability_account_id`:
     - Excluir las transacciones que sean `purchase_transaction_id` de un `credit_card_installment_plan` (su capital se inyecta por cuota en cada ciclo).
     - Excluir `closing_charges_transaction_id`, `balance_adjustment_transaction_id`, `interest_transaction_id`, `decay_fee_transaction_id` y `refund_transaction_id` (se inyectan con sus líneas estructuradas propias para no duplicar).
     - Clasificar los movimientos restantes según signo sobre `liability_account_id` y `touchesCash` (existencia de contrapartida con `isCashOrBank = true`):
       - `DEBIT` + `touchesCash = true` → **`PAYMENT`** (`Pagos realizados`, signo negativo).
       - `DEBIT` + `touchesCash = false` → **`REFUND`** (`Reintegros y devoluciones`, signo negativo; **nunca** suma como pago).
       - `CREDIT` → **`PURCHASE`** (o `OPENING_BALANCE` si es `card.opening_transaction_id`), signo positivo.
3. **Cálculo encadenado de 8 líneas (`computeCreditCardStatementFinancials`):**
   - Aplicar exactamente la ecuación de `00-spec-padre.md` §2.3 en moneda nativa (`decimalPlaces` de la moneda de la tarjeta).
   - Calcular `unpostedInstallmentInterest` (intereses `A1` de ciclos hasta $P$ aún con `interest_transaction_id IS NULL` y `!absorbed_by_catchup`) para avisar honestamente en el desglose expandible si difiere del Balance General.
4. **Derivación de estado (`deriveCreditCardStatementStatus`):** implementar exactamente la tabla de `00-spec-padre.md` §3 (`OPEN`, `INACTIVE`, `PENDING_CLOSE`, `CLOSED`, `CLOSED_BY_CATCHUP`, `NEEDS_REVIEW`).
5. **KPIs de cartera (`computeCreditCardsPortfolioKpis`):** convertir `totalDebt`, `currentMonthDue`, `futureInstallments` y `creditLimit` de todas las tarjetas `ACTIVE` a moneda base vía `currency.rateToBase`, calcular `availableCreditBase` y `utilizationPct`, detectar el próximo vencimiento más cercano y contar el total real de extractos `PENDING_CLOSE` en toda la cartera.

---

## 5. Casos de Uso y Endpoints REST (`POST/GET/PATCH/DELETE /api/credit-cards`)

| Endpoint                                                                       | Caso de Uso                      | Comportamiento exacto (`SERIALIZABLE` en escrituras)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :----------------------------------------------------------------------------- | :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/credit-cards`                                                       | `CreateCreditCardUseCase`        | Auto-crea cuenta `LIABILITY` (`isControlAccount = true, controlType = 'CREDIT_CARD'`, nombre único vía `resolveUniqueAccountName`). **Modo `NEW`:** saldo 0, `opening_date = today`. **Modo `EXISTING` (`Ya la vengo usando`):** (1) si `openingBalance > 0`, asienta `Dr [Contrapartida 3 cuadritos: CASH_TRANSFER / CATEGORY / CAPITAL (default)] / Cr Pasivo Tarjeta` con `originModule = 'CREDIT_CARD'`; (2) por cada plan vigente en `preexistingInstallments[]` (`description`, `startInstallmentNumber`, `installmentsCount`, `principalPerInstallment`, `withInterest`, `interestPerInstallment`), crea su `purchase_transaction_id` independiente por `remainingCount × principalPerInstallment` contra la misma contrapartida y agenda las cuotas `k..N` a partir del ciclo siguiente al de `openingDate`; (3) si el ciclo de `openingDate` ya pasó su fecha de corte respecto a hoy (`today > closingDate`), persiste ese `credit_card_statement` con `closed_at = now` (`Cerrado`) para evitar falsa alerta de pendiente; si no, queda `En curso`. |
| `GET /api/credit-cards`                                                        | `GetCreditCardsUseCase.list`     | Retorna `{ kpis, cards, archivedCards }` con estado derivado del ciclo activo (presente), contador de pendientes por tarjeta y métricas en moneda nativa + base.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /api/credit-cards/:id`                                                    | `GetCreditCardsUseCase.getById`  | Retorna ficha completa de la tarjeta, lista de ciclos disponibles (con estado derivado inline), detalle financiero del ciclo seleccionado (por defecto el presente / último por vencer), movimientos clasificados y planes en cuotas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PATCH /api/credit-cards/:id`                                                  | `UpdateCreditCardUseCase`        | Edita `name` (sincroniza nombre de la cuenta `LIABILITY`), `defaultClosingDay`, `defaultDueDay` (solo afecta ciclos futuros no cerrados) y `creditLimit`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /api/credit-cards/:id/archive` / `POST /api/credit-cards/:id/reactivate` | `ToggleArchiveCreditCardUseCase` | **Archivar:** valida `totalDebt === 0` y `0` cuotas `SCHEDULED` futuras; pasa tarjeta y cuenta `LIABILITY` a `'INACTIVE'`. **Reactivar:** vuelve ambos a `'ACTIVE'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DELETE /api/credit-cards/:id`                                                 | `DeleteCreditCardUseCase`        | Eliminación limpia permitida **solo** si la tarjeta no tiene movimientos adicionales ni extractos cerrados (puede tener únicamente su `opening_transaction_id` y planes preexistentes sin cuotas con interés asentado). Borra en `SERIALIZABLE` planes, statements, `opening_transaction_id` vía `deleteTransactionWithBalances`, balances y la cuenta `LIABILITY`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /api/credit-cards/:id/installment-plans`                                 | `CreateInstallmentPlanUseCase`   | Usado tanto desde **Transacción Rápida** (compra nueva en `N >= 2` cuotas con `firstStatementPeriod` para gracia de 0/30/60+ días y `interestAmountPerInstallment` o `totalInstallmentAmount`) como desde **"+ Cuotas preexistentes"** en Tab 2 (contra `CAPITAL`). Genera `purchase_transaction_id` por `totalCapital` (`originModule = 'CREDIT_CARD'`), distribuye redondeo en última cuota, guarda `interest_amount` sin asentarlo todavía (`A1`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `DELETE /api/credit-cards/:id/installment-plans/:planId`                       | `DeleteInstallmentPlanUseCase`   | **Eliminación limpia por error (`spec-00` §5):** borra físicamente `purchase_transaction_id`, cualquier `interest_transaction_id` ya asentado de sus cuotas y el plan en `SERIALIZABLE` (`BalanceUpdateService`), marcando `needs_review = true` en cualquier extracto cerrado afectado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST /api/credit-cards/:id/payments`                                          | `RecordCreditCardPaymentUseCase` | Valida cuenta origen líquida (`isCashOrBank = true`, `!isControlAccount`). Asienta `Dr Pasivo Tarjeta / Cr Cuenta Origen` con `originModule = 'MANUAL'` (conversión automática vía `SystemAccountService` si difiere la moneda).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /api/credit-cards/:id/refunds`                                           | `RecordCreditCardRefundUseCase`  | Valida contrapartida no líquida (`EXPENSE` o `INCOME`, `!isCashOrBank`, `!isControlAccount`). Asienta `Dr Pasivo Tarjeta / Cr Contrapartida` con `originModule = 'MANUAL'` (`touchesCash = false`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

---

## 6. Interfaz de Usuario (Fidelidad con Mockup y Decisiones UX)

1. **Listado (`/credit-cards` + redirect `/tarjetas`):**
   - Header: `Tarjetas de Crédito` + botones `Registrar compra` (navega a `/transactions/new?mode=quick&type=EXPENSE`) y `Nueva tarjeta`.
   - **Sin filtro por moneda.**
   - 3 `<KpiCard />`: `Deuda Total` (moneda base, hero gradient), `Línea Disponible` (moneda base + barra de uso `% usado`) y `Próximo Vencimiento` (fecha + contador real de extractos `Pendiente de cierre`).
   - Grilla de cards clickeables completas → navegan a `/credit-cards/[id]` (Tab 1). Badge de moneda junto al título; estado derivado inline junto a **`Extracto [Mes]`** (nunca en la esquina superior derecha). Pie con acciones (`stopPropagation`): CTA contextual + `Pagar` + enlace visual `Ver movimientos →`.
   - Sección colapsable `Tarjetas archivadas (N)` con opción `Reactivar` y enlace a historial en Libro Diario.
   - Empty state con CTA y loading skeletons (cero CLS).
2. **Modal `Nueva tarjeta`:**
   - Campos: `Nombre de la tarjeta`, `Moneda`, `Día aprox. de cierre`, `Día aprox. de vencimiento`, `Línea de crédito (opcional)` _(sin campo de tasa de interés)_.
   - Switch `Nueva (saldo 0)` vs `Ya la vengo usando`: muestra `Saldo actual / último cierre`, `Fecha de referencia`, **selector de 3 cuadritos con íconos** (`Ingresó a mi cuenta`, `Categoría de gasto`, `Ajuste contra Capital` [default]), sección dinámica `+ Agregar compra en cuotas` (Descripción, `Próxima cuota k de Total N`, `Capital por cuota`, `¿Tiene interés?` → 1 campo `Interés por cuota` o `Monto de cuota`), y preview vivo del asiento inicial.
3. **Ficha (`/credit-cards/[id]`):**
   - Header con breadcrumb `Volver a Tarjetas`, nombre, badge moneda, hint de días, y acciones únicas: `Pagar tarjeta`, CTA de cierre (`Cerrar extracto` / `Ajustar extracto`) y `⚙ Configurar tarjeta`.
   - 3 `<KpiCard />`: `Deuda Total`, `Línea Disponible`, `Próximo Vencimiento`.
   - 3 Tabs: `Movimientos y Extractos`, `Compras en Cuotas (N)` y `Planificación de Pagos` _(Tab 3 habilitado/completado en Sub-Spec 03; en Sub-Spec 01 puede ocultarse o mostrar placeholder limpio según preferencia de despliegue)_.
   - **Tab 1 (`Movimientos y Extractos`):** selector de ciclo con estado inline (`Octubre 2026 (25/09 – 24/10) · Pendiente`), **barra compacta del extracto** con botón `Ver desglose ▾` (colapsado por defecto, despliega las líneas con **`(-) Pagos realizados`** estrictamente separado de **`(-) Reintegros y devoluciones`** + nota honesta de intereses `A1` aún no asentados), y tabla responsive de movimientos (desktop tabla / mobile cards) con filtros (`Todos`, `Compras`, `Cuotas`, `Pagos`, `Reintegros`, `Cargos banco`) y botones `+ Reintegro / devolución` + `+ Nueva compra`.
     - Las cuotas con interés muestran su línea de capital (`Cuota k/N`) y su línea de interés (`Interés cuota k/N`) directamente dentro de la tabla de movimientos (sin sección separada).
   - **Tab 2 (`Compras en Cuotas`):** tarjetas de planes activos con progreso, cronograma desplegable, botones `+ Cuotas preexistentes`, `+ Compra en cuotas` y `Eliminar` (limpio por error).
4. **Integración en `QuickTransactionForm.tsx` (`/transactions/new`):**
   - Cuando el tipo es `Gasto` y el medio de pago elegido es una tarjeta (`controlType === 'CREDIT_CARD'`): mostrar panel dinámico con:
     - `Cantidad de pagos`: `En 1 pago` o `2, 3, 6, 12, 18, 24` (o input libre `>= 2`).
     - Si `N > 1`: `Primera cuota en` (extracto actual, próximo +30d, +60d, etc.) y toggle `Sin interés (0%)` vs `Con interés` → 1 selector de modo (`Ingresar monto de cuota` que deriva `interés = cuota − capital/N`, o `Ingresar interés por cuota`), más selector opcional de categoría de interés (default `"Intereses y Cargos Financieros"`).
     - Al enviar `N === 1`: usa `POST /api/transactions` normal (`originModule = 'MANUAL'`).
     - Al enviar `N > 1`: usa `POST /api/credit-cards/:id/installment-plans` (`originModule = 'CREDIT_CARD'`).

---

## 7. Tests Obligatorios y Criterios de Aceptación

1. **Unit tests de dominio (`@sistema-contable/shared` + `backend/src/domain/credit-cards/`):**
   - 100% cobertura en `computeCreditCardStatementFinancials`: comprobar separación estricta `Pagos realizados` vs `Reintegros y devoluciones` (un reintegro jamás reduce `Saldo financiado`), encadenamiento entre ciclos, saldo a favor negativo, ventanas inclusivas de día de cierre, derivación de los 6 estados y `getAccountCapabilities`.
2. **Integration/Use-Case tests (Backend):**
   - Alta `NEW` y `EXISTING` (con saldo inicial + 2 planes vigentes, verificando `Deuda total === Balance General` y auto-cierre si la fecha de referencia ya venció al corte).
   - Compra 1 pago (`MANUAL`), compra N cuotas con gracia y con interés `A1` (`CREDIT_CARD`, verificando que el interés NO se asienta el día de la compra), pago (`touchesCash = true`), reintegro (`touchesCash = false`), eliminación limpia de plan, archivo (bloqueado con deuda > 0 o cuotas futuras, exitoso en 0), reactivación y eliminación limpia de tarjeta.
   - `transaction-guards.spec.ts`: permitir asientos manuales en `CREDIT_CARD`, mantener bloqueo en `LOAN`/`RECEIVABLE`/`PAYABLE`, y bloquear mutación desde Diario de asientos `originModule = 'CREDIT_CARD'`.
3. **Frontend tests:** `AccountPickerSheet`, `BudgetAccountModal`, `QuickTransactionForm` (1 pago vs N cuotas con modo cuota/interés), y vistas de Tarjetas.
4. **Quality Gates:** `npm run shared:build && npm run validate && npm run format:check` en verde.
