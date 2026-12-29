# ContaWave — Feature Map y Guía Operativa

Mapa funcional y operativo oficial de **ContaWave**. Pensado para que desarrolladores y agentes comprendan rápidamente **cómo ejecutar la aplicación**, **qué problema resuelve cada uno de los 14 bounded contexts**, sus **invariantes contables**, sus **rutas backend/frontend** y **cómo verificar cada flujo de punta a punta en navegador**.

> **Documentos relacionados:**
>
> - Reglas arquitectónicas y quality gates: [AGENTS.md](../../AGENTS.md)
> - Sistema de diseño visual: [Manual de Marca y Sistema de Diseño UI.md](../design/Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md)
> - Ambientes de despliegue (Dokploy + Cloudflare): [environments.md](./environments.md)
> - Runbook de despliegue, migraciones y seeds: [SKILL.md](../../.agents/skills/contawave-deployment/SKILL.md)
> - Ciclo de vida de especificaciones (Agentic Factory): [specs/README.md](../specs/README.md)

---

## 1. Guía Rápida para Ejecutar la Aplicación

### 1.1 Opción A — Full Stack con Docker Compose

```bash
docker compose up -d
```

- **Frontend:** `http://localhost:3000` (configurable vía `FRONTEND_PORT`)
- **Backend API:** `http://localhost:3001` (configurable vía `BACKEND_PORT`)
- **PostgreSQL (`postgres:16-alpine`):** `localhost:5432` (configurable vía `POSTGRES_PORT`)

### 1.2 Opción B — DB en Docker + Procesos Locales (recomendado para desarrollo y E2E)

```bash
# 1. Levantar PostgreSQL, compilar shared, esperar readiness, migrar y sembrar
docker compose up -d db \
  && npm run shared:build \
  && until docker compose exec -T db pg_isready -U postgres; do sleep 1; done \
  && npm run migration:run --workspace=backend \
  && npm run db:seed --workspace=backend

# 2. En terminales separadas (o procesos en segundo plano)
npm run backend:dev    # http://127.0.0.1:3001
npm run frontend:dev   # http://localhost:3000
```

> **Dependencia crítica:** `@sistema-contable/shared` debe compilarse **antes** de arrancar `backend` o `frontend` (`npm run shared:build`). Si cambias `shared/` usando Docker dev, reinicia el contenedor `frontend`.

### 1.3 Seeds y Credenciales de Prueba

| Escenario                     | Comando                                                  | Qué crea                                                                                                                                                                                                                                                                                                       |
| :---------------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`default`** _(por defecto)_ | `npm run db:seed --workspace=backend`                    | Monedas (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`), usuario demo, plan de cuentas completo (incluyendo `Capital`, `Cuentas por Cobrar`, `Cuentas por Pagar`), 24 períodos mensuales (`2026-01` a `2027-12`), presupuestos, transacciones balanceadas, compromisos y un préstamo activo (_Préstamo Auto Itaú_). |
| **`base`**                    | `npm run db:seed --workspace=backend -- --scenario=base` | Solo monedas y usuario de prueba (plan de cuentas y períodos vacíos para probar onboarding desde cero).                                                                                                                                                                                                        |

- **Credenciales demo:** `test@sistema.com` / `password123`

> **Advertencia:** `db:seed`, `db:reset` y `db:drop` truncan/eliminan tablas. **Nunca** ejecutar contra producción.

### 1.4 Validación Técnica y Limpieza

```bash
# Quality gates del monorepo (type-check + lint + unit/integration/e2e/frontend tests)
npm run validate

# Formato
npm run format:check

# Desmontar entorno Docker de pruebas
docker compose down -v
```

### 1.5 Cómo Ejecutar Smoke / E2E Tests en Navegador

1. Levantar DB, migrar, sembrar `default`, iniciar `backend:dev` y `frontend:dev`.
2. Abrir `http://localhost:3000/login` e ingresar con `test@sistema.com` / `password123`.
   - _Nota esperada:_ antes de iniciar sesión, `auth/refresh` devuelve `401 Unauthorized` (normal sin cookie de sesión).
3. Seguir el checklist de flujos E2E de cada módulo en la [Sección 3](#3-mapa-de-módulos-14-bounded-contexts).
4. Al probar **Zona de Peligro → Restablecer datos**, el usuario queda redirigido a `/onboarding` hasta completar la configuración inicial (o ejecutar un nuevo `db:seed`).
5. Al terminar, detener `backend:dev` y `frontend:dev` y correr `docker compose down -v`.

---

## 2. Principios y Arquitectura de ContaWave

ContaWave es una plataforma de **contabilidad personal y patrimonial por partida doble**, diseñada para ofrecer el rigor de un libro mayor real con la ergonomía de una app de finanzas personales.

- **14 Bounded Contexts acíclicos + `shared/`** bajo `backend/src/` (cero `forwardRef`), cada uno con 3 capas concéntricas: `domain/` (TypeScript puro) ← `application/` (casos de uso, puertos, `TransactionManager`) ← `infrastructure/` (módulos NestJS, HTTP, TypeORM).
- **Partida Doble Estricta:** toda transacción contable cumple $\sum \text{Debe} = \sum \text{Haber}$ dentro de una transacción `SERIALIZABLE` coordinada por `TransactionManager` (`AsyncLocalStorage<EntityManager>`).
- **Eliminación Limpia (sin `REVERSED`):** no existen contra-asientos de reversión ni columna `status` en `transactions`. Los errores en asientos manuales se corrigen editando o eliminando físicamente la transacción y recalculando snapshots en cascada vía `BalanceUpdateService`.
- **Ownership de Sub-ledgers:** los asientos originados por `COMMITMENT`, `LOAN`, `CREDIT_CARD` y `BALANCE_ADJUSTMENT` pertenecen a su módulo de origen y se gestionan desde allí; no se alteran arbitrariamente desde el Libro Diario.
- **Única Fuente de Verdad (`@sistema-contable/shared`):** esquemas Zod, enums, tipos inferidos y utilidades financieras compartidos entre backend y frontend.
- **Errores puros de dominio:** la capa `application/` lanza subclases de `DomainException` traducidas globalmente a HTTP por `DomainExceptionFilter`.

---

## 3. Mapa de Módulos (14 Bounded Contexts)

| #   | Bounded Context | Razón de ser en una línea                                                                 | Prefijo API principal                     | Rutas UI clave                                                                  |
| :-- | :-------------- | :---------------------------------------------------------------------------------------- | :---------------------------------------- | :------------------------------------------------------------------------------ |
| 1   | `auth`          | Identidad, sesiones seguras (JWT + refresh cookie) y acceso                               | `/api/v1/auth`, `/api/auth`               | `/login`, `/signup`, `/forgot-password`, `/reset-password`                      |
| 2   | `onboarding`    | Puesta en marcha guiada y saldos iniciales balanceados                                    | `/api/v1/onboarding`                      | `/onboarding`                                                                   |
| 3   | `currencies`    | Catálogo multimoneda y cotizaciones por usuario                                           | `/api/currencies`                         | `/settings`                                                                     |
| 4   | `accounts`      | Plan de cuentas patrimonial (Activos, Pasivos, Patrimonio) y categorías (Ingresos/Gastos) | `/api/accounts`                           | `/accounts`, `/categories`                                                      |
| 5   | `periods`       | Calendario contable mensual continuo y snapshots de saldos                                | `/api/periods`                            | `/periods`                                                                      |
| 6   | `ledger`        | Libro Diario: única puerta de entrada de asientos por partida doble                       | `/api/transactions`                       | `/transactions`, `/transactions/new`                                            |
| 7   | `budgets`       | Planificación matricial, driver-based y control presupuestario                            | `/api/budgets`                            | `/budgets`, `/budgets/matrix`, `/budgets/control`                               |
| 8   | `commitments`   | Cuentas por cobrar/pagar informales con contactos y cuotas                                | `/api/commitments`, `/api/contacts`       | `/commitments`, `/commitments/new`, `/commitments/[id]`                         |
| 9   | `loans`         | Préstamos estructurados con capital, intereses, cargos y cronograma                       | `/api/loans`                              | `/loans`, `/loans/new`, `/loans/[id]`                                           |
| 10  | `credit-cards`  | Tarjetas de crédito, compras en cuotas, ciclos, extractos y pagos                         | `/api/credit-cards`                       | `/credit-cards`, `/credit-cards/[id]`, `/credit-cards/[id]/statements/[period]` |
| 11  | `dashboard`     | Vista ejecutiva consolidada del patrimonio y operación del mes                            | `/api/dashboard`                          | `/dashboard`                                                                    |
| 12  | `reports`       | Estados financieros, flujo proyectado, evolución patrimonial y Excel                      | `/api/reports`                            | `/reports/balance-sheet`, `/reports/income-statement`, `/reports/cash-flow`     |
| 13  | `backup`        | Portabilidad total de datos del usuario en JSON                                           | `/api/backup`                             | `/settings`                                                                     |
| 14  | `settings`      | Operaciones críticas de cuenta: reset de fábrica y borrado definitivo                     | `/api/v1/danger-zone`, `/api/danger-zone` | `/settings`                                                                     |

---

### 3.1 `auth` — Autenticación y Sesiones

- **Sentido y razón de ser:** Protege la privacidad financiera de cada usuario con aislamiento estricto por `userId`. Soporta credenciales locales, Google Sign-In, rotación de refresh tokens en cookie `HttpOnly` y recuperación/cambio de contraseña.
- **Invariantes clave:** Contraseñas con hash seguro; refresh token persistido y revocable (`logout` / `logout-all`); en `NODE_ENV=production`, `JWT_SECRET` es obligatorio.
- **Backend:** `backend/src/auth/` — `AuthController` (`POST register`, `login`, `google`, `refresh`, `logout`, `logout-all`, `change-password`, `set-password`, `forgot-password`, `reset-password`; `GET me`).
- **Frontend:** `/login`, `/signup`, `/forgot-password`, `/reset-password`.
- **Flujo E2E:** Login con `test@sistema.com` / `password123` → redirección a `/dashboard`; logout desde menú de perfil → registro de usuario nuevo en `/signup`.

### 3.2 `onboarding` — Configuración Inicial Guiada

- **Sentido y razón de ser:** Resuelve el problema de "página en blanco" para un usuario nuevo o recién reseteado: permite definir moneda base, cuentas de efectivo/banco con saldos iniciales y tarjetas en un asistente de 4 pasos, generando automáticamente el asiento contable de apertura contra `Capital`.
- **Invariantes clave:** Los saldos iniciales siempre nacen balanceados contra la cuenta del sistema `Capital` (`systemRole: 'CAPITAL'`). Mientras el usuario tiene onboarding pendiente, las rutas protegidas redirigen a `/onboarding`.
- **Backend:** `backend/src/onboarding/` — `OnboardingController` (`POST /api/v1/onboarding/complete`).
- **Frontend:** `/onboarding`.
- **Flujo E2E:** Usuario nuevo (o tras `reset-data`) → elegir moneda base `PYG`, crear `Efectivo` y cuenta bancaria con saldos iniciales, omitir o cargar tarjetas → confirmar `Saldos iniciales de onboarding` en `/dashboard` y `/accounts`.

### 3.3 `currencies` — Monedas y Tipos de Cambio

- **Sentido y razón de ser:** Permite llevar cuentas, préstamos y tarjetas en distintas divisas (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`) y consolidar reportes en la moneda base del usuario usando su propia tasa de cambio.
- **Invariantes clave:** `CurrenciesModule.onApplicationBootstrap()` garantiza la existencia del catálogo base. Las tasas se personalizan por usuario (`upsertUserRate`) sin alterar a otros usuarios.
- **Backend:** `backend/src/currencies/` — `CurrencyController` (`GET /api/currencies`, `PUT /api/currencies/:id/rate`).
- **Frontend:** Sección _Tipos de Divisas / Cambio_ en `/settings`.
- **Flujo E2E:** Modificar tasa de `USD`, guardar, recargar `/settings` y confirmar persistencia.

### 3.4 `accounts` — Plan de Cuentas y Categorías

- **Sentido y razón de ser:** Define la estructura del patrimonio y el estado de resultados del usuario. En UI se divide en dos vistas para reducir fricción cognitiva: `/accounts` (cuentas patrimoniales: `ASSET`, `LIABILITY`, `EQUITY`) y `/categories` (cuentas de resultado: `INCOME`, `EXPENSE`).
- **Invariantes clave:** Cuentas del sistema (`CAPITAL`, `ACCOUNTS_RECEIVABLE`, `ACCOUNTS_PAYABLE`) protegen los sub-ledgers y no deben quedar huérfanas. Los ajustes directos de saldo generan un asiento `BALANCE_ADJUSTMENT` (`POST :id/adjust-balance`) en lugar de mutar números sin respaldo.
- **Backend:** `backend/src/accounts/` — `AccountController` (`GET /api/accounts`, `GET summary`, `POST /`, `PATCH :id`, `POST :id/adjust-balance`, `DELETE :id`).
- **Frontend:** `/accounts`, `/categories`.
- **Flujo E2E:** Crear cuenta de Activo (`PYG`, caja/banco) → recargar → editar nombre → eliminar. Repetir con una categoría de Gasto en `/categories`.

### 3.5 `periods` — Períodos Contables y Snapshots

- **Sentido y razón de ser:** Organiza la contabilidad en meses calendario continuos (sin ejercicios fiscales rígidos) y mantiene snapshots precalculados (`account_period_balances`) que aceleran los reportes y garantizan arrastre exacto de saldos de apertura y cierre.
- **Invariantes clave:** Cada asiento asegura su período correspondiente (`EnsurePeriodService`). Todo cambio en asientos o estados propaga saldos hacia adelante con `BalanceUpdateService`.
- **Backend:** `backend/src/periods/` — `PeriodController` (`GET /api/periods`, `POST ensure`, `PATCH :id`).
- **Frontend:** `/periods`.
- **Flujo E2E:** Verificar la línea temporal de períodos, usar `Asegurar Período` / `Reconstruir Saldos` según necesidad. _(Ver observación UX en la Sección 4: la UI actual presenta los períodos como `Continuo` y no expone botones de Cerrar/Reabrir aunque `PATCH /api/periods/:id` existe en el backend)._

### 3.6 `ledger` — Libro Diario (Asientos Contables)

- **Sentido y razón de ser:** Es el corazón contable del sistema. Registra toda variación patrimonial mediante asientos balanceados, ofreciendo tanto _Transacción Rápida_ (para uso diario) como _Asiento Libre_ (partida doble completa con múltiples líneas Debe/Haber).
- **Invariantes clave:** $\sum \text{Debe} = \sum \text{Haber}$; ejecución `SERIALIZABLE`; edición/eliminación física limpia con recálculo en cascada (`BalanceUpdateService`); respeto por el ownership de asientos originados por sub-ledgers.
- **Backend:** `backend/src/ledger/` — `LedgerController` (`GET /api/transactions`, `POST /`, `GET :id`, `PUT :id`, `DELETE :id`). También aloja `SystemAccountService` para resolución acíclica de cuentas del sistema.
- **Frontend:** `/transactions`, `/transactions/new`.
- **Flujo E2E:** En `/transactions/new` → _Asiento Libre_, crear asiento balanceado → recargar `/transactions` → editar concepto → recargar → eliminar → confirmar ausencia.

### 3.7 `budgets` — Planificación y Control Presupuestario

- **Sentido y razón de ser:** Permite proyectar ingresos y gastos en una matriz multimensual (rolling), aplicar drivers/reglas de crecimiento, tomar baseline histórico real y comparar lo presupuestado contra lo ejecutado para tomar decisiones antes de fin de mes.
- **Invariantes clave:** Las partidas se guardan por lote (`batch-update`), se vinculan a cuentas de resultado y períodos específicos, y alimentan tanto el control mensual como las proyecciones de caja y resultados.
- **Backend:** `backend/src/budgets/` — `BudgetController` (`GET/PUT matrix`, `POST matrix/extend`, `DELETE matrix/row`, `POST matrix/apply-driver`, `POST matrix/baseline-actuals`, `GET control`, `POST control/transfer`, `GET summary`, `GET/PUT by-period/:periodId`, `POST copy-previous`, `POST replicate`, `GET execution-report`).
- **Frontend:** `/budgets` (redirige a `/budgets/matrix`), `/budgets/matrix`, `/budgets/control`.
- **Flujo E2E:** Editar una celda en `/budgets/matrix`, pulsar `Guardar Todo`, recargar para confirmar persistencia y verificar el nuevo monto en `/budgets/control` y `/reports/cash-flow`.

### 3.8 `commitments` — Pagos y Cobros (Compromisos)

- **Sentido y razón de ser:** Gestiona deudas y acreencias informales o recurrentes con personas/proveedores (`Me deben` / `Debo`) usando un directorio de contactos y cuotas con fechas de vencimiento. Evita llevar estos saldos "en la cabeza" o en hojas sueltas.
- **Invariantes clave:** Todo compromiso y liquidación impacta las cuentas de control (`ACCOUNTS_RECEIVABLE` / `ACCOUNTS_PAYABLE`) mediante asientos de tipo `COMMITMENT`. Soporta cobros/pagos parciales o totales, condonaciones (`forgive`), reprogramación de vencimientos y eliminación de liquidaciones desde el módulo.
- **Backend:** `backend/src/commitments/` — `CommitmentController` (`/api/commitments`: CRUD, `installments/:id/settle`, `forgive`, `PATCH installments/:id`, `DELETE settlements/:id`, alta/baja de cuotas) y `ContactController` (`/api/contacts`).
- **Frontend:** `/commitments`, `/commitments/new`, `/commitments/[id]`, además de alias `/compromisos`, `/compromisos/nuevo`.
- **Flujo E2E:** Crear contacto y compromiso de 1 cuota en `/commitments/new` → abrir `/commitments/[id]` → liquidar cuota desde `Banco Principal` → recargar y confirmar estado `Saldado` y asiento vinculado.

### 3.9 `loans` — Cartera de Préstamos

- **Sentido y razón de ser:** Modela préstamos formales con cronograma de amortización, separando **capital** (reduce el pasivo), **intereses y cargos** (gasto financiero) y ajustes/cargos extra por cuota.
- **Invariantes clave:** Cada pago genera un asiento compuesto y una asignación (`loan_payment_allocations`) ligada al cronograma. Los pagos se revierten eliminando la asignación desde el propio módulo (`DELETE allocations/:id`), manteniendo consistencia del saldo pendiente.
- **Backend:** `backend/src/loans/` — `LoanController` (`/api/loans`: CRUD, `POST installments/:id/pay`, `DELETE allocations/:id`, `PATCH :id/plan`).
- **Frontend:** `/loans`, `/loans/new`, `/loans/[id]`, `/loans/[id]/edit`, además de alias `/prestamos`, `/prestamos/nuevo`.
- **Flujo E2E:** Abrir un préstamo en `/loans/[id]` → pagar una cuota pendiente desde `Banco Principal` → recargar y confirmar reducción de _Capital Pendiente_ y cuota marcada `Pagada`.

### 3.10 `credit-cards` — Tarjetas de Crédito y Extractos

- **Sentido y razón de ser (Modelo Mental — leer antes de modificar este módulo):**
  Tarjetas de Crédito **NO** es un ERP paralelo ni un sistema rígido que le imponga burocracia o tareas pendientes al usuario. Es una capa liviana de **4 ayudas puntuales encima de una cuenta común de Pasivo en el Libro Diario**:
  1. **El Libro Diario es la única fuente de verdad:** debajo de cada tarjeta vive una cuenta normal de deuda (Pasivo). Cada compra suma deuda, cada pago resta deuda y cada ajuste de saldo suma o resta un delta contra una categoría (`Otros`, etc.) o `Capital`. Si el usuario crea, edita o borra un movimiento pasado, los saldos y extractos se recalculan en cascada **en silencio**, sin flags pegajosos ni burocracia retroactiva.
  2. **Cortes por fecha (Extractos):** agrupa los movimientos entre una fecha de cierre y la siguiente para mostrar cuánto viene en el resumen del mes y cuándo vence.
  3. **Cuotas:** permite registrar una compra financiada proyectando cuánto cae en cada resumen futuro sin duplicar el gasto en el Libro Diario.
  4. **Cierre rápido y Plan de Pagos:** permite confirmar fechas del resumen, cargar comisiones/intereses del banco, ajustar el saldo actual cuando haya diferencia contra el banco y planificar cuánto se va a pagar mes a mes.
- **Principio anti-sobreingeniería:** antes de agregar estados intermedios, alertas bloqueantes, flags persistidos en BD o acoplamientos desde `ledger` hacia `credit-cards`, validar si el problema ya se resuelve dejando que el Libro Diario recalcule y que el usuario ajuste su saldo actual cuando lo necesite (igual que en cualquier cuenta de efectivo o banco).
- **Invariantes clave:** La tarjeta está respaldada por una cuenta contable de Pasivo; los consumos en cuotas proyectan vencimientos futuros sin duplicar el gasto, y los pagos reducen el pasivo desde una cuenta de efectivo/banco.
- **Backend:** `backend/src/credit-cards/` — `CreditCardController` (`/api/credit-cards`: CRUD, `archive`, `reactivate`, `installment-plans` + `decay`/`refund`/`undo-termination`, `payments`, `refunds`, `transactions/:txId/cycle-override`, `statements/:period/close`, `GET/PUT payment-plan`).
- **Frontend:** `/credit-cards`, `/credit-cards/[id]`, `/credit-cards/[id]/statements/[period]`, además de alias `/tarjetas`, `/tarjetas/[id]`, `/tarjetas/[id]/extractos/[period]`.
- **Flujo E2E:** Crear tarjeta en `/credit-cards` → abrir detalle → registrar compra en 1 cuota → recargar y confirmar saldo actualizado, crédito disponible reducido y movimiento visible en extracto.

### 3.11 `dashboard` — Resumen Ejecutivo

- **Sentido y razón de ser:** Ofrece en una sola pantalla el pulso financiero del usuario: patrimonio neto, efectivo disponible, resultado del mes, flujo de caja, gastos por categoría, avance del presupuesto, próximos vencimientos y últimos movimientos.
- **Invariantes clave:** Módulo de solo lectura (CQRS-lite) que agrega información de múltiples contextos sin duplicar reglas contables.
- **Backend:** `backend/src/dashboard/` — `DashboardController` (`GET /api/dashboard/summary?period=&timezoneOffset=`).
- **Frontend:** `/dashboard`.
- **Flujo E2E:** Verificar que KPIs y gráficos cargan con cifras consistentes respecto al Libro Diario y Plan de Cuentas.

### 3.12 `reports` — Reportes Financieros y Exportación Excel

- **Sentido y razón de ser:** Convierte los asientos contables en información analítica y proyectiva confiable: Balance General (_Por Período_, _A la Fecha_, _Comparativo_), Estado de Resultados (_Real_, _Proyectado_, _Real vs. Proyectado_), Flujo de Caja Proyectado, Evolución Patrimonial, reconstrucción de balances y exportación Excel (formato _RealByte_).
- **Invariantes clave:** El Balance General siempre debe mostrar estado cuadrado ($\text{Activo} = \text{Pasivo} + \text{Patrimonio}$). Los cálculos usan los snapshots de `periods` y proyecciones de `budgets`/sub-ledgers.
- **Backend:** `backend/src/reports/` — `ReportsController` (`GET /api/reports/balance-sheet`, `income-statement`, `income-statement/real-vs-projected`, `cash-flow/real-vs-projected`, `net-worth-evolution`, `excel`; `POST reconstruct-balances`).
- **Frontend:** `/reports/balance-sheet`, `/reports/income-statement`, `/reports/income-statement/forecast`, `/reports/cash-flow`, `/reports/forecast` (redirige a `/reports/cash-flow`).
- **Flujo E2E:** Alternar vistas en Balance General (verificando _Cuadrado_), cambiar período en Estado de Resultados, verificar proyección en Flujo de Caja y descargar `.xlsx` desde `/settings`.

### 3.13 `backup` — Copias de Seguridad Portables

- **Sentido y razón de ser:** Permite al usuario exportar la totalidad de su información contable en un archivo JSON portable y restaurarla cuando lo necesite, evitando lock-in y facilitando migraciones o respaldos preventivos antes de operaciones críticas.
- **Invariantes clave:** Exportación e importación acotadas estrictamente al `userId` autenticado.
- **Backend:** `backend/src/backup/` — `BackupController` (`GET /api/backup/export`, `POST /api/backup/import`).
- **Frontend:** Sección _Respaldo e Informes_ en `/settings`.
- **Flujo E2E:** Ejecutar _Exportar_ en `/settings` y confirmar descarga de `BackupContable-YYYY-MM-DD.json` (`HTTP 200`).

### 3.14 `settings` — Zona de Peligro y Ciclo de Vida de Cuenta

- **Sentido y razón de ser:** Centraliza las operaciones destructivas e irreversibles sobre la cuenta del usuario (_Restablecer datos de fábrica_ y _Eliminar cuenta permanentemente_), exigiéndole confirmación textual explícita y contraseña antes de proceder.
- **Invariantes clave:** Conserva por compatibilidad de rutas los prefijos `@Controller(['api/v1/danger-zone', 'api/danger-zone'])` tras el refactor de Spec 026 (renombrado interno `danger-zone` → `settings`). `delete-account` revoca sesiones y limpia la cookie de refresh.
- **Backend:** `backend/src/settings/` — `DangerZoneController` (`POST reset-data`, `POST delete-account`).
- **Frontend:** `/settings` (sección _Zona de Peligro_).
- **Flujo E2E:** Ejecutar _Restablecer Datos_ confirmando `RESTABLECER DATOS` + contraseña → redirección a `/onboarding` → completar en `₲ 0` → confirmar `/accounts` y `/transactions` vacíos.

---

## 4. Registro de Verificación E2E en Navegador (Spec 026)

Verificación ejecutada en navegador real el **2026-12-26** contra `http://localhost:3000` (backend `http://localhost:3001`, `postgres:16-alpine` con 16 migraciones y seed `default`):

| Bounded Context / Flujo                            | Estado    | Resumen de lo verificado con escritura/persistencia real                                                                                                     | Errores HTTP ≥ 400 / Consola                       |
| :------------------------------------------------- | :-------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------- |
| `auth` (login / logout / register)                 | `PASS`    | Login `test@sistema.com`, logout desde perfil, registro de `e2e.onboarding@sistema.com` (`204`).                                                             | Solo `401` pre-login en `auth/refresh` (esperado). |
| `accounts` (`/accounts` y `/categories`)           | `PASS`    | CRUD completo (crear → recargar → editar → recargar → eliminar) tanto en cuentas de Activo como en categorías de Gasto.                                      | `0`                                                |
| `ledger` (`/transactions/new` → `/transactions`)   | `PASS`    | _Asiento Libre_ balanceado: crear → recargar → editar concepto → recargar → eliminar → confirmar ausencia.                                                   | `0`                                                |
| `periods` (`/periods`)                             | `PARTIAL` | Listado de 24 períodos (`2026`/`2027`) con badge `Continuo` y acciones `Reconstruir Saldos` / `Asegurar Período`. No hay botones Cerrar/Reabrir en UI.       | `0`                                                |
| `budgets` (`/budgets/matrix` → `/budgets/control`) | `PASS`    | Edición de celda (`Supermercado`, Ene 2027), `Guardar Todo` (`PUT 200`), persistencia tras recarga y reflejo en `/budgets/control`.                          | `0`                                                |
| `dashboard` (`/dashboard`)                         | `PASS`    | KPIs patrimoniales y gráficos renderizados con datos reales.                                                                                                 | `0`                                                |
| `reports` (Balance, ER, Cash Flow, Excel)          | `PASS`    | Alternancia _Por Período / A la Fecha / Comparativo_ (_Cuadrado_), cambio de período en ER, proyección en Cash Flow y descarga `.xlsx` (`200`).              | `0`                                                |
| `commitments` (`/commitments` → `[id]`)            | `PASS`    | Creación de contacto y compromiso de 1 cuota (`201`), liquidación desde `Banco Principal` (`201`), recarga confirmando `Saldado` y asiento vinculado.        | `0`                                                |
| `loans` (`/loans` → `[id]`)                        | `PASS`    | Pago de cuota #2 vencida de _Préstamo Auto Itaú_ (`201`), recarga confirmando capital reducido y cuota `Pagada`.                                             | `0`                                                |
| `credit-cards` (`/credit-cards` → `[id]`)          | `PASS`    | Alta de tarjeta `Visa E2E` (`201`), registro de compra en 1 cuota (`₲ 150.000`), recarga confirmando saldo, disponible y extracto.                           | `0`                                                |
| `currencies` (`/settings`)                         | `PASS`    | Actualización de tasa `USD` (`7500` → `7550`, `PUT 200`) y persistencia tras recarga.                                                                        | `0`                                                |
| `backup` (`/settings`)                             | `PASS`    | Exportación de `BackupContable-2026-12-26.json` (`GET 200`).                                                                                                 | `0`                                                |
| `settings` (_Zona de Peligro_)                     | `PASS`    | `reset-data` (`POST 201`) con confirmación textual + contraseña → redirección a `/onboarding` → estado limpio verificado.                                    | `0`                                                |
| `onboarding` (`/onboarding` → `/dashboard`)        | `PASS`    | Wizard completo de 4 pasos (`PYG`, 2 cuentas con saldos iniciales `₲ 3.000.000`, `POST 204`) y asiento de apertura verificado en `/dashboard` y `/accounts`. | `0`                                                |

### Observaciones menores de UX detectadas

1. **`/periods` sin controles de Cerrar/Reabrir en UI:** el backend expone `PATCH /api/periods/:id`, pero la interfaz actual muestra todos los períodos como `Continuo` y solo ofrece `Reconstruir Saldos` y `Asegurar Período`.
2. **`/onboarding` sin botón de salida:** cuando un usuario autenticado está pendiente de onboarding (p. ej. tras _Restablecer Datos_), `/onboarding` no muestra _Cerrar sesión_ y navegar a `/signup` redirige de vuelta a `/onboarding` hasta completar el wizard.
