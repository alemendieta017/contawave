# UX Audit & Technical Research: Navegación, Dashboard Bento y Separación de Cuentas/Categorías

**Date**: 2026-12-18  
**Feature**: `025-bento-dashboard-and-navigation`

---

## 1. Diagnóstico UX de la Navegación Previa

1. **Acordeones y flyouts ocultando módulos clave (`SidebarNavGroup` + `SidebarFlyout`):** 6 de las 13 vistas vivían dentro de 2 acordeones (`Presupuestos` y `Reportes`), añadiendo clics innecesarios y complejidad de popovers en modo colapsado.
2. **Protagonismo insuficiente de `Flujo de Caja` (`/reports/cash-flow`):** estaba enterrado como el 4.º sub-ítem de `Reportes`, cuando en realidad es el punto de convergencia operativo de cuentas, presupuestos, obligaciones, préstamos y tarjetas.
3. **Ambigüedad semántica en `Reportes`:**
   - `/reports/cash-flow` mide **liquidez / efectivo** (base caja) → promovido a **`PLANIFICACIÓN`** como **`Flujo de Caja`**.
   - `/reports/income-statement/forecast` y `/reports/income-statement` son dos vistas del mismo **Estado de Resultados (P&L)**: evolución proyectada multi-período vs. estado mensual formal imprimible → unificados bajo **`Resultados`** con pestañas **`Proyección` | `Resumen mensual`**.
4. **Header de 64px (`h-16`) desperdiciado:** `useSearch()` solo se consumía en `/transactions` y `/accounts`. En todas las demás pantallas (incluidas las 3 matrices full-viewport `isMatrixPage`), mostraba un buscador inactivo. Reemplazarlo por título + control segmentado en `/budgets/*` y `/reports/income-statement*` conserva el **100% de la altura útil (`0px` perdidos)** en las matrices.
5. **Bugs previos detectados en el código:**
   - **Doble menú en tablets (`640px–1023px`):** `Sidebar.tsx` usaba `hidden sm:flex` mientras `BottomNav.tsx` usaba `lg:hidden`. Solución: unificar en `hidden lg:flex` y `lg:hidden`.
   - **Doble botón `+` en `/transactions` móvil:** `FloatingActionButton.tsx` se superponía al botón central `+` de `BottomNav.tsx`. Solución: eliminar `FloatingActionButton.tsx`.
   - **Idioma mixto y duplicación de Logout:** `HeaderProfileMenu.tsx` estaba en inglés (_"Sign Out"_, _"Security / Change Password"_) y `Sidebar.tsx` duplicaba el botón `Cerrar Sesión`.
   - **`/periods`:** verificado que solo se enlaza desde `/settings` y empty state de `/budgets/control`; permanece bajo `Ajustes` (`aliasHrefs: ['/periods']`).

---

## 2. Decisiones Refinadas con el Usuario sobre el Dashboard Bento

Durante la revisión interactiva de [artifacts/contawave-ui-mock.html](./artifacts/contawave-ui-mock.html) se resolvieron decisiones críticas de producto y contabilidad:

1. **Selector superior:** se descartó el toggle confuso `Dic 2026 | 6 meses` en favor de un selector mensual estándar `[ ‹ ] Diciembre 2026 [ › ]` + botón `Actual`.
2. **`Efectivo disponible` (reemplaza "Liquidez y Respaldo"):**
   - Se descartaron métricas opacas o inventadas (_"Meses de respaldo: 7,4 meses"_, _"Meta: 6,0 m"_).
   - Se muestra el efectivo y bancos reales disponibles hoy + desglose directo por cuenta: hasta 3 cuentas si hay `<= 3`, o **Top 2 + `Otras N cuentas`** con la suma exacta del resto si hay `>= 4` (clicable hacia `/accounts`), asegurando altura fija y cuadre exacto.
3. **`Resultado del mes` (reemplaza "Balance del Mes" y "% ahorro"):**
   - En contabilidad, Ingresos menos Gastos es **Resultado**, no _Balance_.
   - El porcentaje `Resultado / Ingresos` es **`Margen`** (nunca _"Ahorro"_, que confunde con el hábito o cuenta de ahorro).
   - Se elevó la jerarquía visual a 3 tarjetas iguales en Fila 1 (`grid-cols-1 md:grid-cols-3`) con barras proporcionales de _Ingresos_ vs. _Gastos_.
4. **`Flujo de Caja`:** título limpio sin `(6 meses)` ni subtítulos verbosos; leyenda **`Entradas · Salidas · Saldo acumulado`** (sin `+ Deuda`); **sin línea vertical `HOY`** porque las barras representan meses completos (pasados sólidos, mes actual resaltado en el eje X, futuros translúcidos).
5. **Donut de categorías:** título dinámico **`Gastos por categoría`** / **`Ingresos por categoría`** sin subtítulo redundante.
6. **`Evolución del patrimonio`:** título limpio sin `(12 meses)` ni subtítulo redundante.
7. **`Próximos vencimientos` multi-módulo:** eliminado el enlace único engañoso hacia _Pagos y Cobros_; reemplazado por contador + chips de filtro (`Todos | Tarjetas | Préstamos | Pagos`) y navegación directa por fila a `/credit-cards/:id`, `/loans/:id` o `/commitments/:id`.
8. **Separación de `Cuentas` y `Categorías`:** `/accounts` queda exclusivamente para cuentas patrimoniales (`ASSET`, `LIABILITY`, `EQUITY`) y `/categories` se crea como pantalla independiente en `PRINCIPAL` (y en el Sheet móvil) dedicada a categorías de `INCOME` y `EXPENSE`, con `AccountModal` parametrizado mediante `scope?: 'ALL' | 'ACCOUNTS' | 'CATEGORIES'`.

---

## 3. Auditoría de Reutilización en Backend

Todos los casos de uso necesarios para `GetDashboardSummaryUseCase` ya están implementados y exportados por sus respectivos módulos NestJS (cero dependencias circulares y cero duplicación de reglas contables):

| Módulo NestJS       | Caso de uso exportado              | Uso en `GetDashboardSummaryUseCase`                                |
| :------------------ | :--------------------------------- | :----------------------------------------------------------------- |
| `LedgerModule`      | `GetAccountsSummaryUseCase`        | Patrimonio neto, activos, pasivos y efectivo disponible por cuenta |
| `ReportsModule`     | `NetWorthEvolutionUseCase`         | Serie de evolución del patrimonio (últimos 12 períodos)            |
| `ReportsModule`     | `CashFlowStatementForecastUseCase` | Serie de flujo de caja real y proyectado (6 meses)                 |
| `ReportsModule`     | `GetCategoryStatisticsUseCase`     | Distribución de gastos e ingresos + resultado del mes              |
| `BudgetModule`      | `GetBudgetControlUseCase`          | Ejecución presupuestaria del mes                                   |
| `CreditCardsModule` | `GetCreditCardsUseCase`            | Vencimientos próximos de tarjetas (`/credit-cards/:id`)            |
| `LoansModule`       | `GetLoansUseCase`                  | Cuotas próximas/vencidas de préstamos (`/loans/:id`)               |
| `CommitmentsModule` | `GetCommitmentsUseCase`            | Cuotas próximas/vencidas de pagos y cobros (`/commitments/:id`)    |
