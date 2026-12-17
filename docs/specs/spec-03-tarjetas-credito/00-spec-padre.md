# Spec Padre 03: Tarjetas de Crédito — Arquitectura de Cuenta Corriente Continua, Cuotas, Cierre de Extractos y Planificación de Pagos

> **Estado:** Listo para ejecución secuencial por agente (Sub-Specs `01` → `03`)  
> **Mockup HTML oficial sincronizado:** [`docs/mocks/tarjetas-credito-mock.html`](../../mocks/tarjetas-credito-mock.html)  
> **Decisiones UX consolidadas:** [`docs/specs/spec-03-decisiones-mockup-y-ux.md`](../spec-03-decisiones-mockup-y-ux.md) _(fusionado aquí)_  
> **Arquitectura global:** [`docs/specs/spec-00-arquitectura-y-rolling-forecast.md`](../spec-00-arquitectura-y-rolling-forecast.md)

---

## 1. Propósito y Filosofía de Producto

En Paraguay y LatAm, las fechas de corte (_cierre_) y vencimiento bancarias cambian mes a mes (cierres por semana, feriados, procesamientos nocturnos) y es en el **Extracto (Statement)** donde nacen los cargos financieros reales (intereses, seguro de cancelación de deuda, mantenimiento, IVA).

Siguiendo [`spec-00`](../spec-00-arquitectura-y-rolling-forecast.md), ContaWave **no intenta adivinar fórmulas bancarias**:

- **Qué SÍ construye:** carga diaria sin fricción desde _Transacción Rápida_ (1 pago o N cuotas con gracia e interés opcional `A1`), extractos derivados directamente del Libro Diario como **cuenta corriente continua**, cierre mensual en 30 segundos (y puesta al día en 1 paso tras ausencias prolongadas), decaimiento/anulación de planes en cuotas, y planificación de pagos a 12 meses conectada al Rolling Forecast sin doble conteo.
- **Qué NO construye (Filtro Anti-Complejidad):** estimadores/simuladores de tasas rotativas futuras, devengamiento diario bancario, motores multi-moneda por transacción dentro de una misma tarjeta (`1 Tarjeta = 1 Moneda`), ni tablas redundantes de imputación de pagos por factura (`credit_card_statement_payments` queda oficialmente descartada).

---

## 2. Principios Contables e Invariantes Innegociables

### 2.1 Modelo de Cuenta Corriente Continua Derivado del Libro Diario

Cada tarjeta posee una cuenta de Pasivo dedicada (`accounts.type = 'LIABILITY'`, `is_control_account = true`, `control_type = 'CREDIT_CARD'`, `1 Tarjeta = 1 Moneda`). Los extractos se derivan directamente de los `journal_entries` de esa cuenta (en **moneda nativa `amount`** para el extracto, y en **moneda base `amount_base`** para reportes consolidados), agrupados en ventanas contiguas inclusivas del día de cierre:

$$\text{Ventana}(P) = \big(\text{closing\_date}(P-1),\; \text{closing\_date}(P)\big]$$

### 2.2 Separación Estricta: Pagos Realizados vs. Reintegros y Devoluciones

Todo débito (`DEBIT`) a la cuenta pasivo de la tarjeta se clasifica determinísticamente según si su transacción mueve efectivo (`touchesCash`, es decir, contrapartida con `is_cash_or_bank = true`):

| Tipo de crédito a la tarjeta          | Condición en Libro Diario                                                                        | Línea en el Extracto                                                 |         ¿Reduce `Saldo financiado`?         | ¿Impacta Flujo de Caja (`EjecutadoEnCaja`)? | ¿Descuenta vencimiento pendiente en Forecast? |
| :------------------------------------ | :----------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | :-----------------------------------------: | :-----------------------------------------: | :-------------------------------------------: |
| **Pago realizado** (`PAYMENT`)        | `DEBIT` Pasivo Tarjeta con contrapartida `is_cash_or_bank = true`                                | `(-) Pagos realizados`                                               |                   **Sí**                    |                   **Sí**                    |                    **Sí**                     |
| **Reintegro / Devolución** (`REFUND`) | `DEBIT` Pasivo Tarjeta con contrapartida `is_cash_or_bank = false` (`EXPENSE` / `INCOME` / etc.) | `(-) Reintegros y devoluciones` _(dentro de la actividad del ciclo)_ | **No** _(nunca suma como pago del usuario)_ |       **No** (`touchesCash = false`)        |                    **No**                     |

### 2.3 Ecuación del Extracto (Desglose de 8 Líneas) e Invariante de Oro

Para toda tarjeta $C$ y período $P$ (`YYYY-MM`), expresado en la moneda nativa de $C$:

1. $\text{Saldo cierre anterior}(P) = \text{Total del extracto}(P-1)$ _(o `0` antes del período de apertura)_
2. $\text{Pagos realizados}(P) = -\sum \text{DEBIT}(L_C, P \mid \text{touchesCash} = \text{true})$
3. $\text{Saldo financiado}(P) = \text{Saldo cierre anterior}(P) + \text{Pagos realizados}(P)$
4. $\text{Compras y cuotas netas}(P) = \sum \text{compras 1 pago}(P) + \sum \text{capital cuotas}(P) + \sum \text{capital acelerado por decaimiento}(P) - \sum \text{reintegros/devoluciones}(P) - \sum \text{crédito facturado por anulación de plan}(P)$
   - _Nota UI:_ Si existen reintegros o devoluciones en el ciclo, se visibilizan claramente sin mezclarlos jamás con `Pagos realizados`.
5. $\text{Cargos financieros}(P) = \sum \text{intereses A1 no absorbidos}(P) + \sum \text{cargos dinámicos del cierre}(P)$
6. _(Opcional, solo si hubo ajuste en el cierre)_ $\text{Ajuste de saldo}(P) = \Delta_{\text{ajuste}}(P)$
7. $\text{Total del extracto}(P) = \text{Saldo financiado}(P) + \text{Compras y cuotas netas}(P) + \text{Cargos financieros}(P) + \text{Ajuste de saldo}(P)$
8. $\text{Cuotas por vencer}(P) = \sum \{\text{principal\_amount de cuotas SCHEDULED con target\_statement\_period} > P\}$
9. $\text{Deuda total}(P) = \text{Total del extracto}(P) + \text{Cuotas por vencer}(P)$

> **Invariante de Oro (Armonía con Balance General):**  
> Al cerrar cualquier extracto (cuando todos los intereses `A1` hasta $P$ están asentados o marcados `absorbed_by_catchup = true`), se cumple al centavo/guaraní:
> $$\text{Deuda total}(P) \equiv \text{Saldo contable nativo de } L_C \text{ acumulado hasta } \text{closing\_date}(P)$$

**Comprobación por tipo de operación:**

- **Compra 1 pago (`+X`):** Ledger `+X` · Extracto `+X` · Futuras `0` → Deuda total `+X`.
- **Compra en $N$ cuotas (`+C` capital, Decisión A1):** Ledger `+C` hoy (`Dr Categoría / Cr Pasivo`) · Extracto `+(C/N)` · Futuras `+((N-1)C/N)` → Deuda total `+C`. El interés por cuota se asienta recién al cerrar cada extracto.
- **Pago real (`-P`):** Ledger `-P` (`Dr Pasivo / Cr Banco`) · Extracto `-P` (`Pagos realizados`) · Futuras `0` → Deuda total `-P`.
- **Reintegro simple (`-R`):** Ledger `-R` (`Dr Pasivo / Cr Gasto o Ingreso`) · Extracto `-R` (`Reintegros y devoluciones`) · Futuras `0` → Deuda total `-R`.
- **Decaimiento de plan (`F` capital futuro + comisión opcional `fee`):** Ledger `+fee` (el capital ya estaba en Pasivo) · Extracto `+F + fee` · Futuras `-F` → Deuda total `+fee`.
- **Anulación / Devolución de plan (`T = B + F`, con `B` ya facturado y `F` futuro):** Ledger `-T` (`Dr Pasivo T / Cr Categoría T`, liberando el 100% de la Línea Disponible) · Extracto `-B` (crédito solo por las cuotas ya facturadas) · Futuras `-F` (cuotas futuras canceladas) → Deuda total `-B - F = -T`.
- **Onboarding `Ya la vengo usando` (`initBal` + planes vigentes con capital vivo `V`):** Ledger `+(initBal + V)` en asientos independientes (1 de apertura corriente + 1 `purchase_transaction_id` por plan) · Extracto `+initBal` · Futuras `+V` → Deuda total `+(initBal + V)`.

### 2.4 Contrato `account.capabilities` y Ownership (`origin_module`)

Se introduce una función pura compartida en `@sistema-contable/shared` (`getAccountCapabilities(account)`) y expuesta en `GET /api/accounts` para Web y Mobile:

| Tipo de cuenta                                             | `allowManualEntry` |     `allowManualBudget`      | `allowManualBalanceAdjustment` | `allowDirectManagement` |
| :--------------------------------------------------------- | :----------------: | :--------------------------: | :----------------------------: | :---------------------: |
| Cuenta normal (Caja, Banco, Gasto, Ingreso, Pasivo simple) |       `true`       | `true` _(salvo Cash/Equity)_ |             `true`             |         `true`          |
| `CREDIT_CARD` (`isControlAccount = true`)                  |     **`true`**     |         **`false`**          |          **`false`**           |       **`false`**       |
| `LOAN` / `RECEIVABLE` / `PAYABLE`                          |      `false`       |           `false`            |            `false`             |         `false`         |
| `NET_INCOME` / `CAPITAL` / `RETAINED_EARNINGS`             | según `systemRole` |           `false`            |            `false`             |         `false`         |

**Clasificación de `origin_module` para transacciones que tocan la cuenta de Pasivo de una tarjeta:**

- **`origin_module = 'MANUAL'`:** Compras en 1 pago, pagos desde Caja/Banco y reintegros/devoluciones simples. Son editables y eliminables tanto desde _Transacciones / Libro Diario_ como desde la ficha/cierre de Tarjetas. Si se edita o elimina una transacción que cae en un extracto con `closed_at != NULL`, el backend recalcula balances en cascada y marca **`needs_review = true`** en ese extracto (sin bloquear al usuario).
- **`origin_module = 'CREDIT_CARD'` (+ `origin_entity_id = creditCardId`):** Compras en N cuotas (`purchase_transaction_id`), cargos de cierre, intereses `A1` de cuotas, saldo de apertura, ajustes de saldo de cierre, comisiones de decaimiento y anulaciones de planes en cuotas. En el Libro Diario son de solo lectura y muestran redirección al módulo **Tarjetas de Crédito** (respetando `spec-00` §5).

---

## 3. Estados Derivados del Extracto (Cero Columna `status` Estática)

`credit_card_statements` **NO persiste columna `status`**. El estado se deriva determinísticamente mediante un helper compartido en `@sistema-contable/shared` (`deriveCreditCardStatementStatus`):

| Estado derivado         | Condición                                                           | Badge UI                                                       | CTA principal                  |
| :---------------------- | :------------------------------------------------------------------ | :------------------------------------------------------------- | :----------------------------- |
| **`OPEN`**              | `today <= closingDate && closedAt == null`                          | **`En curso`**                                                 | `Cerrar extracto`              |
| **`INACTIVE`**          | `today > closingDate && closedAt == null && sin_saldo_ni_actividad` | **`Sin actividad`** _(neutro; no alerta ni suma a pendientes)_ | `Cerrar extracto` _(opcional)_ |
| **`PENDING_CLOSE`**     | `today > closingDate && closedAt == null && con_saldo_o_actividad`  | **`Pendiente de cierre`**                                      | `Cerrar extracto`              |
| **`CLOSED`**            | `closedAt != null && !closedByCatchup && !needsReview`              | **`Cerrado`**                                                  | `Ajustar extracto`             |
| **`CLOSED_BY_CATCHUP`** | `closedAt != null && closedByCatchup && !needsReview`               | **`Cerrado al día`** _(neutro)_                                | `Ajustar extracto`             |
| **`NEEDS_REVIEW`**      | `closedAt != null && needsReview`                                   | **`Revisar cambios`**                                          | `Revisar extracto`             |

---

## 4. Modelo de Datos Relacional Consolidado (6 Tablas)

```mermaid
erDiagram
    USERS ||--o{ CREDIT_CARDS : "tarjetas"
    ACCOUNTS ||--|| CREDIT_CARDS : "liability_account_id (UNIQUE)"
    CREDIT_CARDS ||--o{ CREDIT_CARD_STATEMENTS : "extractos (materialización perezosa)"
    CREDIT_CARDS ||--o{ CREDIT_CARD_INSTALLMENT_PLANS : "compras en N cuotas"
    CREDIT_CARD_INSTALLMENT_PLANS ||--|{ CREDIT_CARD_INSTALLMENTS : "cuotas individuales"
    CREDIT_CARDS ||--o{ CREDIT_CARD_TRANSACTION_CYCLE_OVERRIDES : "movimientos de borde"
    CREDIT_CARDS ||--o{ CREDIT_CARD_PAYMENT_PLANS : "planificación 12 meses"
```

1. **`credit_cards`** _(Sub-Spec 01)_: `id`, `user_id`, `name`, `currency_id`, `liability_account_id (UNIQUE)`, `default_closing_day (1..31)`, `default_due_day (1..31)`, `credit_limit (NULL)`, `opening_date`, `opening_transaction_id (NULL)`, `status ('ACTIVE' | 'INACTIVE')`, timestamps.
2. **`credit_card_statements`** _(Sub-Spec 01)_: `id`, `credit_card_id`, `statement_period (YYYY-MM, UNIQUE con credit_card_id)`, `closing_date`, `due_date`, `next_closing_date (NULL)`, `next_due_date (NULL)`, `minimum_payment (NULL)`, `closing_charges_json (JSONB)`, `closing_charges_transaction_id (NULL)`, `balance_adjustment_meta_json (JSONB NULL)`, `balance_adjustment_transaction_id (NULL)`, `closed_at (TIMESTAMPTZ NULL)`, `closed_by_catchup (BOOLEAN default false)`, `needs_review (BOOLEAN default false)`, `last_closed_total (NUMERIC NULL)`.
3. **`credit_card_installment_plans`** _(Sub-Spec 01, campos de terminación en 01/02)_: `id`, `credit_card_id`, `purchase_transaction_id (UNIQUE)`, `description`, `category_account_id`, `interest_expense_account_id (NULL)`, `purchase_date`, `total_capital`, `start_installment_number (default 1)`, `installments_count (>= 2)`, `with_interest`, `is_preexisting`, `status ('ACTIVE' | 'DECAYED' | 'REFUNDED')`, `terminated_at_date (NULL)`, `terminated_statement_period (NULL)`, `accelerated_capital_amount (NULL)`, `refunded_billed_capital (NULL)`, `decay_fee_transaction_id (NULL)`, `refund_transaction_id (NULL)`, `termination_snapshot_json (JSONB NULL)`.
4. **`credit_card_installments`** _(Sub-Spec 01)_: `id`, `plan_id`, `installment_number`, `target_statement_period (YYYY-MM)`, `principal_amount`, `interest_amount (default 0)`, `interest_transaction_id (NULL)`, `absorbed_by_catchup (BOOLEAN default false)`, `status ('SCHEDULED' | 'ACCELERATED' | 'CANCELLED')`.
5. **`credit_card_transaction_cycle_overrides`** _(Sub-Spec 02)_: `id`, `credit_card_id`, `transaction_id (UNIQUE)`, `target_statement_period (YYYY-MM)`, `created_at`.
6. **`credit_card_payment_plans`** _(Sub-Spec 03)_: `id`, `credit_card_id`, `due_period (YYYY-MM, UNIQUE con credit_card_id)`, `planned_usage (default 0)`, `planned_payment (NULL = totalero 100%)`, `updated_at`.

---

## 5. Terminología Oficial UI, Rutas y Navegación

- **Terminología obligatoria:**
  - `Línea disponible` _(nunca "Cupo disponible")_,
  - `Línea de crédito (opcional)` _(nunca "Límite de crédito")_,
  - `Estado / Línea` _(nunca "Estado / Cupo")_,
  - `Cerrar extracto` / `Pendiente de cierre` / `Cerrado` / `Cerrado al día` / `Ajustar extracto` / `Revisar cambios` _(evitar "Conciliar / Conciliado" y "Confirmado / Sin confirmar")_,
  - `Pagos realizados` (separado de `Reintegros y devoluciones`).
- **Rutas canónicas Frontend (patrón ContaWave igual que `/loans` + `/prestamos`):**
  - Listado: `/credit-cards` (alias redirect `/tarjetas` → `/credit-cards`).
  - Ficha de tarjeta: `/credit-cards/[id]` (alias `/tarjetas/[id]`).
  - Página dedicada de cierre/ajuste de extracto: `/credit-cards/[id]/statements/[period]` (alias `/tarjetas/[id]/extractos/[period]`).
- **Navegación (`frontend/src/config/navigation.ts`):** ítem `Tarjetas de Crédito` (`href: '/credit-cards'`, `aliasHrefs: ['/tarjetas']`, ícono `CreditCard`) ubicado junto a `Pagos y Cobros` y `Préstamos`.
- **Multi-moneda:** `1 Tarjeta = 1 Moneda`, sin filtro de monedas en `/credit-cards`. Los KPIs consolidados del listado convierten todas las tarjetas activas a **moneda base** usando `rateToBase` (igual que `computeLoansKpis`), y los pagos entre distinta moneda usan el `rateToBase` configurado mediante `SystemAccountService`.

---

## 6. Mapa de Sub-Specs (Orden Obligatorio de Ejecución)

Cada sub-spec es **auto-contenida, vertical y desplegable en verde** (`npm run validate` y `npm run format:check` en 0 errores / 0 warnings):

|   #    | Archivo                                                                                                    | Alcance principal                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |    ¿Migración BD?     |      Estado      |
| :----: | :--------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------: | :--------------: |
| **01** | [`01-core-tarjetas-y-consumos.md`](./01-core-tarjetas-y-consumos.md)                                       | Entidades core, `account.capabilities`, CRUD + Onboarding (`Nueva` / `Ya la vengo usando` + archivar/reactivar/eliminar), motor continuo de extractos (Pagos vs Reintegros), integración en _Transacción Rápida_ (1 pago y N cuotas con gracia e interés A1 unificado), pagos, reintegros (`touchesCash = false`), `/credit-cards` y ficha `/credit-cards/[id]` (Tab 1 + Tab 2).                                                                                                             | **Sí** _(Tablas 1–4)_ | `[x] Completado` |
| **02** | [`02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./02-cierre-extractos-catchup-y-cuotas-avanzadas.md) | Tabla `credit_card_transaction_cycle_overrides`, página dedicada `/credit-cards/[id]/statements/[period]`, cierre/re-edición de extractos + cargos dinámicos + `Pasar al próximo` (compras, reintegros y pagos) + ajuste de saldo con selector de 3 cuadritos, `needs_review` retroactivo desde Diario, ausencia prolongada (`Cerrar último extracto` / `Cerrado al día` + regla `A1`, `Cerrar mes a mes`), y **Decaimiento** / **Anulación** de planes en cuotas (reversibles limpiamente). |  **Sí** _(Tabla 5)_   | `[x] Completado` |
| **03** | [`03-planificacion-pagos-y-rolling-forecast.md`](./03-planificacion-pagos-y-rolling-forecast.md)           | Tabla `credit_card_payment_plans`, Tab 3 `Planificación de Pagos` (12 meses, `Uso Previsto (+)`, `Pagos Planeados (-)`, totalero automático, alertas suaves), `CreditCardCashFlowAdapter` + ajuste en `CashFlowStatementForecastUseCase` (remanente impago anti-doble-conteo, absorción presupuesto Q2 en `ACTUAL`, tope mensual `Uso Previsto`), y Puente UX en _Presupuestos Q4_.                                                                                                          |  **Sí** _(Tabla 6)_   | `[x] Completado` |

---

## 7. Protocolo de Ejecución para el Agente

1. **Leer contexto mínimo:** leer este Spec Padre + la Sub-Spec asignada + [`AGENTS.md`](../../../AGENTS.md). En cualquier Sub-Spec con migración BD, leer también [`.agents/skills/contawave-deployment/SKILL.md`](../../../.agents/skills/contawave-deployment/SKILL.md).
2. **Clean Architecture & DRY:**
   - Todo cálculo puro del motor de extractos, derivación de estado, `getAccountCapabilities` y esquemas Zod/DTOs residen en `@sistema-contable/shared` (compilar con `npm run shared:build` tras editar `shared/`).
   - Backend en capas `domain/credit-cards/` → `application/credit-cards/` → `infrastructure/credit-cards/` + `infrastructure/controllers/credit-card.controller.ts`.
   - Toda escritura contable corre en `SERIALIZABLE` y actualiza saldos en cascada vía `BalanceUpdateService` / `SystemAccountService`.
3. **UI & Sistema de Diseño (`AGENTS.md` §3):** `Plus Jakarta Sans`, `font-bold tracking-tight tabular-nums` en montos/KPIs, `<KpiCard />`, tokens semánticos (`bg-card`, `border-border`, etc.), cero brackets arbitrarios, `cn()`, touch targets `>= 44px`, `AccountPickerSheet` reutilizado para selectores de cuenta/categoría, y selector de 3 cuadritos consistente con _Préstamos_.
4. **Migraciones y Seeds:** implementar `up()` y `down()` reversibles con timestamp secuencial posterior a la última migración en `backend/src/infrastructure/database/migrations/`. Actualizar `run-seeder.ts` (`TRUNCATE`), `DeleteUserAccountUseCase` y `FactoryResetUseCase`. Ejecutar `npm run migration:run --workspace=backend` (sin `db:reset` ni `db:drop` salvo pedido explícito).
5. **Quality Gates obligatorios al cerrar cada Sub-Spec:**
   ```bash
   npm run shared:build
   npm run validate
   npm run format:check
   ```
   Marcar `[x] Completado` en la Sección 6 al finalizar.
