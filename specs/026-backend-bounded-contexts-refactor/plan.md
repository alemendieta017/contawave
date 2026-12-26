# Plan de Implementación: Refactorización del Backend a Bounded Contexts + Clean Architecture (DIP) + Tests Espejo 1:1

**Feature Spec**: [spec.md](./spec.md)  
**Task Checklist**: [tasks.md](./tasks.md)

---

## Arquitectura Objetivo

### Regla de Dependencias Concéntricas (por cada Bounded Context)

```mermaid
flowchart LR
    INFRA["infrastructure/\n(Controllers, DTOs, Entities,\nMappers, TypeORM Repos/Queries,\nModule DI Wiring)"]
    APP["application/\n(Use Cases, App Services,\nQuery Ports, Output Ports)\n— NO TypeORM, NO Entities,\nNO HTTP Exceptions —"]
    DOM["domain/\n(Pure Models, Calculators,\nDomain Exceptions,\nRepository Ports)\n— 100% Pure TypeScript —"]

    INFRA --> APP
    INFRA --> DOM
    APP --> DOM
```

### Grafo de Dependencias entre Bounded Contexts (100% Acíclico — Cero `forwardRef`)

```mermaid
flowchart TD
    shared["shared/ (TransactionManager, DomainExceptions,\nDomainExceptionFilter, Database, Mail, ZodPipe, DateUtils)"]
    currencies["currencies/"]
    auth["auth/"]
    periods["periods/"]
    accounts["accounts/"]
    ledger["ledger/"]
    commitments["commitments/"]
    loans["loans/"]
    creditCards["credit-cards/"]
    budgets["budgets/"]
    reports["reports/"]
    dashboard["dashboard/"]
    onboarding["onboarding/"]
    backup["backup/"]
    settings["settings/"]

    auth --> currencies
    auth --> shared
    periods --> shared
    accounts --> periods
    accounts --> currencies
    ledger --> periods
    ledger --> currencies
    commitments --> ledger
    commitments --> currencies
    commitments --> auth
    loans --> ledger
    loans --> currencies
    loans --> auth
    creditCards --> ledger
    creditCards --> currencies
    creditCards --> auth
    budgets --> periods
    budgets --> ledger
    budgets --> commitments
    budgets --> loans
    budgets --> auth
    reports --> periods
    reports --> commitments
    reports --> loans
    reports --> creditCards
    reports --> auth
    dashboard --> ledger
    dashboard --> accounts
    dashboard --> periods
    dashboard --> reports
    dashboard --> budgets
    dashboard --> commitments
    dashboard --> loans
    dashboard --> creditCards
    dashboard --> currencies
    dashboard --> auth
    onboarding --> auth
    onboarding --> currencies
    onboarding --> ledger
    onboarding --> accounts
    onboarding --> creditCards
    backup --> auth
    backup --> currencies
    settings --> auth
    settings --> currencies
```

### Estructura Espejo `src/` y `test/`

```text
backend/
├── src/
│   ├── app.module.ts
│   ├── main.ts
│   ├── shared/
│   │   ├── domain/
│   │   │   ├── date.utils.ts
│   │   │   └── exceptions/
│   │   │       └── domain.exception.ts          (DomainException + subclases semánticas)
│   │   ├── application/
│   │   │   └── ports/
│   │   │       ├── transaction-manager.port.ts  (abstract class TransactionManager)
│   │   │       └── email.port.ts                (abstract class EmailPort)
│   │   └── infrastructure/
│   │       ├── database/
│   │       │   ├── data-source.ts
│   │       │   ├── database.module.ts
│   │       │   ├── typeorm-transaction-manager.ts  (AsyncLocalStorage + DataSource)
│   │       │   ├── migrations/                     (15 migraciones existentes)
│   │       │   └── seeds/                          (run-seeder.ts, helpers/, scenarios/)
│   │       ├── http/
│   │       │   ├── domain-exception.filter.ts      (@Catch(DomainException) -> HTTP JSON)
│   │       │   └── zod-validation.pipe.ts
│   │       └── mail/
│   │           └── email.service.ts                (implementa EmailPort)
│   └── <contexto>/                                 (14 Bounded Contexts)
│       ├── domain/                                 (modelos puros, calculators, exceptions, repositories/*.repository.ts)
│       ├── application/                            (use cases, services, helpers, mappers/adapters app, ports/*-query.port.ts)
│       └── infrastructure/
│           ├── <contexto>.module.ts                (DI wiring: provide AbstractPort -> useClass TypeOrmAdapter)
│           ├── http/
│           │   ├── *.controller.ts
│           │   └── dto/*.dto.ts
│           └── persistence/
│               ├── entities/*.entity.ts
│               ├── mappers/*.mapper.ts             (Entity <-> Domain)
│               ├── repositories/typeorm-*.repository.ts
│               └── queries/typeorm-*.query.ts      (adaptadores CQRS-lite con QueryBuilder)
└── test/
    ├── shared/
    │   ├── domain/...
    │   ├── infrastructure/...
    │   └── e2e/
    │       ├── multi-tenant-currencies.e2e-spec.ts
    │       └── multi-tenant-isolation.e2e-spec.ts
    └── <contexto>/
        ├── domain/*.spec.ts                        (espejo 1:1)
        ├── application/*.spec.ts                   (espejo 1:1)
        ├── infrastructure/
        │   ├── http/*.spec.ts                      (espejo 1:1 controllers/guards/helpers)
        │   └── persistence/mappers/*.spec.ts       (espejo 1:1 mappers)
        ├── integration/*.spec.ts                   (tests multi-componente / TypeORM)
        └── e2e/*.e2e-spec.ts                       (tests E2E HTTP)
```

---

## Patrones Clave de Clean Architecture y DIP

### 1. `TransactionManager` con `AsyncLocalStorage` (Cero `DataSource`/`EntityManager` en `application/`)

**Puerto en `src/shared/application/ports/transaction-manager.port.ts`:**

```ts
export type TransactionIsolationLevel =
  | 'READ UNCOMMITTED'
  | 'READ COMMITTED'
  | 'REPEATABLE READ'
  | 'SERIALIZABLE';

export interface TransactionOptions {
  isolation?: TransactionIsolationLevel;
}

export abstract class TransactionManager {
  abstract runInTransaction<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
}
```

**Implementación en `src/shared/infrastructure/database/typeorm-transaction-manager.ts`:**

- Mantiene un `AsyncLocalStorage<EntityManager>()` compartido.
- Expone `getManager(): EntityManager` (usado únicamente por los repositorios/queries de `infrastructure/persistence/`): devuelve el `EntityManager` activo en `AsyncLocalStorage`, o `this.dataSource.manager` si no hay transacción abierta.
- En `runInTransaction(work, options)`:
  - Si ya existe un `EntityManager` activo en el contexto actual de `AsyncLocalStorage`, reutiliza la transacción vigente (evitando deadlocks al anidar servicios como `EnsurePeriodService` o `BalanceUpdateService` dentro de un `CreateTransactionUseCase`).
  - Si no existe, abre `this.dataSource.transaction(options.isolation, (em) => this.als.run(em, work))` (o sin isolation si no se especifica).
- Registrado y exportado globalmente por `DatabaseModule` (`{ provide: TransactionManager, useExisting: TypeOrmTransactionManager }`).

**Ventaja clave para los 6 archivos con `pessimistic_write`:**

- Los métodos de los Repository Ports aceptan un flag semántico de dominio cuando se necesita bloqueo pesimista, ej.: `findByIdForUpdate(userId, id)` o `{ lock: 'pessimistic_write' }`, traducido dentro del adaptador TypeORM usando `this.txManager.getManager()`.

---

### 2. Excepciones Puras de Dominio + `DomainExceptionFilter` Global

**Jerarquía en `src/shared/domain/exceptions/domain.exception.ts` (100% puro, cero `@nestjs/*`):**

```ts
export type DomainExceptionKind =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL';

export class DomainException extends Error {
  constructor(
    public readonly kind: DomainExceptionKind,
    message: string,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class DomainValidationException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('BAD_REQUEST', message, code, details);
  }
}

export class EntityNotFoundException extends DomainException { ... }
export class DomainConflictException extends DomainException { ... }
export class DomainUnauthorizedException extends DomainException { ... }
export class DomainForbiddenException extends DomainException { ... }
export class DomainInternalException extends DomainException { ... }
```

- Las excepciones específicas de contexto (ej. `InvalidCurrentPasswordException` en `src/auth/domain/exceptions/auth.exception.ts`) heredan de `DomainUnauthorizedException` pasando `code: AuthErrorCode.INVALID_CURRENT_PASSWORD` — ahora **`auth.exception.ts` vuelve a ser 100% puro en `domain/`**!

**Filtro global en `src/shared/infrastructure/http/domain-exception.filter.ts`:**

- Registrado como `APP_FILTER` en `AppModule` (así funciona automáticamente tanto en `main.ts` como en los tests E2E que levantan `AppModule` sin tener que modificar todos los `beforeAll` de E2E!).
- Traduce `DomainException` al status HTTP correspondiente (`400`, `401`, `403`, `404`, `409`, `500`) y preserva exactamente el formato JSON `{ statusCode, error, message, ...(code ? { code } : {}), ...(details ?? {}) }` que espera el frontend y la suite E2E.

---

### 3. CQRS-lite: Repository Ports vs Query Ports

- **Escrituras y lecturas de agregado (`domain/repositories/*.repository.ts`)**:
  - Clases abstractas (usadas directamente como tokens DI en NestJS para evitar boilerplate de `@Inject(SYMBOL)`).
  - Operan exclusivamente con modelos/interfaces de dominio puros.
  - Implementadas por `infrastructure/persistence/repositories/typeorm-*.repository.ts` usando `TypeOrmTransactionManager.getManager()` y `infrastructure/persistence/mappers/*.mapper.ts`.
- **Lecturas analíticas y multi-tabla (`application/ports/*-query.port.ts`)**:
  - Usadas para los ~27 archivos con `createQueryBuilder` complejos:
    - `reports`: `ReportsQueryPort` (balance sheet, income statement, cash flow, net worth, category stats, reconstruct balances)
    - `budgets`: `BudgetAnalyticsQueryPort` (matrix, execution, control, prior-year actuals, summary)
    - `accounts`: `AccountsSummaryQueryPort` (saldos agregados + préstamos + tarjetas)
    - `dashboard`: `DashboardQueryPort` (últimas transacciones + período activo)
    - `ledger`: `LedgerQueryPort` (listado paginado/filtrado con relaciones)
    - `backup` / `settings`: `WorkspaceBackupPort`, `WorkspacePurgePort` (exportación/importación y borrado atómico en cascada del tenant)
  - Implementadas por `infrastructure/persistence/queries/typeorm-*.query.ts` ejecutando el mismo SQL/QueryBuilder optimizado que hoy existe, preservando el rendimiento y evitando N+1.

---

## Cambios Detallados por Fase

### Fase 1: Tooling, Config y Guardrails Estrictos en ESLint

1. **`backend/tsconfig.json`**:
   - Incluir `"src/**/*"` y `"test/**/*"`, quitar `"rootDir": "./src"` de aquí (mantenerlo en `tsconfig.build.json`) y agregar `"paths": { "@/*": ["src/*"] }`.
2. **`backend/tsconfig.build.json`**:
   - Mantener `"rootDir": "src"`, `"include": ["src/**/*"]`, excluyendo `test/`, `*.spec.ts`, `*.e2e-spec.ts`.
3. **`backend/jest.config.js`**:
   - `roots: ['<rootDir>/test']`, `moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' }`, `collectCoverageFrom` excluyendo declarativos/migraciones/seeds.
4. **`backend/package.json`**:
   - `typeorm`: `typeorm-ts-node-commonjs -d src/shared/infrastructure/database/data-source.ts`
   - `migration:generate`: `npm run typeorm migration:generate src/shared/infrastructure/database/migrations/SchemaUpdate`
   - `db:seed`: `ts-node src/shared/infrastructure/database/seeds/run-seeder.ts`
   - Scripts de test: `test` (todo), `test:unit`, `test:integration`, `test:e2e`.
5. **`.eslintrc.json` (Blindaje Total de Clean Architecture)**:
   - Override `backend/src/*/domain/**/*.ts` y `backend/src/shared/domain/**/*.ts`:
     - `no-restricted-imports`: prohíbe `typeorm`, `@nestjs/*`, y cualquier ruta hacia `application` o `infrastructure`.
   - Override `backend/src/*/application/**/*.ts` y `backend/src/shared/application/**/*.ts`:
     - `no-restricted-imports`:
       - Prohíbe `typeorm` y `@nestjs/typeorm`.
       - Prohíbe rutas hacia `**/infrastructure/**` y `**/*.entity`.
       - Prohíbe importar excepciones HTTP desde `@nestjs/common` (`BadRequestException`, `NotFoundException`, `UnauthorizedException`, `ConflictException`, `ForbiddenException`, `InternalServerErrorException`, `HttpException`), permitiendo `@Injectable`, `@Inject`, `@Optional`, `Logger`.
   - Override `backend/src/**/*.ts`:
     - `no-restricted-imports`: prohíbe `@/*` dentro de `src/`.
   - Override `backend/src/**/*.spec.ts` y `backend/src/**/*.e2e-spec.ts`:
     - Regla de error explícito prohibiendo tests dentro de `backend/src/`.

---

### Fase 2: Núcleo `shared/` y Base de Datos Global

- Crear `src/shared/domain/date.utils.ts` (movido) y `src/shared/domain/exceptions/domain.exception.ts` (nuevo).
- Crear `src/shared/application/ports/transaction-manager.port.ts` y `src/shared/application/ports/email.port.ts`.
- Crear `src/shared/infrastructure/database/typeorm-transaction-manager.ts` (`AsyncLocalStorage`) y `src/shared/infrastructure/http/domain-exception.filter.ts`.
- Mover `zod-validation.pipe.ts` → `src/shared/infrastructure/http/`, `email.service.ts` → `src/shared/infrastructure/mail/` (implementando `EmailPort`), y `database/{data-source.ts,database.module.ts,migrations/,seeds/}` → `src/shared/infrastructure/database/`.
- Actualizar `data-source.ts` con glob automático:
  ```ts
  entities: [
    join(__dirname, '..', '..', '..', '**', 'infrastructure', 'persistence', 'entities', '*.entity.{js,ts}'),
  ],
  migrations: [join(__dirname, 'migrations', '*.{js,ts}')],
  ```
- Exportar `TypeOrmTransactionManager` + `{ provide: TransactionManager, useExisting: TypeOrmTransactionManager }` desde `DatabaseModule` (marcándolo `@Global()` para evitar importaciones repetitivas en los 14 módulos).

---

### Fase 3: Migración Estructural + DIP Completo en los 14 Bounded Contexts (Orden Bottom-Up Acíclico)

Se migra estrictamente de abajo hacia arriba en el DAG para que cada contexto compile y cumpla ESLint antes de pasar al siguiente:

| Orden | Contexto                            | `domain/` (Modelos + Repos)                                                                                             | `application/` (Use Cases / Services / Query Ports)                                                                                                                                                                                        | `infrastructure/` (Module + HTTP + Persistence)                                                                                                                                                                 |
| ----- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | **`currencies`**                    | `currency.model.ts`, `repositories/currency.repository.ts`                                                              | `user-currency.service.ts`, `currency-catalog.helper.ts`                                                                                                                                                                                   | `currencies.module.ts`, `http/{currency.controller,dto/update-rate.dto}`, `persistence/{entities/{currency,user-currency-rate},mappers/currency.mapper,repositories/typeorm-currency.repository}`               |
| 2     | **`auth`**                          | `user.model.ts`, `exceptions/auth.exception.ts`, `repositories/{user,refresh-token,password-reset-token}.repository.ts` | `auth.service.ts`, `refresh-token.service.ts`, `user-profile.mapper.ts`, `ports/google-token-verifier.port.ts`                                                                                                                             | `auth.module.ts`, `google-token-verifier.service.ts`, `http/{auth.controller,auth-cookie.helper,current-user.decorator,jwt-auth.guard,jwt.strategy,dto/*}`, `persistence/{entities/*,mappers/*,repositories/*}` |
| 3     | **`periods`**                       | `period.model.ts`, `repositories/{period,account-period-balance}.repository.ts`                                         | `balance-update.service.ts`, `ensure-period.service.ts`, `update-period.use-case.ts`, `period-seeding.helper.ts`, `ports/period-balance-query.port.ts`                                                                                     | `periods.module.ts`, `http/period.controller.ts`, `persistence/{entities/{period,account-period-balance},mappers/*,repositories/*,queries/*}`                                                                   |
| 4     | **`accounts`**                      | `account.model.ts`, `repositories/account.repository.ts`                                                                | `adjust-account-balance`, `delete-account`, `get-accounts-summary`, `update-account`, `ports/accounts-summary-query.port.ts`                                                                                                               | `accounts.module.ts`, `http/{account.controller,dto/*}`, `persistence/{entities/account.entity,mappers/*,repositories/*,queries/*}`                                                                             |
| 5     | **`ledger`**                        | `ledger.model.ts`, `repositories/ledger.repository.ts`                                                                  | `create/update/delete-transaction`, `transaction-guards.ts`, `credit-card-review-trigger.ts`, `system-account.service.ts` _(desde commitments)_, `ports/ledger-query.port.ts`                                                              | `ledger.module.ts`, `http/{ledger.controller,dto/create-transaction.dto}`, `persistence/{entities/{transaction,journal-entry},mappers/*,repositories/*,queries/*}`                                              |
| 6     | **`commitments`**                   | `commitment.model.ts`, `commitment-calculator.ts`, `repositories/{commitment,contact}.repository.ts`                    | 10 use cases + `commitment-mapper`, `commitment-cash-flow.adapter`                                                                                                                                                                         | `commitments.module.ts`, `http/{commitment,contact}.controller`, `persistence/{entities/*(4),mappers/*,repositories/*}`                                                                                         |
| 7     | **`loans`**                         | `loan.model.ts`, `loan-calculator.ts`, `repositories/loan.repository.ts`                                                | 6 use cases + `loan-mapper`, `loan-cash-flow.adapter`                                                                                                                                                                                      | `loans.module.ts` _(importa `LedgerModule`, no `CommitmentsModule`)_, `http/loan.controller`, `persistence/{entities/*(4),mappers/*,repositories/*}`                                                            |
| 8     | **`credit-cards`**                  | `credit-card.model.ts`, `credit-card-calculator.ts` _(100% puro)_, `repositories/credit-card.repository.ts`             | `credit-card-interest-account.helper.ts` _(extraído)_, 16 use cases + `credit-card-mapper`, `credit-card-payment-plan-builder`, `credit-card-cash-flow.adapter`                                                                            | `credit-cards.module.ts` _(importa `LedgerModule`, no `CommitmentsModule`)_, `http/credit-card.controller`, `persistence/{entities/*(6),mappers/*,repositories/*}`                                              |
| 9     | **`budgets`**                       | `budget.model.ts`, `repositories/budget.repository.ts`                                                                  | 14 use cases + `ports/budget-analytics-query.port.ts`                                                                                                                                                                                      | `budgets.module.ts` _(sin `forwardRef`)_, `http/{budget.controller,dto/*}`, `persistence/{entities/*(3),mappers/*,repositories/*,queries/*}`                                                                    |
| 10    | **`reports`**                       | _(usa modelos de lectura en `application/`)_                                                                            | `balance-sheet`, `income-statement`, `reconstruct-balances` _(desde periods)_, `cash-flow-statement`, `income-statement-forecast`, `net-worth-evolution`, `get-category-statistics`, `export-excel.service`, `ports/reports-query.port.ts` | `reports.module.ts`, `http/reports.controller`, `persistence/queries/typeorm-reports.query.ts`                                                                                                                  |
| 11    | **`dashboard`**                     | _(read-only agregador)_                                                                                                 | `get-dashboard-summary.use-case.ts`, `ports/dashboard-query.port.ts`                                                                                                                                                                       | `dashboard.module.ts`, `http/dashboard.controller`, `persistence/queries/typeorm-dashboard.query.ts`                                                                                                            |
| 12    | **`onboarding`**                    | _(orquestador)_                                                                                                         | `complete-onboarding.use-case.ts`                                                                                                                                                                                                          | `onboarding.module.ts`, `http/onboarding.controller`                                                                                                                                                            |
| 13    | **`backup`**                        | _(orquestador)_                                                                                                         | `backup.service.ts`, `ports/workspace-backup.port.ts`                                                                                                                                                                                      | `backup.module.ts`, `http/backup.controller`, `persistence/queries/typeorm-workspace-backup.adapter.ts`                                                                                                         |
| 14    | **`settings`** _(ex `danger-zone`)_ | _(orquestador)_                                                                                                         | `danger-zone-reauth.helper.ts`, `delete-account.use-case.ts`, `factory-reset.use-case.ts`, `ports/workspace-purge.port.ts`                                                                                                                 | `settings.module.ts`, `http/{danger-zone.controller (mismas rutas),dto/danger-zone.dto}`, `persistence/queries/typeorm-workspace-purge.adapter.ts`                                                              |

- Actualizar `src/app.module.ts` con los 15 módulos + `{ provide: APP_FILTER, useClass: DomainExceptionFilter }`.
- Eliminar `src/domain/`, `src/application/` y `src/infrastructure/`.
- **Checkpoint obligatorio antes de Fase 4**: `npm run type-check --workspace=backend && npm run lint && npm run build --workspace=backend` en verde.

---

### Fase 4: Consolidación de `backend/test/` y Cobertura 1:1 sobre Puertos Limpios

1. **Reubicación de los 57 tests existentes y eliminación de `backend/tests/` + `src/**/\*.spec.ts`\*\*:
   - **9 E2E** → `test/auth/e2e/` (6), `test/onboarding/e2e/` (1), `test/shared/e2e/` (2).
   - **20 integración + 2 contract** (desde `backend/tests/`) → `test/<contexto>/integration/` (`accounts`, `periods`, `budgets`, `ledger`, `reports`, `currencies`), actualizados para inyectar los nuevos puertos/adaptadores o módulos.
   - **5 unitarios** (desde `backend/tests/unit/`) y **21 unitarios** (desde `backend/src/**/*.spec.ts`) → espejo exacto en `backend/test/<contexto>/{domain,application,infrastructure}/`, dividiendo los 3 specs monolíticos (`commitments.spec.ts`, `loans.spec.ts`, `credit-cards.spec.ts`) en specs 1:1 y actualizando sus mocks de `DataSource`/`Repository` a los nuevos Repository/Query Ports y `TransactionManager`.
2. **Creación de los unit tests 1:1 faltantes**:
   - Cobertura 100% 1:1 para todos los archivos con lógica/comportamiento en `shared/` y los 14 Bounded Contexts:
     - `shared`: `date.utils`, `domain.exception`, `typeorm-transaction-manager`, `domain-exception.filter`, `zod-validation.pipe`, `email.service`.
     - Cada uno de los 14 contextos: todos sus `*.model.ts`, `*-calculator.ts`, `*.exception.ts`, `*.use-case.ts`, `*.service.ts`, `*-mapper.ts` / `*.mapper.ts`, `*-adapter.ts`, `*-builder.ts`, `*-helper.ts`, `*-guards.ts`, `*-trigger.ts`, `*.controller.ts`, `*.guard.ts`, `*.strategy.ts`, `*.decorator.ts`.
   - Gracias al DIP de la Fase 3, cada test de caso de uso testea lógica pura con mocks tipados simples de sus puertos (`jest.Mocked<AccountRepository>`, `TransactionManager` passthrough) — rápidos, legibles y sin depender de mocks frágiles de `EntityManager`.

---

### Fase 5: Documentación, Skills y Validación Final

1. **`AGENTS.md`**:
   - Actualizar Sección 1 con la arquitectura real de los 14 Bounded Contexts + `shared/`, las 3 capas concéntricas, `TransactionManager` (`AsyncLocalStorage`), `DomainException` + `DomainExceptionFilter`, CQRS-lite Query Ports, rutas relativas en `src/` vs `@/*` en `test/`, y reglas ESLint.
   - Actualizar Sección 4 con `backend/src/shared/infrastructure/database/{migrations,seeds}` y entidades en `backend/src/<contexto>/infrastructure/persistence/entities/`.
   - Actualizar Sección 5 con la regla de tests espejo 1:1 en `backend/test/` y prohibición de `*.spec.ts` en `backend/src/`.
2. **`.agents/skills/contawave-deployment/SKILL.md`** y **`references/env-and-troubleshooting.md`**:
   - Actualizar todas las rutas a `src/shared/infrastructure/database/...`, `dist/shared/infrastructure/database/...`, `src/auth/infrastructure/auth.module.ts` y `src/shared/infrastructure/mail/email.service.ts`.

---

## Plan de Verificación

1. **Auditoría Estructural y de Pureza DIP**:
   - `0` imports de `typeorm` o `@nestjs/typeorm` en `backend/src/*/domain/**` y `backend/src/*/application/**`.
   - `0` imports de `*.entity` o `infrastructure/` en `domain/` y `application/`.
   - `0` excepciones HTTP de `@nestjs/common` en `domain/` y `application/`.
   - `0` usos de `forwardRef` en `backend/src/`.
   - `0` archivos `*.spec.ts` / `*.e2e-spec.ts` dentro de `backend/src/` y `backend/tests/` eliminado.
   - Auditoría 1:1 confirmando que el 100% de los archivos con comportamiento tiene su `.spec.ts` espejo en `backend/test/`.
2. **Quality Gates del Monorepo**:
   ```bash
   npm run format:check
   npm run validate
   npm run build --workspace=backend
   ```
3. **Verificación de Build Producción y TypeORM CLI**:
   - `grep -rn "@/" backend/dist/` debe retornar vacío.
   - Verificar que `src/shared/infrastructure/database/data-source.ts` resuelve las 27 entidades y las 15 migraciones correctamente.
4. **Suites por Capa**:
   ```bash
   npm run test:unit --workspace=backend
   npm run test:integration --workspace=backend
   # Si PostgreSQL local está activo:
   npm run test:e2e --workspace=backend
   ```
