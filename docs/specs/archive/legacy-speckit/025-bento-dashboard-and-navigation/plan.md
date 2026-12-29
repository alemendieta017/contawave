# Plan de Implementación: Dashboard Bento, Reorganización de Navegación y Separación de Cuentas y Categorías

**Feature Spec**: [spec.md](./spec.md)  
**API Contract**: [contracts/dashboard-api.md](./contracts/dashboard-api.md)  
**UX Research**: [research.md](./research.md)  
**Visual Mockup**: [artifacts/contawave-ui-mock.html](./artifacts/contawave-ui-mock.html)

---

## Arquitectura General

```mermaid
flowchart LR
  subgraph Shared ["@sistema-contable/shared"]
    DTO["shared/src/dashboard.ts\n(Zod Schemas + Types)"]
  end

  subgraph Backend ["NestJS Backend"]
    CTRL["DashboardController\nGET /api/dashboard/summary"]
    UC["GetDashboardSummaryUseCase"]
    ACC["GetAccountsSummaryUseCase"]
    NW["NetWorthEvolutionUseCase"]
    CF["CashFlowStatementForecastUseCase"]
    CAT["GetCategoryStatisticsUseCase"]
    BUD["GetBudgetControlUseCase"]
    OBL["CreditCards + Loans +\nCommitments UseCases"]
    TX["TransactionEntity\n(últimos 5)"]

    CTRL --> UC
    UC --> ACC
    UC --> NW
    UC --> CF
    UC --> CAT
    UC --> BUD
    UC --> OBL
    UC --> TX
  end

  subgraph Frontend ["Next.js 16 App Shell + Bento + Categorías"]
    NAV["config/navigation.ts\n(4 secciones planas + Header Tabs)"]
    SHELL["MainLayout + Sidebar (lg+) +\nHeader contextual + BottomNav (<lg)"]
    DASH["/dashboard\n(Bento Grid 4 filas · Recharts)"]
    ACCT["/accounts (solo cuentas)\n/categories (solo categorías)"]
    SHELL --> NAV
    DASH --> CTRL
  end

  DTO --> UC
  DTO --> DASH
```

---

## Cambios Propuestos (Ordenados por Dependencia)

### 1. Contratos Compartidos (`shared/`)

- **[NEW] `shared/src/dashboard.ts`**
  Definir los esquemas Zod y tipos inferidos descritos en [contracts/dashboard-api.md](./contracts/dashboard-api.md) (`DashboardSummaryResponse`, `DashboardKpis`, `DashboardCashAccountItem`, `DashboardCashFlowPoint`, `DashboardCategorySlice`, `DashboardBudgetControlSummary`, `DashboardUpcomingObligation`, `DashboardRecentTransaction`).
- **[MODIFY] `shared/src/index.ts`**
  Re-exportar `export * from './dashboard';`.

---

### 2. Backend NestJS (`backend/`)

- **[NEW] `backend/src/application/dashboard/get-dashboard-summary.use-case.ts`**
  Orquesta en paralelo (`Promise.all`) los casos de uso existentes ya exportados por sus respectivos módulos:
  1. **Patrimonio y Efectivo Disponible:** `GetAccountsSummaryUseCase.execute(userId)` → `totalAssets`, `totalLiabilities`, `netWorth`, `availableCashTotal` (cuentas `ASSET` activas con `isCashOrBank === true` no de control) y `availableCashAccounts` (todas ordenadas por `balance DESC` para que el frontend aplique `<= 3` directas o `Top 2 + Otras N cuentas`).
  2. **Evolución del Patrimonio:** `NetWorthEvolutionUseCase.execute(userId)` recortado a los últimos 12 períodos.
  3. **Flujo de Caja:** `CashFlowStatementForecastUseCase.execute(userId, period, true, undefined, 6)` (6 meses rolling: pasados/actual reales + proyectados).
  4. **Distribución por Categoría y Resultado del Mes:** `GetCategoryStatisticsUseCase.execute(userId, period, 'EXPENSE', offset)` y `'INCOME'` en paralelo → `categoryDistribution: { expenses, income }`, `monthlyIncome`, `monthlyExpense`, `monthlyNetResult` y `profitMarginPercentage = monthlyIncome > 0 ? Number(((monthlyNetResult / monthlyIncome) * 100).toFixed(1)) : null`.
  5. **Control de Presupuesto:** busca `PeriodEntity` del `period` y llama a `GetBudgetControlUseCase.execute(userId, periodEntity.id)` (fallback limpio `hasBudget: false` si no existe presupuesto). Ordena priorizando excedidas y en alerta (top 5).
  6. **Próximos Vencimientos Unificados (3 fuentes):**
     - `GetCreditCardsUseCase` → `source: 'CREDIT_CARD'`, `href: '/credit-cards/' + card.id`
     - `GetLoansUseCase` → `source: 'LOAN'`, `href: '/loans/' + loan.id`
     - `GetCommitmentsUseCase` → `source: 'COMMITMENT'`, `href: '/commitments/' + commitment.id`
       Filtra vencidos impagos y próximos 30 días, calcula `daysUntilDue` y `status` (`OVERDUE | DUE_TODAY | UPCOMING`), ordena por `dueDate ASC` y devuelve top 8.
  7. **Últimos Movimientos:** consulta `TransactionEntity` (`take: 5`, `accountingDate DESC, createdAt DESC`) con `entries` y `account`, mapeando dirección económica (`INCOME | EXPENSE | TRANSFER`).
- **[NEW] `backend/src/infrastructure/controllers/dashboard.controller.ts`**
  `@Controller('api/dashboard')` con `@UseGuards(JwtAuthGuard)` y `@Get('summary')` (`period?: string`, `timezoneOffset?: string`). Valida `period` con `/^\d{4}-(0[1-9]|1[0-2])$/` lanzando `BadRequestException` si es inválido.
- **[NEW] `backend/src/infrastructure/dashboard/dashboard.module.ts`**
  Importa `TypeOrmModule.forFeature([TransactionEntity, PeriodEntity])`, `AuthModule`, `CurrenciesModule`, `LedgerModule`, `ReportsModule`, `BudgetModule`, `CommitmentsModule`, `LoansModule`, `CreditCardsModule`.
- **[MODIFY] `backend/src/app.module.ts`**
  Registrar `DashboardModule`.
- **[MODIFY] `backend/src/infrastructure/controllers/reports.controller.ts`**
  Eliminar `@Get('statistics')` y la inyección de `GetCategoryStatisticsUseCase` en este controlador (`ReportsModule` sigue exportando `GetCategoryStatisticsUseCase` para `DashboardModule`).
- **[NEW] `backend/src/application/dashboard/get-dashboard-summary.use-case.spec.ts`**
  Pruebas unitarias cubriendo KPIs, efectivo disponible, margen neto, unificación y deep-links de vencimientos, casos vacíos y validación de `period`.

---

### 3. Reorganización de Navegación, Header y Mobile (`frontend/`)

- **[MODIFY] `frontend/src/lib/routes.ts`**
  Añadir `DASHBOARD: '/dashboard'` y `CATEGORIES: '/categories'` a `APP_ROUTES`; cambiar `getPostAuthRoute` para devolver `APP_ROUTES.DASHBOARD` cuando `user.isOnboarded` es `true`.
- **[MODIFY] `frontend/src/components/MainLayout.tsx`**
  Cambiar redirección por defecto post-auth y post-onboarding a `APP_ROUTES.DASHBOARD`, eliminar `<FloatingActionButton />`, y limpiar clases con tokens semánticos (`bg-background text-foreground`).
- **[MODIFY] `frontend/src/components/onboarding/StepCelebration.tsx`**
  Apuntar acción secundaria a `APP_ROUTES.DASHBOARD`.
- **[MODIFY] `frontend/src/config/navigation.ts`**
  Refactorizar a arquitectura 100% plana (`NavSection[]`, `footerNavItems`, `mobileBottomNavItems`, `mobileDrawerSections`, `headerTabsRegistry`, `getActiveRouteMeta(pathname)`). Eliminar `NavGroup`, `isNavGroup`, `isNavGroupActive` y `/stats`:
  - `PRINCIPAL`: `Inicio` (`/dashboard`), `Transacciones` (`/transactions`), `Cuentas` (`/accounts`), `Categorías` (`/categories`)
  - `PLANIFICACIÓN`: `Flujo de Caja` (`/reports/cash-flow`), `Presupuesto` (`/budgets/matrix`, tabs: `Planificación` | `Control`)
  - `OBLIGACIONES`: `Pagos y Cobros` (`/commitments`), `Tarjetas` (`/credit-cards`), `Préstamos` (`/loans`)
  - `INFORMES`: `Resultados` (`/reports/income-statement/forecast`, tabs: `Proyección` | `Resumen mensual`), `Balance General` (`/reports/balance-sheet`)
  - `Footer`: `Ajustes` (`/settings`, alias `/periods`) + `Modo Oscuro / Claro`
- **[MODIFY] `frontend/src/components/Sidebar.tsx`**
  - Unificar breakpoint a `hidden lg:flex`.
  - Eliminar acordeones, `expandedGroups`, `flyoutGroupId`, `SidebarNavGroup` y `SidebarFlyout`.
  - Renderizar las 4 secciones estáticas (divisores `border-t border-border` al colapsar `w-20`), logo → `/dashboard`, CTA `Nueva Transacción` con `<Plus />` (sin `+` literal), footer con `Ajustes` y toggle de tema (sin `Cerrar Sesión` duplicado).
- **[MODIFY] `frontend/src/components/navigation/SidebarNavItem.tsx`**
  Eliminar rama `isSubItem`; usar tokens semánticos + escala `indigo-*` y `focus-visible:ring-2 focus-visible:ring-ring`.
- **[DELETE] `frontend/src/components/navigation/SidebarNavGroup.tsx`**
- **[DELETE] `frontend/src/components/navigation/SidebarFlyout.tsx`**
- **[DELETE] `frontend/src/components/FloatingActionButton.tsx`**
- **[MODIFY] `frontend/src/components/Header.tsx`**
  - `/transactions`, `/accounts`, `/categories`: buscador contextual (`Buscar transacciones...`, `Buscar cuentas...`, `Buscar categorías...`).
  - `/budgets/*`: título `Presupuesto` + Segmented Control integrado en `h-16` (`Planificación` | `Control`) en `lg+`, y sub-barra compacta debajo del header en `< lg`.
  - `/reports/income-statement*` y `/reports/forecast`: título `Resultados` + Segmented Control integrado en `h-16` (`Proyección` | `Resumen mensual`) en `lg+`, y sub-barra compacta debajo del header en `< lg`.
  - `/reports/cash-flow`: título `Flujo de Caja` + badge `Proyectado`.
  - Resto de rutas: título del módulo activo.
  - Logo móvil en `lg:hidden`.
- **[MODIFY] `frontend/src/components/layout/HeaderProfileMenu.tsx`**
  Humanizar 100% al español (_Iniciar sesión_, _Crear cuenta_, _Seguridad / Cambiar contraseña_, _Cerrar sesión_), reemplazar emojis por `KeyRound`/`LogOut` de `lucide-react`, y usar `bg-popover border-border text-popover-foreground` para soporte completo Light + Dark Mode.
- **[MODIFY] `frontend/src/components/BottomNav.tsx`**
  `lg:hidden`, 5 slots (`Inicio`, `Registro`, `[+]` elevado, `Caja`, `Más`), touch targets `min-h-12`, sin brackets arbitrarios.
- **[MODIFY] `frontend/src/components/navigation/MobileNavDrawer.tsx`**
  3 secciones (`Patrimonio y plan`: Cuentas, Categorías, Presupuesto · `Obligaciones`: Pagos y Cobros, Tarjetas, Préstamos · `Informes`: Resultados, Balance General) en grilla `grid-cols-2 gap-2.5` con `min-h-12` + footer (`Ajustes`, `Tema`, `Cerrar sesión`).

---

### 4. Separación Completa de Cuentas (`/accounts`) y Categorías (`/categories`)

- **[MODIFY] `frontend/src/app/accounts/page.tsx`**
  - Título `Cuentas` (sin _"Cuentas y Rubros"_), eliminar pestaña `Cuentas de Dinero | Categorías`.
  - Filtrar únicamente cuentas patrimoniales (`ASSET`, `LIABILITY`, `EQUITY`).
  - Mantener los 3 KPIs (_Patrimonio neto_, _Activos_, _Pasivos_), contador de inactivas propio y botón `Nueva cuenta`.
  - Abrir `<AccountModal scope="ACCOUNTS" />` y unificar copy a tuteo neutro.
- **[NEW] `frontend/src/app/categories/page.tsx`**
  - Pantalla dedicada para categorías de `INCOME` y `EXPENSE` (sin KPIs patrimoniales).
  - Control segmentado `Todas | Ingresos | Gastos` con contadores, toggle `Inactivas`, buscador contextual (`useSearch()`) y CTA `Nueva categoría`.
  - Reutiliza `<AccountsList activeTab="CATEGORIES" ... />` y abre `<AccountModal scope="CATEGORIES" />`.
- **[MODIFY] `frontend/src/components/AccountsList.tsx`**
  Etiquetas contextuales cuando `activeTab === 'CATEGORIES'` (`Agregar subcategoría`, `Desactivar categoría`, `Reactivar categoría`, `Eliminar categoría`, `Subcategoría •`, `Opciones de categoría {name}`).
- **[MODIFY] `frontend/src/components/AccountModal.tsx`**
  Prop opcional `scope?: 'ALL' | 'ACCOUNTS' | 'CATEGORIES'` (default `'ALL'`):
  - `ACCOUNTS`: título `Nueva cuenta`/`Editar cuenta`, solo `ACTIVO` y `PASIVO`.
  - `CATEGORIES`: título `Nueva categoría`/`Editar categoría`, solo `INGRESO` y `EGRESO`, oculta toggle de efectivo y saldo inicial.
- **[MODIFY] `frontend/src/app/transactions/new/page.tsx`**
  Pasar `scope="CATEGORIES"` al crear categorías de ingreso/gasto y `scope="ACCOUNTS"` al crear cuentas de dinero.

---

### 5. Eliminación de `/stats` y Nuevo Dashboard Bento (`frontend/`)

#### Eliminaciones

- **[DELETE] `frontend/src/app/stats/page.tsx`**
- **[DELETE] `frontend/src/components/PieChart.tsx`**
- **[DELETE] `frontend/src/components/IncomeStatementChart.tsx`**
- **[DELETE] `frontend/src/components/NetWorthChart.tsx`**
- **[DELETE] `frontend/src/components/stats/NetWorthChart.tsx`**
- **[DELETE] `frontend/src/tests/NetWorthChart.test.tsx`**
- **[MODIFY] `frontend/src/services/api.ts`**
  Eliminar `api.reports.statistics` y añadir `api.dashboard.summary(period?: string, timezoneOffset?: number): Promise<DashboardSummaryResponse>`.

#### Componentes Nuevos del Dashboard Bento

- **[NEW] `frontend/src/app/dashboard/page.tsx`** (Server Component wrapper)
- **[NEW] `frontend/src/components/dashboard/DashboardBentoView.tsx`** (saludo + selector `[ ‹ ] Mes Año [ › ]` + `Actual`, estado de carga/error, composición de las 4 filas)
- **[NEW] `frontend/src/components/dashboard/DashboardSkeleton.tsx`** (cero CLS)
- **[NEW] `frontend/src/components/dashboard/NetWorthHeroCard.tsx`** (Fila 1 · Col 1)
- **[NEW] `frontend/src/components/dashboard/AvailableCashCard.tsx`** (Fila 1 · Col 2 — regla `<= 3` directas o `Top 2 + Otras N cuentas`)
- **[NEW] `frontend/src/components/dashboard/MonthlyResultCard.tsx`** (Fila 1 · Col 3 — `Resultado del mes`, badge `Margen X%`, barras proporcionales `Ingresos` vs `Gastos`)
- **[NEW] `frontend/src/components/dashboard/CashFlowForecastCard.tsx`** (Fila 2 · `lg:col-span-8` — título `Flujo de Caja`, leyenda `Entradas · Salidas · Saldo acumulado`, sin línea `HOY`)
- **[NEW] `frontend/src/components/dashboard/CategoryDistributionCard.tsx`** (Fila 2 · `lg:col-span-4` — título dinámico `Gastos por categoría` / `Ingresos por categoría`, Donut Recharts + toggle en memoria)
- **[NEW] `frontend/src/components/dashboard/NetWorthEvolutionCard.tsx`** (Fila 3 · `lg:col-span-7` — título `Evolución del patrimonio`, área Recharts con gradiente Orquídea)
- **[NEW] `frontend/src/components/dashboard/BudgetExecutionCard.tsx`** (Fila 3 · `lg:col-span-5` — título `Presupuesto`, resumen y barras de ejecución)
- **[NEW] `frontend/src/components/dashboard/UpcomingObligationsCard.tsx`** (Fila 4 · `lg:col-span-6` — filtro `Todos | Tarjetas | Préstamos | Pagos`, sin enlace único engañoso, deep-link por fila)
- **[NEW] `frontend/src/components/dashboard/RecentTransactionsCard.tsx`** (Fila 4 · `lg:col-span-6` — últimos 5 movimientos + `Ver todo`)

---

### 6. Tests a Actualizar / Crear (`frontend/src/tests/`)

- **[MODIFY]** `navigation.test.ts`, `Sidebar.test.tsx`, `BottomNav.test.tsx`, `MainLayoutGuard.test.tsx`, `OnboardingWizard.test.tsx`, `AccountsList.test.tsx`, `AccountModal.test.tsx`, `accounts-default.test.tsx`
- **[NEW]** `Header.test.tsx`, `DashboardBento.test.tsx`, `CategoriesPage.test.tsx`

---

## Plan de Verificación

```bash
# 1. Auditoría de copy y smells UI
bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh \
  frontend/src/app/dashboard frontend/src/components/dashboard \
  frontend/src/app/accounts frontend/src/app/categories \
  frontend/src/components/AccountsList.tsx frontend/src/components/AccountModal.tsx \
  frontend/src/components/Sidebar.tsx frontend/src/components/Header.tsx \
  frontend/src/components/BottomNav.tsx frontend/src/components/navigation \
  frontend/src/components/layout/HeaderProfileMenu.tsx

# 2. Formato Prettier
npm run format:check

# 3. Validación completa (type-check + lint + test en shared, backend y frontend)
npm run validate
```
