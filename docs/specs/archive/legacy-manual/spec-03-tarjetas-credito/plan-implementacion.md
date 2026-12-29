# Plan Maestro de Implementación — Spec 03 Completa: Tarjetas de Crédito (Fases 0 a 4 + Testing E2E en Browser)

## Goal Description

Implementar **de principio a fin la especificación completa Spec 03** ([`00-spec-padre.md`](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/docs/specs/spec-03-tarjetas-credito/00-spec-padre.md)) abarcando las 3 Sub-Specs incrementales ([`01`](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/docs/specs/spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md), [`02`](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/docs/specs/spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) y [`03`](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/docs/specs/spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md)) y el mockup oficial sincronizado ([`tarjetas-credito-mock.html`](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/docs/mocks/tarjetas-credito-mock.html)), con **quality gates en verde al final de cada fase** y **verificación exhaustiva en navegador real sobre todos los flujos posibles** en Fase 4.

El plan entrega:

- **Contrato `account.capabilities`** transversal en `@sistema-contable/shared`, Backend y Frontend (`CREDIT_CARD` operable en Transacción Rápida/Diario pero protegida en Cuentas, Ajustes y Presupuestos Q4).
- **Motor contable de cuenta corriente continua** derivada del Libro Diario (`6` tablas nuevas, sin columna `status` estática en extractos, sin `credit_card_statement_payments`, y con separación estricta **Pagos realizados `touchesCash = true`** vs. **Reintegros y devoluciones `touchesCash = false`**).
- **Operación diaria y mensual completa:** alta `Nueva` / `Ya la vengo usando` (selector 3 cuadritos + planes vigentes), _Transacción Rápida_ (1 pago y N cuotas con gracia e interés `A1` unificado), página dedicada de cierre/re-edición (`/credit-cards/[id]/statements/[period]`), `Pasar al próximo` en compras/reintegros/pagos, `needs_review` retroactivo desde Diario, ausencia prolongada (`Cerrar último extracto` / `Cerrado al día`, `Cerrar mes a mes`), y **Decaimiento** / **Anulación** de planes en cuotas (reversibles limpiamente).
- **Planificación de Pagos (12 meses) + Rolling Forecast + Puente Q4:** `Uso Previsto (+)` y `Pagos Planeados (-)` sin tasa rotativa artificial, `CreditCardCashFlowAdapter` con anti-doble-conteo en `ACTUAL` y absorción automática de presupuesto Q2/Q3 en `CashFlowStatementForecastUseCase`.

---

## User Review Required

> [!IMPORTANT]
> **Estrategia en 5 Fases con Quality Gates obligatorios:** Cada fase deja el monorepo 100% compilado y en verde (`npm run shared:build && npm run validate && npm run format:check`) antes de pasar a la siguiente, reduciendo riesgo de regresiones y manteniendo migraciones limpias e incrementales (`1786600000000`, `1786700000000`, `1786800000000` — dejando libre `1786500000000` reservado por `spec-02b`).

> [!IMPORTANT]
> **Entorno para Testing en Browser (Fase 4):** Para ejecutar las pruebas E2E en navegador real necesitamos PostgreSQL, Backend y Frontend activos localmente (vía `docker compose up -d db` + procesos locales o stack Docker en puertos libres si ya tenés otra instancia corriendo en `3000/3001/5432`). No ejecutaremos `db:drop` ni `db:reset` sobre ninguna BD con datos tuyos; usaremos `migration:run` preservando datos existentes y un usuario de prueba aislado creado en runtime (o el de seed si la BD está vacía).

---

## Arquitectura General y Orden de Fases

```mermaid
flowchart TB
    F0["Fase 0: Setup Worktree<br/>npm install + shared:build + baseline"] --> F1
    F1["Fase 1 (Sub-Spec 01): Core Tarjetas<br/>account.capabilities + 4 tablas (17866) + motor continuo + QuickTx + /credit-cards"] --> G1{"Gate 1<br/>validate + format"}
    G1 --> F2["Fase 2 (Sub-Spec 02): Cierre, Catch-up y Cuotas Avanzadas<br/>overrides (17867) + /statements/:period + needs_review + Decaimiento/Anulación"] --> G2{"Gate 2<br/>validate + format"}
    G2 --> F3["Fase 3 (Sub-Spec 03): Planificación 12m, Forecast y Q4<br/>payment_plans (17868) + CreditCardCashFlowAdapter + absorción Q2 + Puente Q4"] --> G3{"Gate 3<br/>validate + format"}
    G3 --> F4["Fase 4: E2E Real en Browser + Build Completo<br/>12 Suites de flujos (Desktop + Mobile + Dark Mode) + walkthrough.md"]
```

---

## Proposed Changes

---

### Fase 0 — Preparación del Entorno y Línea Base

1. Instalar dependencias en el worktree siguiendo `.agents/skills/contawave-deployment/SKILL.md`:
   - `npm install --legacy-peer-deps`
   - `npm run shared:build`
2. Verificar línea base limpia (`npm run type-check`) antes de tocar código.

---

### Fase 1 (Sub-Spec 01) — Core de Tarjetas, `account.capabilities`, Consumos (1 Pago y Cuotas A1), Pagos y Reintegros

#### 1.1 `@sistema-contable/shared`

- #### [NEW] [account-policies.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/shared/src/account-policies.ts)
  - `AccountCapabilities` (`allowManualEntry`, `allowManualBudget`, `allowManualBalanceAdjustment`, `allowDirectManagement`) y función pura `getAccountCapabilities(account)`:
    - `controlType === 'CREDIT_CARD'` activa → `{ allowManualEntry: true, allowManualBudget: false, allowManualBalanceAdjustment: false, allowDirectManagement: false }`.
    - `LOAN` / `RECEIVABLE` / `PAYABLE` / `NET_INCOME` → todas `false`.
    - `CAPITAL` / `RETAINED_EARNINGS` → solo `allowManualEntry: true`.
    - Cuentas normales activas → `allowManualEntry: true`, `allowManualBudget: !isCashOrBank && type !== 'EQUITY'`, `allowManualBalanceAdjustment: true`, `allowDirectManagement: true`.
- #### [NEW] [credit-cards.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/shared/src/credit-cards.ts)
  - Todos los enums, esquemas Zod y DTOs de Fase 1 (`CreateCreditCardRequestSchema`, `UpdateCreditCardRequestSchema`, `CreateCreditCardInstallmentPlanRequestSchema`, `RecordCreditCardPaymentRequestSchema`, `RecordCreditCardRefundRequestSchema`, `CreditCardsListResponse`, `CreditCardDetailResponse`, etc.).
  - **Motor puro compartido (100% determinista):**
    - `clampDayToMonth`, `computeCycleDatesForPeriod`, `buildCreditCardCycleWindows` (materialización perezosa desde `openingDate` o transacción más antigua con ventanas contiguas inclusivas `(closing_date(P-1), closing_date(P)]`).
    - `deriveCreditCardStatementStatus` (`OPEN`, `INACTIVE`, `PENDING_CLOSE`, `CLOSED`, `CLOSED_BY_CATCHUP`, `NEEDS_REVIEW` — cero columna `status` persistida).
    - `computeCreditCardStatementChain`: ecuación de 8 líneas en **moneda nativa**, separando estrictamente `paymentsRealized` (`PAYMENT`, `touchesCash = true`) de `refundsAndCredits` (`REFUND`, `touchesCash = false`), validando `financedBalance = prevBalance + paymentsRealized`, `purchasesGross`, `totalStatement`, `futureInstallments`, `totalDebt`, `forecastPayable = max(0, totalStatement)` y `unpostedInstallmentInterest`.
    - `computeCreditCardsPortfolioKpis`: consolidación multi-moneda a moneda base vía `rateToBase` (incluyendo total real de extractos `PENDING_CLOSE` en cartera).
- #### [MODIFY] [index.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/shared/src/index.ts)
  - Re-exportar `account-policies.ts` y `credit-cards.ts`.

#### 1.2 Backend — Persistencia, Migración #1 y Limpieza Transversal

- #### [NEW] Entidades TypeORM en `backend/src/infrastructure/database/entities/`
  - `credit-card.entity.ts` (`credit_cards`)
  - `credit-card-statement.entity.ts` (`credit_card_statements`, sin columna `status`)
  - `credit-card-installment-plan.entity.ts` (`credit_card_installment_plans`, incluyendo columnas nullable de terminación preparadas para Fase 2)
  - `credit-card-installment.entity.ts` (`credit_card_installments`, campo unificado `interest_amount`, `absorbed_by_catchup`, `status`)
- #### [NEW] [1786600000000-AddCreditCardsCoreTables.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/migrations/1786600000000-AddCreditCardsCoreTables.ts)
  - Migración reversible `up()` / `down()` con FKs, `UNIQUE`, `CHECK` e índices.
- #### [MODIFY] [database.module.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/database.module.ts), [run-seeder.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/seeds/run-seeder.ts), [delete-account.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/danger-zone/delete-account.use-case.ts), [factory-reset.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/danger-zone/factory-reset.use-case.ts)
  - Registrar las 4 entidades y agregarlas en orden FK seguro al `TRUNCATE` y a las rutinas de borrado/reset de usuario.

#### 1.3 Backend — Capacidades de Cuenta y Guards de Ledger

- #### [MODIFY] [transaction-guards.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/ledger/transaction-guards.ts)
  - `assertAccountOperableForManualEntry`: delegar a `getAccountCapabilities(account).allowManualEntry` (permite `CREDIT_CARD` activa; mantiene bloqueo en `LOAN`/`RECEIVABLE`/`PAYABLE`/`NET_INCOME`).
  - `assertTransactionMutationAllowed`: agregar verificación defensiva contra transacciones estructurales de tarjetas (`opening_transaction_id`, `purchase_transaction_id`, `interest_transaction_id`, `closing_charges_transaction_id`, `balance_adjustment_transaction_id`, `decay_fee_transaction_id`, `refund_transaction_id`).
- #### [MODIFY] [get-accounts-summary.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/accounts/get-accounts-summary.use-case.ts), [account.controller.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/controllers/account.controller.ts), [update-account.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/accounts/update-account.use-case.ts), [delete-account.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/accounts/delete-account.use-case.ts), [adjust-account-balance.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/accounts/adjust-account-balance.use-case.ts)
  - Exponer `capabilities` y `linkedCreditCardId` en `GET /api/accounts` y `GET /api/accounts/summary`; exigir `capabilities.allowDirectManagement` / `allowManualBalanceAdjustment` en mutaciones directas.

#### 1.4 Backend — Bounded Context `credit-cards` (Fase 1)

- #### [NEW] `backend/src/domain/credit-cards/credit-card-calculator.ts` y `backend/src/application/credit-cards/credit-card-mapper.ts`
  - Clasificación de asientos del ledger (`PAYMENT` si toca cuenta `isCashOrBank`, `REFUND` si es `DEBIT` sin caja, `PURCHASE` si es `CREDIT`, excluyendo asientos estructurales inyectados por el motor) y mapeo a DTOs.
- #### [NEW] 9 Casos de Uso `SERIALIZABLE` en `backend/src/application/credit-cards/`
  - `create-credit-card.use-case.ts` (`NEW` y `EXISTING`: auto-crea pasivo `CREDIT_CARD`, 1 asiento de apertura + 1 `purchase_transaction_id` independiente por cada plan vigente, auto-cierre del ciclo inicial si `today > closingDate`).
  - `get-credit-cards.use-case.ts` (`list` y `getById`).
  - `update-credit-card.use-case.ts` (sincroniza nombre en cuenta `LIABILITY`, días aprox. solo para ciclos futuros no cerrados, `creditLimit`).
  - `toggle-archive-credit-card.use-case.ts` (`archive` exigiendo `totalDebt === 0` y `0` cuotas futuras + `reactivate`).
  - `delete-credit-card.use-case.ts` (eliminación limpia solo sin movimientos/cierres adicionales).
  - `create-installment-plan.use-case.ts` (compras en `N >= 2` cuotas con gracia e interés unificado `A1` — por monto de cuota fija o interés directo — y `+ Cuotas preexistentes` contra `CAPITAL`).
  - `delete-installment-plan.use-case.ts` (eliminación limpia por error borrando asientos + marcando `needs_review` si afectó un cierre).
  - `record-credit-card-payment.use-case.ts` (`originModule: 'MANUAL'`, `touchesCash = true`, conversión cross-currency vía `SystemAccountService`).
  - `record-credit-card-refund.use-case.ts` (`originModule: 'MANUAL'`, `touchesCash = false`, contrapartida `EXPENSE`/`INCOME`).
- #### [NEW] `credit-card.controller.ts`, `credit-cards.module.ts` y #### [MODIFY] [app.module.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/app.module.ts)

#### 1.5 Frontend — Integración Core y Pantallas `/credit-cards` y `/credit-cards/[id]`

- #### [MODIFY] [account.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/types/account.ts), [api.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/services/api.ts), [navigation.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/config/navigation.ts)
- #### [MODIFY] [AccountPickerSheet.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/transactions/AccountPickerSheet.tsx), [AccountsList.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/AccountsList.tsx), [AdjustBalanceModal.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/AdjustBalanceModal.tsx), [BudgetAccountModal.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/budgets/BudgetAccountModal.tsx)
- #### [MODIFY] [QuickTransactionForm.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/transactions/QuickTransactionForm.tsx), [app/transactions/new/page.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/app/transactions/new/page.tsx)
  - Panel dinámico de cuotas (`1 pago` vs `2..N cuotas`, primera cuota/gracia, toggle `Sin interés / Con interés`, modo `Monto de cuota fija` / `Interés por cuota`, preview contable) y redirección `originHref` para `CREDIT_CARD`.
- #### [NEW] Componentes en `frontend/src/components/credit-cards/`
  - `credit-card-ui.ts`, `CreditCardOriginTiles.tsx` (3 cuadritos con íconos), `NewCreditCardModal.tsx`, `CreditCardConfigModal.tsx`, `RecordCardPaymentModal.tsx`, `RecordCardRefundModal.tsx`, `PreexistingInstallmentModal.tsx`, `StatementCompactBar.tsx` (desglose expandible con `Pagos realizados` separado de `Reintegros y devoluciones`), `StatementMovementsList.tsx`, `InstallmentPlansTab.tsx`.
- #### [NEW] Rutas App Router
  - `frontend/src/app/credit-cards/page.tsx` (+ redirect `frontend/src/app/tarjetas/page.tsx`)
  - `frontend/src/app/credit-cards/[id]/page.tsx` (+ redirect `frontend/src/app/tarjetas/[id]/page.tsx`)

**Quality Gate Fase 1:** Tests unitarios/use-case (`credit-cards.spec.ts`, `transaction-guards.spec.ts`, `accounts/*.spec.ts`, `danger-zone/*.spec.ts`) + tests frontend (`AccountPickerSheet`, `AccountsList`, `BudgetAccountModal`, `CreditCardsUI.test.tsx`) + `npm run shared:build && npm run validate && npm run format:check`. Marcar Sub-Spec 01 `[x]` en `00-spec-padre.md`.

---

### Fase 2 (Sub-Spec 02) — Cierre/Re-edición de Extractos, `Pasar al próximo`, `needs_review`, Ausencia Prolongada (`Catch-up`) y Cuotas Avanzadas

#### 2.1 `@sistema-contable/shared`

- #### [MODIFY] [credit-cards.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/shared/src/credit-cards.ts)
  - Schemas Zod y DTOs: `SetTransactionCycleOverrideRequestSchema`, `CloseOrAdjustStatementRequestSchema` (fechas, `nextClosingDate`/`nextDueDate`, `minimumPayment`, `closingCharges[]` dinámicos, `installmentInterestOverrides[]`, `balanceAdjustment`, `catchUpOlderPending`), `DecayInstallmentPlanRequestSchema`, `RefundInstallmentPlanRequestSchema`, `StatementCloseDetailResponse`.
  - Extender `computeCreditCardStatementChain` para soportar `cycleOverridesMap` (movimientos desplazados sin cambiar `accounting_date`), inyección de capital acelerado por decaimiento (`DECAYED`) y crédito facturado por anulación (`REFUNDED`, estrictamente en `Reintegros y devoluciones`, nunca en `Pagos realizados`).

#### 2.2 Backend — Migración #2, Trigger `needs_review` y Casos de Uso de Fase 2

- #### [NEW] [credit-card-transaction-cycle-override.entity.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/entities/credit-card-transaction-cycle-override.entity.ts)
- #### [NEW] [1786700000000-AddCreditCardCycleOverrides.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/migrations/1786700000000-AddCreditCardCycleOverrides.ts)
  - Tabla `credit_card_transaction_cycle_overrides (id, credit_card_id, transaction_id UNIQUE, target_statement_period, created_at)` + actualización de `DatabaseModule`, `run-seeder.ts`, `DeleteUserAccountUseCase`, `FactoryResetUseCase`.
- #### [NEW] `backend/src/application/ledger/credit-card-review-trigger.ts` + #### [MODIFY] `create-transaction.use-case.ts`, `update-transaction.use-case.ts`, `delete-transaction.use-case.ts`
  - Helper sin dependencia circular sobre `EntityManager`: cuando una operación manual (`MANUAL`) crea, edita o elimina una transacción cuya cuenta anterior o nueva tiene `controlType === 'CREDIT_CARD'`, determina el ciclo afectado (respetando override si existe) y si ese extracto tiene `closed_at IS NOT NULL`, marca `needs_review = true` sin bloquear la operación.
- #### [NEW] Casos de Uso en `backend/src/application/credit-cards/`
  - `set-transaction-cycle-override.use-case.ts` (`PUT /api/credit-cards/:id/transactions/:txId/cycle-override`): permite `Pasar al próximo` y revertir en compras, reintegros y pagos de borde.
  - `close-or-adjust-statement.use-case.ts` (`POST /api/credit-cards/:id/statements/:period/close`): atómico en `SERIALIZABLE`:
    1. Materializa/actualiza fechas + `nextClosingDate`/`nextDueDate` (propagando a $P+1$ si no está cerrado) + `minimumPayment`.
    2. Aplica `installmentInterestOverrides` y genera/reemplaza limpiamente asientos `A1` del ciclo $P$.
    3. Genera/reemplaza limpiamente el asiento compuesto de `closingCharges` dinámicos (`postMultiEntry`).
    4. Si `catchUpOlderPending === true` y hay $K$ períodos anteriores `PENDING_CLOSE`:
       - Con `balanceAdjustment.bankTotal`: marca cuotas `A1` saltadas como `absorbed_by_catchup = true`.
       - Sin `balanceAdjustment`: asienta intereses `A1` saltados en la fecha de cierre estimada de cada mes saltado.
       - Marca los $K$ períodos anteriores como `closed_at = now`, `closed_by_catchup = true`, `needs_review = false`.
    5. Si hay `balanceAdjustment` con `delta != 0`: reemplaza/emite 1 único asiento contra la contrapartida del selector de 3 cuadritos (`CASH_TRANSFER` / `CATEGORY` / `CAPITAL_ADJUSTMENT`).
    6. Cierra $P$ (`closed_at = now`, `closed_by_catchup = false`, `needs_review = false`, `last_closed_total`) y, si fue re-edición con cambio de total, propaga `needs_review = true` a extractos cerrados posteriores.
  - `decay-installment-plan.use-case.ts` (`POST /api/credit-cards/:id/installment-plans/:planId/decay`): acelera capital futuro al ciclo de `decayDate` (sin duplicar pasivo), descarta intereses futuros, asienta comisión opcional y guarda `termination_snapshot_json`.
  - `refund-installment-plan.use-case.ts` (`POST /api/credit-cards/:id/installment-plans/:planId/refund`): asienta `Dr Pasivo (100% total_capital) / Cr Contrapartida` (`touchesCash = false`), cancela cuotas futuras y registra `refunded_billed_capital` para acreditar en extracto solo lo facturado + `termination_snapshot_json`.
  - `undo-installment-plan-termination.use-case.ts` (`POST /api/credit-cards/:id/installment-plans/:planId/undo-termination`): rollback limpio en `SERIALIZABLE` (borra asiento de comisión/devolución vía `deleteTransactionWithBalances` y restaura cuotas `SCHEDULED`).
- #### [MODIFY] `credit-card.controller.ts` y `credit-cards.module.ts`

#### 2.3 Frontend — Página Dedicada de Cierre y Acciones Avanzadas de Cuotas

- #### [NEW] `frontend/src/app/credit-cards/[id]/statements/[period]/page.tsx` (+ alias `frontend/src/app/tarjetas/[id]/extractos/[period]/page.tsx`)
  - Página única para cierre normal, re-edición (`Ajustar extracto`), `Revisar extracto`, `Cerrar último extracto` (`Cerrar y poner al día (N)`) y `Cerrar mes a mes` (`X de N`, `Cerrar y seguir con [Siguiente] →`, `Cerrar y salir`, `Saltar a [Último] →`).
  - Paso 1 (Fechas + Próx. cierre + Resumen en vivo 8 líneas), Paso 2 (buscador, `+ Agregar movimiento faltante`, edición inline de montos e intereses `A1`, `Pasar al próximo` / `Devolver aquí`), Paso 3 (cargos dinámicos estilo _Préstamos_ + pago mínimo), Paso 4 (`Ajuste de saldo (opcional)` colapsado por defecto con selector 3 cuadritos y preview del asiento), y sticky bar con `Ctrl+Enter`.
- #### [NEW] `DecayInstallmentModal.tsx` y `RefundInstallmentModal.tsx` en `frontend/src/components/credit-cards/`
- #### [MODIFY] Listado, Ficha, `CreditCardConfigModal.tsx`, `InstallmentPlansTab.tsx`, `api.ts`
  - Banners multi-pendiente (`>= 2` pendientes → `Cerrar último extracto` + `Cerrar mes a mes`), badge `Revisar cambios` + banner no bloqueante, acceso `Ajustar saldo al último extracto →` en Config, y botones `Devolución / Anulación`, `Decaimiento` y `Deshacer` en Tab 2.

**Quality Gate Fase 2:** Ampliar `credit-cards.spec.ts` (cierre, re-edición, `needs_review` desde `Update/DeleteTransactionUseCase`, `Pasar al próximo` en compra/reintegro/pago, catch-up con y sin ajuste `A1`, decaimiento + deshacer, anulación 100% capital / extracto facturado + deshacer) + tests frontend de `/statements/[period]` y modales + `npm run shared:build && npm run validate && npm run format:check`. Marcar Sub-Spec 02 `[x]` en `00-spec-padre.md`.

---

### Fase 3 (Sub-Spec 03) — Planificación de Pagos (12 Meses), `CreditCardCashFlowAdapter`, Absorción Q2 en Rolling Forecast y Puente UX Q4

#### 3.1 `@sistema-contable/shared`

- #### [MODIFY] [credit-cards.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/shared/src/credit-cards.ts)
  - `UpsertCreditCardPaymentPlanRequestSchema`, `CreditCardPaymentPlanResponse`, `CreditCardPaymentPlanRowDto`, `CreditCardPaymentPlanWarningDto`.
  - Motor puro **`computeCreditCardPaymentPlan`** (12 meses consecutivos, **sin tasa rotativa artificial**):
    - Modo Totalero automático (`plannedPayment == null` → paga `100%` de `debtOfMonth`).
    - Anti-doble-conteo en mes `ACTUAL`: descuenta `paidAfterClosing` (`touchesCash = true`), manteniendo el remanente impago aunque `today > dueDate` hasta el próximo cierre si no hubo override manual.
    - Tope mensual de `Uso Previsto (+)` en mes `ACTUAL`: `effectivePlannedUsage = max(0, plannedUsage - realCardPurchasesInMonth)`.
    - Alertas suaves: `EXCEEDS_CREDIT_LIMIT`, `BELOW_MINIMUM_PAYMENT`, `USAGE_EXCEEDS_Q2_BUDGET`.

#### 3.2 Backend — Migración #3, Payment Plans, `CreditCardCashFlowAdapter` y Absorción Q2

- #### [NEW] [credit-card-payment-plan.entity.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/entities/credit-card-payment-plan.entity.ts)
- #### [NEW] [1786800000000-AddCreditCardPaymentPlans.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/database/migrations/1786800000000-AddCreditCardPaymentPlans.ts)
  - Tabla `credit_card_payment_plans (id, credit_card_id, due_period, planned_usage, planned_payment NULL, updated_at)` + `DatabaseModule`, `run-seeder.ts`, `DeleteUserAccountUseCase`, `FactoryResetUseCase`.
- #### [NEW] Casos de Uso y Adaptador en `backend/src/application/credit-cards/`
  - `get-credit-card-payment-plan.use-case.ts` (`GET /api/credit-cards/:id/payment-plan?months=12`).
  - `upsert-credit-card-payment-plan.use-case.ts` (`PUT /api/credit-cards/:id/payment-plan` — incluye `resetToTotalero`).
  - `credit-card-cash-flow.adapter.ts` (`implements CashFlowCommitmentSource`): emite `OUTFLOW` por `forecastOutflowNative * rateToBase` en `dueDate` y `INFLOW` por `effectivePlannedUsage * rateToBase` en `Pasivo Tarjeta` (siempre `>= 0`, saldo a favor truncado a `0`).
- #### [MODIFY] [cash-flow-statement.use-case.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/application/reports/cash-flow-statement.use-case.ts) y [reports.module.ts](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/backend/src/infrastructure/reports/reports.module.ts)
  - Inyectar `@Optional() creditCardCashFlowAdapter` en `CashFlowStatementForecastUseCase` e incluir sus ítems junto a compromisos y préstamos (**no** en `GetBudgetControlUseCase`).
  - Parche quirúrgico antes del `if (!touchesCash) continue;` en meses `ACTUAL`: toda compra con tarjeta (`CREDIT` a `controlType === 'CREDIT_CARD'`, excluyendo apertura/ajustes/cargos de cierre/decaimiento) absorbe `absorbedBudgetOutflowMap` en su contrapartida `EXPENSE`/`ASSET` (y reintegros `DEBIT` restan la absorción), manteniendo el `continue` para que `EjecutadoEnCaja` y `realCashNetFlow` no se alteren.
- #### [MODIFY] `credit-card.controller.ts` y `credit-cards.module.ts`

#### 3.3 Frontend — Tab 3 `Planificación de Pagos` y Puente UX Q4

- #### [NEW] [PaymentPlanningTab.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/credit-cards/PaymentPlanningTab.tsx)
  - Tabla de 12 meses (desktop) / cards apiladas (mobile, cero scroll horizontal), inputs de `Uso Previsto (+)` y `Pagos Planeados (-)` con guardado reactivo/debounced, alertas suaves no bloqueantes, botón `Resetear a Totalero (100%)` y footer con resumen de 12m.
- #### [MODIFY] `frontend/src/app/credit-cards/[id]/page.tsx` y `api.ts`: conectar Tab 3 real (soporte `?tab=planning` desde puente Q4 y cards cerradas).
- #### [MODIFY] [BudgetAccountModal.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/budgets/BudgetAccountModal.tsx), [BudgetMatrixGrid.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/budgets/BudgetMatrixGrid.tsx), [BudgetMobileView.tsx](file:///Users/alejandromendieta/.gemini/antigravity/worktrees/contawave/tarjetas_credito_mockup_html/frontend/src/components/budgets/BudgetMobileView.tsx)
  - Agregar el banner Puente UX oficial en Cuadrante 4 (_Deudas y Financiación_) y dentro de `BudgetAccountModal` cuando se abre Q4, navegando a `/credit-cards` (o directo a `Planificación de Pagos`).

**Quality Gate Fase 3:** Tests unitarios de `computeCreditCardPaymentPlan` + `CreditCardCashFlowAdapter` + tests de integración en `get-cash-flow.use-case.spec.ts` (absorción Q2, reintegro revierte absorción, pago parcial/adelantado anti-doble-conteo, vencimiento vencido impago, tope mensual `Uso Previsto`, multi-moneda) + tests frontend de `PaymentPlanningTab` y Puente Q4 + `npm run shared:build && npm run validate && npm run format:check`. Marcar Sub-Spec 03 `[x]` en `00-spec-padre.md`.

---

## Verification Plan (Fase 4 — Validación Completa y Testing Exhaustivo en Browser)

### 1. Automated Quality Gates & Build Completo

```bash
npm run shared:build
npm run validate
npm run format:check
npm run build
```

Y sobre la base de datos local de desarrollo (preservando datos existentes):

```bash
npm run migration:run --workspace=backend
```

### 2. Matriz de Testing E2E en Navegador Real (vía Subagente `browser`)

Levantaremos el stack completo local (PostgreSQL + Backend + Frontend en puertos libres si corresponde) y ejecutaremos **12 escenarios completos en navegador real** validando UI, respuestas de red (0 errores `4xx/5xx` no esperados, 0 errores de consola), cálculos contables y capturas de evidencia para `walkthrough.md`:

|   #    | Flujo E2E en Browser                                | Qué se verifica en pantalla y en contabilidad                                                                                                                                                                                                                                                                                                                                                                                      |
| :----: | :-------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**  | **Auth, Navegación y Alias**                        | Login/registro de usuario de prueba limpio → item `Tarjetas de Crédito` visible en Sidebar y drawer móvil → `/tarjetas` redirige a `/credit-cards` → Empty state renderizado con CTA.                                                                                                                                                                                                                                              |
| **2**  | **Alta Nueva, `Ya la vengo usando` y Multi-moneda** | Crear **Visa Itaú (PYG, Nueva)**, **Mastercard Ueno (PYG, Ya la vengo usando: saldo inicial + 1 compra en cuotas vigentes + selector 3 cuadritos)** y **Visa USD (USD, Nueva)** → sin filtro de moneda en `/credit-cards` → KPIs superiores consolidan todas las tarjetas a moneda base PYG → verificar en `/reports/balance-sheet` que `Deuda Total === Saldo Pasivo Tarjeta`.                                                    |
| **3**  | **Transacción Rápida: 1 Pago y N Cuotas (`A1`)**    | Desde `/transactions/new`: cargar 1 compra en `1 pago` (`Supermercado`), 1 compra en `6 cuotas sin interés`, y 1 compra en `12 cuotas con interés` (probando modo **Monto de cuota fija** + gracia +30d) → verificar que `Línea disponible` descuenta el capital total hoy, el interés NO aparece en Estado de Resultados todavía, y en Tab 1 + Tab 2 figuran los montos exactos.                                                  |
| **4**  | **Pagos vs. Reintegros (`touchesCash`)**            | En ficha `/credit-cards/[id]`: registrar 1 **Pago parcial** desde Banco (`touchesCash = true`) y 1 **Reintegro** (`touchesCash = false`) → expandir `Ver desglose` → confirmar que **solo** el pago reduce `Saldo financiado` y que el reintegro aparece separado en `(-) Reintegros y devoluciones` sin alterar el flujo de caja.                                                                                                 |
| **5**  | **Cierre de Extracto (`/statements/[period]`)**     | Abrir `Cerrar extracto`: ajustar fecha de cierre + próximo cierre, editar monto inline (cotización), usar `Pasar al próximo` y `Devolver aquí` en una compra y en un pago de borde, agregar movimiento faltante inline, editar interés `A1` inline, añadir 2 cargos dinámicos (`Intereses` + `Seguro`), confirmar cierre (`Cerrado`) → comprobar asiento compuesto en `/transactions` y cuadre exacto en `/reports/balance-sheet`. |
| **6**  | **Re-edición y `needs_review` Retroactivo**         | Editar una compra `MANUAL` del extracto cerrado desde `/transactions` → volver a la ficha y verificar badge `Revisar cambios` + banner no bloqueante → abrir `Revisar extracto` y guardar → vuelve a `Cerrado`. Intentar editar un asiento `CREDIT_CARD` (cuotas/cargos) desde `/transactions` → confirmar bloqueo y enlace directo a `/credit-cards/[id]`.                                                                        |
| **7**  | **Ausencia Prolongada (`Catch-up` y `Mes a mes`)**  | En tarjeta con múltiples meses pendientes (+ 1 mes vacío `Sin actividad` sin badge amarillo): probar `Cerrar mes a mes` (`1 de N`, `Cerrar y seguir`) y luego `Cerrar último extracto` con `Ajuste de saldo` (selector 3 cuadritos) → verificar `Cerrado al día` en meses intermedios y cuadre al guaraní con el monto del banco.                                                                                                  |
| **8**  | **Cuotas Avanzadas (Decaimiento y Anulación)**      | En Tab 2: cargar `+ Cuotas preexistentes`, ejecutar **Decaimiento** (con comisión opcional) → verificar aceleración en Tab 1 + **Deshacer** restaurando cuotas; ejecutar **Anulación / Devolución de compra en cuotas** → verificar en `/reports/balance-sheet` reducción del 100% del capital y en Tab 1 crédito solo por lo facturado bajo Reintegros → **Deshacer**; y probar **Eliminar plan** por error.                      |
| **9**  | **Planificación de Pagos (12 Meses)**               | En Tab 3: verificar tabla de 12 meses sin campo/toggle de tasa rotativa, cargar `Uso Previsto (+)` y `Pagos Planeados (-)` parciales, disparar alertas suaves (`Supera línea`, menor al mínimo, uso > egresos presupuestados), recargar página comprobando persistencia y probar `Resetear a Totalero (100%)`.                                                                                                                     |
| **10** | **Rolling Forecast y Puente UX Q4**                 | En `/budgets/matrix` (Q2 + Q4): verificar banner Puente UX Q4 y que `BudgetAccountModal` excluye tarjetas y enlaza a Planificación. En `/reports/cash-flow`: comprobar absorción del presupuesto Q2 por compra con tarjeta en mes `ACTUAL`, anti-doble-conteo tras pago parcial en `ACTUAL`, y proyección `INFLOW`/`OUTFLOW` de `Uso Previsto`/`Pagos Planeados` en meses `PROYECTADO`.                                            |
| **11** | **Ciclo de Vida y Plan de Cuentas (`/accounts`)**   | En `/accounts`: comprobar que cuentas `CREDIT_CARD` bloquean edición/ajuste directo y enlazan a `/credit-cards/[id]`. En Configurar tarjeta: comprobar bloqueo de archivo con deuda > 0 → saldar a 0 → **Archivar** → ver en `Tarjetas archivadas` → **Reactivar**; y crear tarjeta sin movimientos → **Eliminar físicamente**.                                                                                                    |
| **12** | **Responsive Mobile (`375×812`) y Dark Mode**       | Recorrer `/credit-cards`, `/credit-cards/[id]` (Tabs 1–3) y `/credit-cards/[id]/statements/[period]` en móvil (`375px`) y Dark Mode verificando cero scroll horizontal, cero clipping, touch targets `>= 44px` y contraste correcto de tokens semánticos.                                                                                                                                                                          |

### 3. Cierre y Walkthrough

Al completar las 4 fases y todas las pruebas automatizadas + browser:

- Actualizar `docs/specs/spec-03-tarjetas-credito/00-spec-padre.md` marcando Sub-Specs `01`, `02` y `03` como `[x] Completado`.
- Generar el artefacto `walkthrough.md` documentando cambios, resultados de `npm run validate` / `format:check` / `build` / migraciones, y capturas verificadas de los flujos en navegador.
