---
spec_id: SCO-61
stage: spec
schema_version: 1
status: ready
author_agent: analyst
updated_at: '2026-12-30T02:10:00Z'
ambiguity_score: 1
---

# Especificación: Arrastre del último saldo de caja en Cash Flow para períodos futuros sin snapshots

## Problema y Objetivo

En `/reports/cash-flow` (`GET /api/reports/cash-flow/real-vs-projected`), al navegar varios períodos hacia el futuro más allá del último mes con snapshots en `account_period_balances` (p. ej. `2028` o `2030` cuando el seed o el historial solo llegan hasta `2027-12`), el **Saldo Inicial** se muestra en `0` en lugar de arrastrar el último saldo líquido conocido. En la implementación actual convergen dos causas: `TypeOrmReportsQuery.ensureMonthlyPeriods` (invocado en `rolling=false` para las vistas **Anual** y **Mensual**) inserta períodos `PLANNING` en `periods` sin filas en `account_period_balances` y dejando brechas respecto al último período previo; y `CashFlowStatementForecastUseCase.loadInitialOpeningCash` devuelve `0` cuando el primer período es sintético (`__isSynthetic: true` en modo `rolling=true`) o no tiene filas de caja en `account_period_balances`.

El objetivo es que, al consultar Cash Flow en cualquier período futuro sin snapshots de caja completos (tanto en vista **Anual**, **Mensual**, **Cuatrimestral** o **Semestral**, así como en consumidores internos como `dashboard`), el saldo inicial del primer período de la ventana arrastre exactamente el último saldo contable de cierre conocido de las cuentas líquidas (`isCashOrBank = true`), encadenando correctamente los meses siguientes y sin dejar períodos `PLANNING` huérfanos sin snapshots en la base de datos.

## Requisitos Funcionales

- **REQ-01:** En `CashFlowStatementForecastUseCase`, al calcular `initialCash` del primer período de la ventana (`periods[0]`), toda cuenta líquida del usuario (`isCashOrBank = true`) que carezca de fila en `account_period_balances` para `periods[0].id` (sea porque el período es sintético `__isSynthetic` o porque el período persistido no tiene snapshot para esa cuenta) debe tomar el `closingBalance` del snapshot más reciente de esa cuenta perteneciente a un período persistido del mismo usuario con `start_date < periods[0].startDate`, o `0` si no existe ningún snapshot previo.
- **REQ-02:** Cuando una cuenta líquida sí posee fila en `account_period_balances` para `periods[0].id`, debe conservarse su `openingBalance` explícito sin sobrescribirlo con snapshots previos. `initialCash` de `periods[0]` debe ser la suma de los saldos resueltos de todas las cuentas del usuario con `isCashOrBank = true`, preservando signos negativos (sobregiros) y respetando cierres iguales a `0`.
- **REQ-03:** La resolución de `initialCash` definida en `REQ-01` y `REQ-02` debe aplicarse de manera uniforme en modo calendario anual (`rolling=false`, usado por las vistas **Anual** y **Mensual** de `/reports/cash-flow`) y en modo rolling (`rolling=true`, usado por las vistas **Cuatrimestral**, **Semestral** y `/api/dashboard/summary`), incluso cuando existan períodos `PLANNING` vacíos ya persistidos previamente.
- **REQ-04:** Consultar `GET /api/reports/cash-flow/real-vs-projected` para años futuros sin períodos persistidos no debe dejar creados en base de datos períodos `PLANNING` vacíos/huérfanos sin `account_period_balances` ni brechas temporales sin snapshots que rompan el arrastre de saldos en otros módulos (p. ej. `/budgets/matrix` vía `EnsurePeriodService`). Los períodos futuros que ya existan persistidos deben seguir leyéndose normalmente para reflejar sus presupuestos.
- **REQ-05:** En `/reports/cash-flow` (desktop y mobile), el KPI `Saldo Inicial`, la fila `Saldo Inicial de Caja` de `ForecastMatrixGrid` (y su tarjeta equivalente en `ForecastMobileView`), el `Flujo Neto` y el `Saldo Final Proyectado` / `SALDO FINAL DE CAJA` deben reflejar el `initialCash` y el encadenamiento devueltos por el backend al avanzar múltiples períodos hacia el futuro.

## Invariantes de Dominio y Contables

- **INV-01:** Solo las cuentas con `isCashOrBank = true` contribuyen a `initialCash`. Las cuentas no líquidas (`isCashOrBank = false`), cuentas de control de compromisos/préstamos/tarjetas, `EQUITY`, `INCOME` y `EXPENSE` quedan excluidas; al ser cuentas patrimoniales permanentes, la apertura de una cuenta líquida sin movimientos intermedios equivale a su cierre inmediatamente anterior.
- **INV-02:** El fallback por cuenta líquida toma estrictamente el snapshot más reciente con `period.start_date < periods[0].startDate` (nunca un período más antiguo si existe un cierre posterior, incluso si dicho cierre es `0`) y preserva el signo en saldos negativos.
- **INV-03:** La serie mensual mantiene continuidad exacta: para todo `i > 0`, `months[i].initialCash === months[i - 1].finalCash`, y para todo `i >= 0`, `months[i].finalCash === months[i].initialCash + months[i].netFlow`.
- **INV-04:** Aislamiento estricto por tenant: todas las consultas de cuentas, períodos y snapshots utilizadas para resolver `initialCash` filtran por el `userId` autenticado.
- **INV-05:** La consulta de Cash Flow no debe crear, modificar ni eliminar asientos (`transactions`, `journal_entries`) ni snapshots ya persistidos, ni introducir períodos `PLANNING` sin `account_period_balances` que degraden el arrastre en `EnsurePeriodService` o `BudgetMatrix`.

## Criterios de Aceptación

- **AC-01 (cubre REQ-01, REQ-03, REQ-05):** Dado un usuario con períodos `2026-01`..`2027-12` y saldo de cierre líquido total de `5.000.000` en `2027-12` (sin períodos persistidos para `2028`..`2030`), cuando abre `/reports/cash-flow` en vista **Anual** para `2030` (o consulta `GET /api/reports/cash-flow/real-vs-projected?startPeriod=2030-01&months=12&rolling=false`), entonces `months[0].initialCash` y el KPI `Saldo Inicial` muestran `5.000.000` (no `0`), y cada mes posterior cumple `months[i].initialCash === months[i - 1].finalCash`.
- **AC-02 (cubre REQ-01, REQ-02, INV-01, INV-02):** Dado un usuario con `Banco` (`isCashOrBank = true`, cierre `3.000.000` en `2027-12`), `Efectivo` (`isCashOrBank = true`, cierre `1.000.000` en `2027-11` y cierre `0` en `2027-12`) y `Acciones` (`isCashOrBank = false`, cierre `10.000.000` en `2027-12`), cuando consulta `2030` sin snapshots en `2030-01`, entonces `months[0].initialCash` es exactamente `3.000.000` (excluye `Acciones` y respeta el cierre `0` de `2027-12` en `Efectivo`).
- **AC-03 (cubre REQ-01, REQ-03, INV-03):** Dado el escenario de `AC-01` con una cuota programada de salida de `1.000.000` en `2030-03`, cuando el usuario consulta **Anual 2030** o **Mensual 2030-03**, entonces `2030-01` y `2030-02` reportan `initialCash = 5.000.000`, `2030-03` reporta `initialCash = 5.000.000`, `netFlow = -1.000.000` y `finalCash = 4.000.000`, y `2030-04`..`2030-12` reportan `initialCash = 4.000.000`.
- **AC-04 (cubre REQ-01, REQ-03):** Dado el escenario de `AC-01` sin períodos persistidos para `2030`, cuando el usuario consulta en modo rolling (`Cuatrimestral`, `Semestral` o `rolling=true`) con `startPeriod=2030-01` (período inicial sintético `__isSynthetic: true`), entonces `months[0].initialCash` devuelve `5.000.000` y no `0`.
- **AC-05 (cubre REQ-01, REQ-02, REQ-03):** Dado que en base de datos ya existen períodos `2030-01`..`2030-12` con `status = 'PLANNING'` y cero filas en `account_period_balances` (o con snapshot solo para una de dos cuentas líquidas), cuando se consulta Cash Flow para `2030`, entonces `months[0].initialCash` usa el `openingBalance` explícito de las cuentas con snapshot en `2030-01` y completa las cuentas líquidas faltantes con su `closingBalance` más reciente estrictamente anterior a `2030-01-01`.
- **AC-06 (cubre REQ-02, INV-02):** Dado un usuario con cierre líquido negativo de `-500.000` en `2027-12`, cuando consulta `2030`, entonces `months[0].initialCash` es `-500.000`; y dado un usuario que consulta `2024` (anterior a su primer snapshot en `2026-01`) o un usuario nuevo sin snapshots, entonces `months[0].initialCash` es `0`.
- **AC-07 (cubre REQ-02, INV-04):** Dado que el usuario `A` posee cierre líquido `5.000.000` en `2027-12` y el usuario `B` no posee snapshots (o posee `200.000`), cuando el usuario `B` consulta `2030`, entonces `months[0].initialCash` de `B` es `0` (o `200.000`), sin filtrar saldos ni períodos del usuario `A`.
- **AC-08 (cubre REQ-04, INV-05):** Dado un usuario cuyos períodos persistidos terminan en `2027-12`, cuando ejecuta `GET /api/reports/cash-flow/real-vs-projected?startPeriod=2030-01&months=12&rolling=false`, entonces no quedan creados en base de datos períodos `PLANNING` huérfanos sin `account_period_balances` ni brechas temporales sin snapshots (sin alterar `transactions`, `journal_entries` ni snapshots existentes), y una llamada posterior a `EnsurePeriodService.ensurePeriod(userId, '2030-01')` / `/budgets/matrix` conserva el arrastre de `5.000.000`.

## Fuera de Alcance

- Simular o acumular flujos presupuestados (`budget_items`) o compromisos/cuotas programados (`commitments`, `loans`, `credit_cards`) de años intermedios fuera de la ventana consultada para calcular `initialCash` de un año lejano (p. ej. proyectar `2028` y `2029` dentro de la apertura de `2030-01`).
- Alterar la lógica de cálculo de `IncomeStatementForecastUseCase`, `BalanceSheetUseCase`, `ReconstructBalancesUseCase`, `BalanceUpdateService` o `GetBudgetMatrixUseCase`.
- Crear migraciones de base de datos, modificar entidades `@Entity`, modificar seeds o ejecutar limpieza retroactiva de períodos `PLANNING` vacíos ya existentes en bases de datos previas.
- Rediseñar la interfaz, estilos o copy de `/reports/cash-flow`, `ForecastMatrixGrid` o `ForecastMobileView`.

## Definition of Done

- [ ] Todos los `REQ-XX`, `INV-XX` y `AC-XX` implementados y verificados.
- [ ] `npm run validate` pasa con 0 errores y 0 warnings.
- [ ] Revisión Dual-Axis (`Standards` + `Spec`) aprobada.
- [ ] QA funcional/visual y tests de regresión en verde.

## Supuestos y Preguntas Bloqueantes

- **Supuestos adoptados:** «No toma el último» se interpreta como arrastrar el último **saldo contable real de cierre (`closing_balance`)** persistido en `account_period_balances` para cuentas con `isCashOrBank = true` en períodos estrictamente anteriores a `periods[0].startDate`, sin simular presupuestos ni vencimientos programados de meses intermedios fuera de la ventana consultada. Esto mantiene consistencia exacta con el comportamiento actual para años con snapshots (p. ej. `2027-01` arrastra el cierre contable de `2026-12`), `EnsurePeriodService`, `BalanceUpdateService` y `GetBudgetMatrixUseCase`. Asimismo, se preserva el criterio actual de no filtrar cuentas `isCashOrBank = true` por `status`.
- **Preguntas bloqueantes:** Ninguna.
