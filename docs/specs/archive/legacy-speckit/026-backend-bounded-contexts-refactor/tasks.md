# Tasks: Refactorización del Backend a Bounded Contexts + Clean Architecture (DIP) + Tests Espejo 1:1

**Spec**: [spec.md](./spec.md)  
**Plan**: [plan.md](./plan.md)

---

## Phase 1: Tooling, Config & ESLint Architectural Guardrails

- [ ] **T001** Actualizar `backend/tsconfig.json` (incluir `src/**/*` y `test/**/*`, quitar `rootDir` de aquí y agregar `"paths": { "@/*": ["src/*"] }`) y verificar `backend/tsconfig.build.json` (`rootDir: "src"`, solo `src/**/*`).
- [ ] **T002** Actualizar `backend/jest.config.js` (`roots: ['<rootDir>/test']`, `moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' }`, `collectCoverageFrom` excluyendo declarativos/migraciones/seeds).
- [ ] **T003** Actualizar `backend/package.json` con rutas `src/shared/infrastructure/database/...` en `typeorm`, `migration:generate`, `db:seed`, y agregar scripts `test:unit`, `test:integration`, `test:e2e`.
- [ ] **T004** Configurar `overrides` estrictos en `.eslintrc.json`:
  - `backend/src/*/domain/**` y `backend/src/shared/domain/**`: prohibir `typeorm`, `@nestjs/*`, `application` e `infrastructure`.
  - `backend/src/*/application/**` y `backend/src/shared/application/**`: prohibir `typeorm`, `@nestjs/typeorm`, `**/infrastructure/**`, `**/*.entity` y excepciones HTTP de `@nestjs/common` (`BadRequestException`, `NotFoundException`, `UnauthorizedException`, `ConflictException`, `ForbiddenException`, `InternalServerErrorException`, `HttpException`).
  - `backend/src/**`: prohibir alias `@/*` y prohibir archivos `*.spec.ts` / `*.e2e-spec.ts`.

---

## Phase 2: `shared/` Clean Architecture Core & Database Infrastructure

- [ ] **T005** Crear `src/shared/domain/exceptions/domain.exception.ts` (`DomainException`, `DomainValidationException`, `EntityNotFoundException`, `DomainConflictException`, `DomainUnauthorizedException`, `DomainForbiddenException`, `DomainInternalException`) y mover `date.utils.ts` → `src/shared/domain/date.utils.ts`.
- [ ] **T006** Crear puertos compartidos en `src/shared/application/ports/`: `transaction-manager.port.ts` (`TransactionManager` abstracto con soporte de aislamiento `'SERIALIZABLE'`) y `email.port.ts` (`EmailPort` abstracto).
- [ ] **T007** Implementar `src/shared/infrastructure/database/typeorm-transaction-manager.ts` (usando `AsyncLocalStorage<EntityManager>` con reutilización segura de transacciones anidadas y `getManager()`) y `src/shared/infrastructure/http/domain-exception.filter.ts` (`@Catch(DomainException)` preservando el formato JSON y códigos HTTP exactos).
- [ ] **T008** Migrar `zod-validation.pipe.ts` → `src/shared/infrastructure/http/`, `email.service.ts` → `src/shared/infrastructure/mail/` (implementando `EmailPort`), y `database/{data-source.ts,database.module.ts,migrations/,seeds/}` → `src/shared/infrastructure/database/` (con glob automático de entidades en `data-source.ts` y `DatabaseModule` exportando `TransactionManager` globalmente).

---

## Phase 3: Migración + Clean Architecture (DIP) en los 14 Bounded Contexts (Orden Acíclico)

> En cada contexto: modelos puros + Repository Ports en `domain/`; use cases + Query Ports sin `typeorm`/`*.entity`/excepciones HTTP en `application/`; entities + mappers + adaptadores TypeORM + controllers + `<bc>.module.ts` en `infrastructure/`.

- [ ] **T009** Migrar y aplicar DIP en **`currencies/`**: `Currency` domain model + `CurrencyRepository` port + `TypeOrmCurrencyRepository` + mapper + `UserCurrencyService` + `CurrencyCatalogHelper` + `CurrencyController` (movido desde `LedgerModule`) + `CurrenciesModule`.
- [ ] **T010** Migrar y aplicar DIP en **`auth/`**: `User`/`RefreshToken`/`PasswordResetToken` domain models + `auth.exception.ts` puro en `domain/exceptions/` + repository ports + adaptadores/mappers TypeORM + `AuthService` + `RefreshTokenService` + `GoogleTokenVerifierPort/Service` + HTTP (`AuthController`, guards, decorators, strategy, cookie helper, DTOs) + `AuthModule`.
- [ ] **T011** Migrar y aplicar DIP en **`periods/`**: `Period`/`AccountPeriodBalance` domain models + repository ports + `PeriodBalanceQueryPort` + adaptadores/mappers TypeORM + `BalanceUpdateService` + `EnsurePeriodService` + `UpdatePeriodUseCase` + `period-seeding.helper` (usando `TransactionManager`, cero `EntityManager`) + `PeriodController` + nuevo `PeriodsModule`.
- [ ] **T012** Migrar y aplicar DIP en **`accounts/`**: `Account` domain model + `AccountRepository` port + `AccountsSummaryQueryPort` + adaptadores/mappers/queries TypeORM + 4 use cases (`adjust-account-balance`, `delete-account`, `get-accounts-summary`, `update-account`) + `AccountController` + DTOs + nuevo `AccountsModule`.
- [ ] **T013** Migrar y aplicar DIP en **`ledger/`**: `Transaction`/`JournalEntry` domain models + `LedgerRepository` port + `LedgerQueryPort` + adaptadores/mappers/queries TypeORM + `create/update/delete-transaction`, `transaction-guards`, `credit-card-review-trigger`, `SystemAccountService` _(reubicado desde `commitments/`)_ + `LedgerController` + DTO + `LedgerModule`.
- [ ] **T014** Migrar y aplicar DIP en **`commitments/`**: `Commitment`/`Contact` domain models + `commitment-calculator.ts` + repository ports + adaptadores/mappers TypeORM + 10 use cases + `commitment-mapper` + `commitment-cash-flow.adapter` + `CommitmentController` + `ContactController` + `CommitmentsModule`.
- [ ] **T015** Migrar y aplicar DIP en **`loans/`**: `Loan` domain models + `loan-calculator.ts` + `LoanRepository` port + adaptadores/mappers TypeORM + 6 use cases + `loan-mapper` + `loan-cash-flow.adapter` + `LoanController` + `LoansModule` _(importa `LedgerModule`, elimina dependencia sobre `CommitmentsModule`)_.
- [ ] **T016** Migrar y aplicar DIP en **`credit-cards/`**:
  - Extraer `getOrCreateDefaultInterestExpenseAccount` a `application/credit-card-interest-account.helper.ts` (usando `AccountRepository`) y desacoplar `extractLedgerMovementsForCard` de `TransactionEntity` para dejar `domain/credit-card-calculator.ts` 100% puro.
  - Crear domain models + `CreditCardRepository` port + adaptadores/mappers TypeORM + migrar los 16 use cases, `credit-card-mapper`, `credit-card-payment-plan-builder`, `credit-card-cash-flow.adapter`, `CreditCardController` y `CreditCardsModule` _(importa `LedgerModule`, no `CommitmentsModule`)_.
- [ ] **T017** Migrar y aplicar DIP en **`budgets/`**: `budget.model.ts` + `BudgetRepository` port + `BudgetAnalyticsQueryPort` + adaptadores/mappers/queries TypeORM + 14 use cases + `BudgetController` + DTOs + `BudgetsModule` _(eliminar `forwardRef`)_.
- [ ] **T018** Migrar y aplicar DIP en **`reports/`**: crear `ReportsQueryPort` + `TypeOrmReportsQuery` (QueryBuilder) + migrar los 7 use cases (incluyendo `balance-sheet`, `income-statement` y `reconstruct-balances` desde `periods/`), `ExportExcelService`, `ReportsController` y `ReportsModule`.
- [ ] **T019** Migrar y aplicar DIP en **`dashboard/`**, **`onboarding/`**, **`backup/`** y **`settings/`** _(ex `danger-zone`, preservando `@Controller(['api/v1/danger-zone', 'api/danger-zone'])`)_ con sus Query/Adapter Ports (`DashboardQueryPort`, `WorkspaceBackupPort`, `WorkspacePurgePort`).
- [ ] **T020** Actualizar `backend/src/app.module.ts` (15 módulos + `APP_FILTER: DomainExceptionFilter`), actualizar imports de `seeds/` y eliminar `src/domain/`, `src/application/` y `src/infrastructure/`.
- [ ] **T021** **Checkpoint Fase 3**: verificar `npm run type-check --workspace=backend`, `npm run lint` (0 errors, 0 warnings incluyendo las nuevas reglas ESLint de `domain/` y `application/`) y `npm run build --workspace=backend` en verde.

---

## Phase 4: Consolidación de `backend/test/` y Cobertura 1:1 sobre Puertos Limpios

- [ ] **T022** Reubicar los 9 tests E2E (`test/auth/e2e/`, `test/onboarding/e2e/`, `test/shared/e2e/`), los 20 tests de integración y 2 contract tests desde `backend/tests/` a `backend/test/<contexto>/integration/` y los 5 tests de `backend/tests/unit/` a su espejo en `backend/test/`. Eliminar `backend/tests/`.
- [ ] **T023** Reubicar los 21 specs de `backend/src/**/*.spec.ts` a su espejo en `backend/test/`, dividir los 3 specs monolíticos (`commitments.spec.ts`, `loans.spec.ts`, `credit-cards.spec.ts`) en specs 1:1 y actualizar sus mocks a los nuevos Repository/Query Ports y `TransactionManager`. Confirmar `0` specs dentro de `backend/src/`.
- [ ] **T024** Crear unit tests 1:1 faltantes para **`shared/`** (`date.utils`, `domain.exception`, `typeorm-transaction-manager`, `domain-exception.filter`, `zod-validation.pipe`, `email.service`), **`currencies/`**, **`auth/`**, **`periods/`**, **`accounts/`** y **`ledger/`** (incluyendo domain models, use cases, services, controllers y mappers).
- [ ] **T025** Crear unit tests 1:1 faltantes para **`budgets/`**, **`reports/`**, **`dashboard/`**, **`onboarding/`**, **`backup/`** y **`settings/`**.
- [ ] **T026** Crear unit tests 1:1 faltantes para **`commitments/`**, **`loans/`** y **`credit-cards/`** (use cases, calculators, helpers, adapters, builders, mappers y controllers).
- [ ] **T027** Ejecutar auditoría 1:1 automatizada verificando que el 100% de los archivos con comportamiento tiene su `.spec.ts` espejo en `backend/test/`.

---

## Phase 5: Documentación, Skills y Validación Final

- [ ] **T028** Actualizar `AGENTS.md` (Sección 1 Bounded Contexts + Clean Architecture DIP + `TransactionManager` + `DomainExceptionFilter` + ESLint; Sección 4 Migraciones/Seeds/Entidades; Sección 5 Tests Espejo 1:1 en `backend/test/`).
- [ ] **T029** Actualizar `.agents/skills/contawave-deployment/SKILL.md` y `.agents/skills/contawave-deployment/references/env-and-troubleshooting.md` con las nuevas rutas `src/shared/infrastructure/database/...`, `dist/shared/infrastructure/database/...`, `auth.module.ts` y `email.service.ts`.
- [ ] **T030** Validación final completa (`0 errors`, `0 warnings`, 100% tests en verde):
  - `npm run format` / `npm run format:check`
  - `npm run validate` (`type-check && lint && test`)
  - `npm run build --workspace=backend` y verificar `0` referencias a `@/` en `backend/dist/`
  - Verificar carga de 27 entidades y 15 migraciones en `src/shared/infrastructure/database/data-source.ts`
