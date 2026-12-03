# Spec Padre 02B: Evolución de Préstamos — Arquitectura de 3 Verbos, Integridad Determinista y Rollback LIFO

> **Estado:** Listo para ejecución secuencial por agente (Sub-Specs `01` → `04`)  
> **Spec base que extiende:** [`docs/specs/spec-02-prestamos.md`](../spec-02-prestamos.md)  
> **Rama de trabajo:** `future_installment_payment_ux`

---

## 1. Propósito y Filosofía de Producto

ContaWave **no es un core bancario** ni intenta adivinar las fórmulas propietarias de cada banco o cooperativa. Es un **sistema personal de doble partida real + flujo de caja proyectado (Rolling Forecast)** diseñado para que un profesional o independiente registre su realidad financiera en 20 segundos sin fricción.

Toda la arquitectura de préstamos descansa sobre **dos principios innegociables**:

1. **Separación estricta entre los 2 Mundos:**
   - **Mundo 1 — Pasado y Presente (Contabilidad Real):** Exacto al `₲ 1` / `$0.01`. Aquí manda el comprobante bancario: cuánta plata salió del banco hoy, cuánto bajó el Pasivo y cuánto fue gasto financiero real.
   - **Mundo 2 — Futuro (Plan de Cuotas / Rolling Forecast):** Es un pronóstico editable que alimenta el flujo de caja proyectado.
   - **Regla de Oro (Invariante de Armonía):** En todo instante, al cerrar cualquier transacción `SERIALIZABLE`:
     $$\text{Saldo de la cuenta de Pasivo en Balance} \equiv \sum_{\text{cuotas pendientes}} \text{Capital Pendiente}$$

2. **Filtro Anti-Complejidad (qué NO vs. qué SÍ):**
   - **NO construir:** motores multi-sistema bancario (alemán, americano, UVA, tasa variable indexada), devengamiento diario 360/365, reclasificación NIIF corriente/no corriente ni simuladores complejos de inversión.
   - **SÍ construir:**
     - Operaciones 100% deterministas (cero "magia oculta" que mute otras cuotas ni genere cuotas fantasma de `₲ 1`).
     - Registro de comprobantes reales en un único asiento compuesto (`1 débito bancario = 1 asiento`).
     - Cancelación total anticipada en 1 paso.
     - Historial trazable y **Rollback LIFO determinista** tanto para pagos de cuotas como para adelantos, cancelaciones y ediciones del plan.
     - KPIs coherentes donde el capital adelantado siempre sume al progreso real.

---

## 2. Arquitectura de los 3 Verbos

Todas las acciones sobre un préstamo activo se dividen limpiamente en **3 verbos sin solapamiento**:

| Verbo       | Acción en UI                                   | Responsabilidad exacta                                                                                                                                                          | ¿Emite asiento contable?                                     | ¿Modifica cuotas futuras?                                                                                                                                                                                            |
| :---------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Verbo 1** | **Pagar cuota** _(90% del uso)_                | Paga la próxima cuota exigible (**FIFO estricto**). Capital `0 <= pagado <= pendiente` (total o parcial). Cargos del mes (interés, seguro, mora, cargos puntuales) 100% libres. | Sí (`Dr Pasivo` + `Dr Gastos` / `Cr Banco`)                  | **Nunca.** 100% determinista; jamás muta otras cuotas ni manda diferencias ocultas a Patrimonio.                                                                                                                     |
| **Verbo 2** | **Adelantar / Cancelar** _(el verbo faltante)_ | Modal liviano para amortización extraordinaria **parcial** o **cancelación total anticipada**, con cargos puntuales opcionales (comisión / interés al día) en un solo asiento.  | Sí (`Dr Pasivo` + `Dr Gastos puntuales` / `Cr Banco`)        | Sí, de forma explícita: **Acortar plazo** (descontar desde atrás eliminando cuotas a `0`), **Bajar cuota** (recalcular borrador), **Copiar PDF luego** (abre Editar con `delta = 0`), o **Saldar todo** (`SETTLED`). |
| **Verbo 3** | **Editar préstamo** _(red de seguridad)_       | Escape hatch universal: copiar nuevo PDF del banco, cambiar tasas/fechas/columnas, quitas/descuentos, ampliaciones o ajustes patrimoniales.                                     | Solo si cambia el capital pendiente total ($\Delta \neq 0$). | Sí, bajo reglas estrictas: cuotas `PAID` intocables, numeración contigua sin huecos, fechas no decrecientes y respeto a `startInstallmentNumber`.                                                                    |

---

## 3. Modelo de Datos Consolidado y Cadena LIFO Unificada

A las tablas existentes (`loans`, `loan_charge_columns`, `loan_installments`, `loan_payment_allocations`) se suma **una única tabla nueva** en la Sub-Spec 03:

### `loan_plan_events` (Eventos de Amortización, Cancelación y Edición del Plan)

Unifica trazabilidad, KPIs precisos y capacidad de **Rollback LIFO** para todo evento no-cuota del préstamo:

```mermaid
erDiagram
    LOANS ||--|{ LOAN_CHARGE_COLUMNS : "columnas de cargo"
    LOANS ||--o{ LOAN_INSTALLMENTS : "0..N cuotas (0 posible tras cancelación total)"
    LOAN_INSTALLMENTS ||--o{ LOAN_PAYMENT_ALLOCATIONS : "Verbo 1: pagos de cuota"
    LOANS ||--o{ LOAN_PLAN_EVENTS : "Verbo 2 y 3: adelantos, cancelaciones y ediciones"
    TRANSACTIONS ||--o{ LOAN_PAYMENT_ALLOCATIONS : "ON DELETE RESTRICT"
    TRANSACTIONS |o--o{ LOAN_PLAN_EVENTS : "nullable en ediciones delta=0"
```

| `event_type`           | Origen                                | `transaction_id` | Impacto en `paidPrincipal` / `totalPaid` | Reversible por Rollback LIFO                              |
| :--------------------- | :------------------------------------ | :--------------- | :--------------------------------------- | :-------------------------------------------------------- |
| `'PREPAYMENT'`         | Verbo 2 (Adelanto parcial)            | Obligatorio      | Sí (`+abs(delta)` y `+extraCharges`)     | Sí (restaura snapshot previo + revierte asiento)          |
| `'EARLY_PAYOFF'`       | Verbo 2 (Cancelación total)           | Obligatorio      | Sí (`+abs(delta)` y `+extraCharges`)     | Sí (restaura cuotas previas, `ACTIVE` + revierte asiento) |
| `'PLAN_EDIT_CAPITAL'`  | Verbo 3 (Edición con $\Delta \neq 0$) | Obligatorio      | Solo si `CASH_TRANSFER` y `delta < 0`    | Sí (restaura snapshot previo + revierte asiento)          |
| `'PLAN_EDIT_SCHEDULE'` | Verbo 3 (Edición con $\Delta = 0$)    | `NULL`           | No                                       | Sí (restaura cronograma/tasa/columnas previas)            |

### Regla de Rollback LIFO Unificado

Todos los eventos mutables de un préstamo (`loan_payment_allocations` y `loan_plan_events` reversibles) forman una **única pila cronológica (LIFO)**:

- **Solo el evento más reciente del préstamo puede eliminarse o revertirse.**
- Si el último evento fue un pago de cuota `#3` → primero se elimina ese pago antes de poder revertir un adelanto o edición anterior (o el pago `#2`).
- Si el último evento fue un adelanto, una cancelación total o una edición del plan → primero se revierte ese evento (restaurando bit-a-bit el cronograma previo y el saldo bancario/pasivo) antes de poder eliminar un pago anterior.
- **Resultado garantizado:** cero huecos de cuotas pagadas, cero fechas invertidas al recalcular, cero desincronización entre Balance General y Rolling Forecast.

---

## 4. Mapa de Sub-Specs (Orden Obligatorio de Ejecución)

Cada sub-spec es **auto-contenida, incremental y desplegable en verde** (`npm run validate` debe pasar al 100% al cerrar cada una):

|   #    | Archivo                                                                                            | Alcance principal                                                                                                                                                                                                               |      ¿Migración BD?      |      Estado      |
| :----: | :------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------: | :--------------: |
| **01** | [`01-pagar-cuota-determinista-y-borrado-lifo.md`](./01-pagar-cuota-determinista-y-borrado-lifo.md) | Verbo 1 determinista (elimina `markInstallmentSettled` y cuotas fantasma de `₲ 1`), CTA hacia adelanto al exceder capital y **borrado LIFO** de pagos de cuotas.                                                                |            No            | `[x] Completado` |
| **02** | [`02-integridad-plan-edicion-y-fix-ongoing.md`](./02-integridad-plan-edicion-y-fix-ongoing.md)     | Blindaje de creación y Verbo 3 (`Editar préstamo`): fix `ONGOING` (`#13 → #1`), renumeración contigua sin huecos, fechas no decrecientes y `totalInstallmentsCount` consistente.                                                |            No            | `[ ] Pendiente`  |
| **03** | [`03-eventos-de-plan-kpis-y-rollback-lifo.md`](./03-eventos-de-plan-kpis-y-rollback-lifo.md)       | Entidad y migración `loan_plan_events`, captura de snapshots en `UpdateLoanPlanUseCase`, **Rollback LIFO unificado** (`DELETE /api/loans/events/:id`), KPIs coherentes con adelantos e historial visible/reversible en UI.      | **Sí** (`1786500000000`) | `[ ] Pendiente`  |
| **04** | [`04-verbo-adelantar-y-cancelar-prestamo.md`](./04-verbo-adelantar-y-cancelar-prestamo.md)         | Verbo 2 faltante: `PrepayLoanUseCase` (`POST /api/loans/:id/prepay`), modal liviano **Adelantar / Cancelar**, cancelación total anticipada (`SETTLED`), 3 estrategias de plan futuro y actualización de `spec-02-prestamos.md`. | No _(reusa tabla de 03)_ | `[ ] Pendiente`  |

---

## 5. Protocolo de Ejecución para el Agente

El agente que procese estas specs debe ejecutar **exactamente una sub-spec por iteración** siguiendo este checklist:

1. **Leer contexto mínimo:** leer este Spec Padre + la Sub-Spec asignada + [`AGENTS.md`](../../../AGENTS.md). Si la Sub-Spec toca migraciones/BD (Sub-Spec 03), leer también la skill [`contawave-deployment`](../../../.agents/skills/contawave-deployment/SKILL.md).
2. **Respetar trabajo previo no commiteado:** antes de editar `DeleteLoanModal.tsx` o `LoansUI.test.tsx`, revisar `git diff` para preservar mejoras locales existentes del usuario.
3. **Respetar arquitectura y estándares (`AGENTS.md`):**
   - Clean Architecture (`domain/` → `application/` → `infrastructure/`).
   - DRY: todos los esquemas Zod, DTOs y helpers compartidos (`getNextPayableLoanInstallment`, `getLatestLoanRollbackEvent`, etc.) residen exclusivamente en `@sistema-contable/shared`. Compilar siempre con `npm run shared:build` tras editar `shared/`.
   - Todas las escrituras contables corren en transacción `SERIALIZABLE` y recalculan balances en cascada (`BalanceUpdateService`).
   - Frontend: `Plus Jakarta Sans`, `font-bold tracking-tight tabular-nums` en montos/KPIs, `<KpiCard />`, tokens semánticos (`bg-card`, `border-border`, etc.), cero brackets arbitrarios (`w-[...]`), `cn()`, touch targets `>= 44px` (`min-h-11`), `AccountPickerSheet` reutilizado para todo selector de cuentas/categorías.
4. **Migraciones y Seeds (solo Sub-Spec 03):**
   - Implementar `up()` y `down()` reversibles.
   - Ejecutar `npm run migration:run --workspace=backend` en local si la BD está activa (**NUNCA** ejecutar `db:reset` ni `db:drop` automáticamente).
   - Actualizar `run-seeder.ts` (`TRUNCATE`), `DeleteUserAccountUseCase` y `FactoryResetUseCase`.
5. **Quality Gates obligatorios al finalizar cada Sub-Spec:**
   ```bash
   npm run shared:build
   npm run validate
   npm run format:check
   ```
   - `0 errors` y `0 warnings` en ESLint, TypeScript, Prettier y tests (backend + frontend).
6. **Marcar progreso:** actualizar la tabla de la Sección 4 de este Spec Padre cambiando `[ ] Pendiente` por `[x] Completado` al cerrar cada Sub-Spec.
