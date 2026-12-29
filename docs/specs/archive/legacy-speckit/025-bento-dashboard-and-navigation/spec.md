# Feature Specification: Dashboard Bento, Reorganización de Navegación y Separación de Cuentas y Categorías

**Feature Branch**: `025-bento-dashboard-and-navigation`

**Created**: 2026-12-18

**Status**: Approved for Implementation

**Visual Prototype**: [artifacts/contawave-ui-mock.html](./artifacts/contawave-ui-mock.html)

**Technical Plan**: [plan.md](./plan.md)

**API Contracts**: [contracts/dashboard-api.md](./contracts/dashboard-api.md)

**UX Audit & Research**: [research.md](./research.md)

---

## Resumen Ejecutivo

Rediseño integral del punto de entrada y la arquitectura de información de **ContaWave**:

1. **Eliminación total del módulo Estadísticas (`/stats`)**: se elimina la ruta frontend `/stats`, sus gráficos antiguos y el endpoint HTTP `GET /api/reports/statistics` (devolviendo `404`).
2. **Nuevo Dashboard Bento (`/dashboard`)**: pantalla principal tras iniciar sesión y completar el onboarding, alimentada por un único endpoint agregado `GET /api/dashboard/summary` con contratos compartidos en `@sistema-contable/shared`.
3. **Menú Desktop 100% plano (cero sub-niveles colapsables)**: se eliminan acordeones (`SidebarNavGroup`) y flyouts (`SidebarFlyout`), promoviendo **Flujo de Caja** a pilar de primer nivel en _Planificación_ e integrando pestañas contextuales dentro del `Header` global (`0px` de alto vertical perdidos en vistas matriciales).
4. **Navegación Mobile reinventada (`< lg`)**: corrección del doble menú en tablets (unificando breakpoints `hidden lg:flex` vs `lg:hidden`), eliminación del `FloatingActionButton` redundante y rediseño de `BottomNav` + `MobileNavDrawer`.
5. **Separación completa de `Cuentas` (`/accounts`) y `Categorías` (`/categories`)**: se elimina el tab mezclado en _"Cuentas y Rubros"_; `Cuentas` gestiona únicamente cuentas patrimoniales (Activos, Pasivos, Patrimonio) y `Categorías` se convierte en una pantalla independiente dedicada a categorías de Ingresos y Gastos (manteniendo intacta la contabilidad de partida doble en backend).

---

## User Scenarios & Testing

### User Story 1 - Dashboard Bento como Pantalla Principal (`/dashboard`) (Priority: P1)

Como usuario de ContaWave, quiero entrar directamente a un Dashboard Bento claro, sobrio y escaneable que me muestre mi patrimonio neto, efectivo disponible real, resultado del mes, flujo de caja, distribución de gastos/ingresos, evolución patrimonial, estado del presupuesto, próximos vencimientos de todos los módulos y últimos movimientos en una sola vista.

**Acceptance Scenarios**:

1. **Given** un usuario autenticado con onboarding completo, **When** inicia sesión o accede a `/` o completa `/onboarding` sin `postOnboardingTarget`, **Then** es redirigido a `/dashboard` (y hacer clic en el logo del Sidebar navega a `/dashboard`).
2. **Given** el usuario está en `/dashboard`, **When** cambia el período con el selector mensual `[ ‹ ] Diciembre 2026 [ › ]` (y botón `Actual` cuando no está en el mes vigente), **Then** el dashboard consulta `GET /api/dashboard/summary?period=YYYY-MM` y actualiza los KPIs, gráficos y listas del mes seleccionado.
3. **Given** la Fila 1 del Bento (`grid-cols-1 md:grid-cols-3 gap-4`), **Then** se muestran 3 tarjetas equilibradas en peso visual:
   - **Patrimonio neto** (Hero `bg-brand-gradient`): cifra heroica, badge de variación interanual `%`, y desglose Activos vs. Pasivos.
   - **Efectivo disponible**: total real disponible en efectivo y bancos + enlace `Cuentas →` (`/accounts`). Si el usuario tiene `1..3` cuentas líquidas, muestra todas; si tiene `>= 4`, muestra las **Top 2 cuentas por saldo** más una 3.ª fila clicable **`Otras N cuentas`** con la suma exacta del resto (garantizando altura fija y suma exacta al total). Sin fórmulas opacas de "meses de respaldo" ni metas inventadas.
   - **Resultado del mes**: cifra heroica del resultado neto (`+` emerald / `-` rose), badge **`Margen X%`** (nunca usar las palabras _"Balance"_ ni _"Ahorro"_) y barras horizontales proporcionales comparando **Ingresos** vs. **Gastos**.
4. **Given** la Fila 2 del Bento (`lg:col-span-8` + `lg:col-span-4`), **Then**:
   - **Flujo de Caja**: título limpio `Flujo de Caja` (sin `(6 meses)` ni subtítulo verboso), leyenda **`Entradas` · `Salidas` · `Saldo acumulado`** (sin `+ Deuda`), barras sólidas para meses pasados/actual y translúcidas para meses futuros + línea de saldo acumulado, **sin línea vertical flotante `HOY`** (solo resalte del mes actual en el eje X), y enlace `Abrir matriz` → `/reports/cash-flow`.
   - **Donut de categorías**: título dinámico **`Gastos por categoría`** / **`Ingresos por categoría`** según el control segmentado `Gastos | Ingresos` (sin subtítulo redundante), alternando instantáneamente en memoria sin re-fetch.
5. **Given** la Fila 3 del Bento (`lg:col-span-7` + `lg:col-span-5`), **Then**:
   - **Evolución del patrimonio**: título limpio sin `(12 meses)` ni subtítulo verboso, badge `%`, gráfico de área con gradiente Orquídea, tooltip con Patrimonio neto / Activos / Pasivos, y enlace `Ver balance` → `/reports/balance-sheet`.
   - **Presupuesto**: resumen ejecutado vs. planificado, barras de progreso por categoría (`indigo-600`, `amber-500` ≥ 85%, `rose-500` > 100%) y enlace `Control` → `/budgets/control` (o empty state con CTA `Planificar mes` → `/budgets/matrix`).
6. **Given** la Fila 4 del Bento (`lg:col-span-6` + `lg:col-span-6`), **Then**:
   - **Próximos vencimientos**: encabezado con contador de pendientes y chips de filtro (`Todos | Tarjetas | Préstamos | Pagos`), **sin enlace único engañoso hacia Pagos y Cobros**. Cada fila muestra origen (`Tarjeta`, `Préstamo`, `Pago`, `Cobro`), urgencia (`Vencido`, `Hoy`, `En X días`), monto tabular y navega directamente a `/credit-cards/:id`, `/loans/:id` o `/commitments/:id`.
   - **Últimos movimientos**: últimos 5 registros con enlace `Ver todo` → `/transactions` y empty state con CTA `Registrar movimiento` → `/transactions/new`.

---

### User Story 2 - Eliminación Total de `/stats` (Priority: P1)

Como usuario y mantenedor de ContaWave, quiero eliminar el módulo obsoleto de Estadísticas para evitar código muerto y pantallas redundantes con el nuevo Dashboard Bento.

**Acceptance Scenarios**:

1. **Given** el usuario navega a `/stats`, **Then** Next.js responde `404` (ruta eliminada).
2. **Given** una petición HTTP a `GET /api/reports/statistics`, **Then** el backend responde `404` (endpoint eliminado de `ReportsController`; `GetCategoryStatisticsUseCase` permanece interno para `GetDashboardSummaryUseCase`).
3. **Given** el árbol de componentes frontend, **Then** no existen referencias ni archivos huérfanos de `app/stats/page.tsx`, `components/PieChart.tsx`, `components/IncomeStatementChart.tsx`, `components/NetWorthChart.tsx`, `components/stats/NetWorthChart.tsx` ni `api.reports.statistics`.

---

### User Story 3 - Menú Desktop 100% Plano y Header Contextual sin Pérdida de Altura (Priority: P1)

Como usuario de escritorio, quiero un menú lateral limpio, plano, intuitivo y sin sub-niveles desplegables, donde **Flujo de Caja** tenga protagonismo y las vistas matriciales conserven el 100% de su alto útil.

**Acceptance Scenarios**:

1. **Given** la barra lateral Desktop (`hidden lg:flex`), **Then** renderiza **cero acordeones y cero flyouts**, con 4 secciones estáticas planas:
   - **PRINCIPAL:** `Inicio` (`/dashboard`), `Transacciones` (`/transactions`), `Cuentas` (`/accounts`), `Categorías` (`/categories`).
   - **PLANIFICACIÓN:** `Flujo de Caja` (`/reports/cash-flow`), `Presupuesto` (`/budgets/matrix`).
   - **OBLIGACIONES:** `Pagos y Cobros` (`/commitments`), `Tarjetas` (`/credit-cards`), `Préstamos` (`/loans`).
   - **INFORMES:** `Resultados` (`/reports/income-statement/forecast`), `Balance General` (`/reports/balance-sheet`).
   - **Footer fijo:** `Ajustes` (`/settings`, alias `/periods`) y `Modo Oscuro / Claro` (sin botón duplicado de `Cerrar sesión`, consolidado en español dentro de `HeaderProfileMenu`).
2. **Given** el usuario colapsa el Sidebar (`w-20`), **Then** los títulos de sección se reemplazan por divisores sutiles `border-t border-border`, se conserva el estado en `localStorage` y todos los ítems siguen accesibles en 1 clic sin flyouts.
3. **Given** el usuario navega a **Presupuesto** (`/budgets/matrix` o `/budgets/control`), **Then** el `Header` (`h-16`) reemplaza el buscador inactivo por título `Presupuesto` + control segmentado **`Planificación` | `Control`**, con `0px` de alto vertical perdidos en la matriz.
4. **Given** el usuario navega a **Resultados** (`/reports/income-statement/forecast` o `/reports/income-statement`), **Then** el `Header` (`h-16`) reemplaza el buscador inactivo por título `Resultados` + control segmentado **`Proyección` | `Resumen mensual`**, con `0px` de alto vertical perdidos en la matriz.
5. **Given** el usuario navega a **Flujo de Caja** (`/reports/cash-flow`), **Then** el `Header` muestra título `Flujo de Caja` + badge `Proyectado` (sin el anglicismo _Rolling Forecast_).
6. **Given** el usuario navega a `/transactions`, `/accounts` o `/categories`, **Then** el `Header` muestra el buscador contextual con placeholder específico (`Buscar transacciones...`, `Buscar cuentas...`, `Buscar categorías...`).
7. **Given** el usuario abre `HeaderProfileMenu`, **Then** toda la interfaz está en español neutro (_Seguridad / Cambiar contraseña_, _Cerrar sesión_, _Iniciar sesión_, _Crear cuenta_) con íconos `lucide-react` y soporte Light + Dark Mode.

---

### User Story 4 - Navegación Mobile Reinventada (Priority: P1)

Como usuario móvil y de tablet, quiero una barra inferior clara enfocada en los flujos clave y un menú `"Más"` bien organizado, sin menús duplicados ni botones `+` superpuestos.

**Acceptance Scenarios**:

1. **Given** un viewport tablet (`640px`–`1023px`), **Then** solo se renderiza la navegación móvil (`BottomNav`), nunca `Sidebar` y `BottomNav` al mismo tiempo (`Sidebar` usa `hidden lg:flex`, `BottomNav` y `MobileNavDrawer` usan `lg:hidden`).
2. **Given** cualquier pantalla móvil (`< 1024px`) excepto `/transactions/new`, **Then** `BottomNav` muestra exactamente 5 slots con área táctil `min-h-12`: **`Inicio`** (`/dashboard`), **`Registro`** (`/transactions`), **`[ + ]`** elevado (`/transactions/new`), **`Caja`** (`/reports/cash-flow`) y **`Más`**.
3. **Given** el usuario está en `/transactions` en móvil, **Then** NO existe un `FloatingActionButton` superpuesto sobre `BottomNav`.
4. **Given** el usuario toca **`Más`**, **Then** se abre `MobileNavDrawer` con grilla táctil de 2 columnas en 3 grupos:
   - **Patrimonio y plan:** `Cuentas`, `Categorías`, `Presupuesto`
   - **Obligaciones:** `Pagos y Cobros`, `Tarjetas`, `Préstamos`
   - **Informes:** `Resultados`, `Balance General`
   - **Footer compacto:** `Ajustes`, `Cambiar tema`, `Cerrar sesión`.
5. **Given** el usuario entra a `Presupuesto` o `Resultados` en móvil (`< lg`), **Then** aparece una sub-barra compacta debajo del header móvil con el control segmentado (`Planificación | Control` o `Proyección | Resumen mensual`).

---

### User Story 5 - Separación Completa de Cuentas (`/accounts`) y Categorías (`/categories`) (Priority: P1)

Como usuario de ContaWave, quiero gestionar mis cuentas patrimoniales (efectivo, bancos, inversiones, deudas) en una pantalla y mis categorías de ingresos y gastos en otra pantalla separada, sin mezclar KPIs patrimoniales con categorías ni tipos incorrectos en el modal de creación.

**Acceptance Scenarios**:

1. **Given** el usuario entra a `/accounts`, **Then** ve el título **`Cuentas`**, los 3 KPIs patrimoniales (_Patrimonio neto_, _Activos_, _Pasivos_), únicamente cuentas de tipo `ASSET`, `LIABILITY` (y `EQUITY` si aplica), sin pestaña interna de `Categorías`, y botón `Nueva cuenta`.
2. **Given** el usuario abre el modal desde `/accounts`, **Then** `AccountModal` (`scope="ACCOUNTS"`) muestra título `Nueva cuenta` / `Editar cuenta` y únicamente las opciones **Activo** y **Pasivo**.
3. **Given** el usuario entra a `/categories`, **Then** ve el título **`Categorías`**, **sin** KPIs de Patrimonio Neto/Activos/Pasivos, un filtro segmentado **`Todas | Ingresos | Gastos`** con contadores, toggle de inactivas, botón `Nueva categoría` y sus categorías de `INCOME` y `EXPENSE` con soporte de subcategorías y navegación a `/transactions?accountId=...`.
4. **Given** el usuario abre el modal desde `/categories`, **Then** `AccountModal` (`scope="CATEGORIES"`) muestra título `Nueva categoría` / `Editar categoría`, label `Nombre de la categoría` y únicamente las opciones **Ingreso** y **Gasto**, ocultando los campos de cuenta líquida y saldo inicial.
5. **Given** el usuario abre el menú contextual de una fila en `/categories`, **Then** todas las acciones usan terminología de categoría (`Agregar subcategoría`, `Desactivar categoría`, `Reactivar categoría`, `Eliminar categoría`) en lugar de "cuenta".
6. **Given** la base de datos y las transacciones existentes, **Then** no se requiere ninguna migración destructiva; ambos módulos siguen operando sobre el modelo contable unificado de partida doble.

---

## Estándares Visuales, de Copy y Quality Gates (Obligatorios)

- **Manual de Marca (`docs/Manual de Marca y Sistema de Diseño UI.md`):**
  - Fuente `Plus Jakarta Sans`; cifras monetarias y porcentajes en `font-bold tracking-tight tabular-nums`.
  - Light Mode (`#FBF9FE` / `#FFFFFF` / `#231238`) y Dark Mode Neutro Slate (`#020617` / `#0F172A` / `#1E293B`), reservando la escala `indigo-*` (Orquídea) y `bg-brand-gradient` para acentos, estados activos, CTA principal y Hero Card.
  - Prohibido usar `bg-primary` / `border-primary` para acentos en Light Mode (en `globals.css` `--primary` es `#231238`, casi negro).
  - Prohibido usar brackets arbitrarios de Tailwind (`w-[...]`, `text-[...]`, `bg-[#...]`) y colores HEX hardcodeados.
  - Touch targets `>= 44px` (`min-h-11` / `min-h-12`) en móvil y `focus-visible:ring-2 focus-visible:ring-ring`.
- **Copy Humanizado (`.agents/skills/ux-copy-humanizer/SKILL.md`):**
  - Español neutro con tuteo sobrio consistente (`Registra`, `Revisa`, `Agrega`, `Tienes`).
  - Cero anglicismos (`Rolling Forecast`, `Runway`, `Preview`, `Sign Out`), cero signos `+` literales junto a íconos `<Plus />`, cero subtítulos verbosos que expliquen lo obvio.
- **Definition of Done (`AGENTS.md`):**
  - `bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh ...` sin smells pendientes.
  - `npm run format:check` en verde.
  - `npm run validate` (`type-check && lint && test`) al 100% en verde.
