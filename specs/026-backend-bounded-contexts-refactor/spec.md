# Feature Specification: Refactorización del Backend a Bounded Contexts + Clean Architecture (DIP) + Tests Espejo 1:1

**Feature Branch**: `refactor_contawave_bounded_contexts`  
**Spec ID**: `026-backend-bounded-contexts-refactor`  
**Created**: 2026-12-21  
**Updated**: 2026-12-25  
**Status**: Approved — Ready for Delegation / Implementation  
**Technical Plan**: [plan.md](./plan.md)  
**Task Checklist**: [tasks.md](./tasks.md)

---

## Resumen Ejecutivo

Refactorización integral del workspace `backend/` de **ContaWave** para pasar de una organización horizontal acoplada a TypeORM (`src/domain/`, `src/application/`, `src/infrastructure/` con 81 archivos de `application/` importando `typeorm`/`DataSource`) a una **Clean Architecture real con Inversión de Dependencias (DIP)** estructurada en **14 Bounded Contexts verticales, granulares y acíclicos**, espejada 1:1 en una única raíz `backend/test/` (estilo Spring Boot):

1. **14 Bounded Contexts granulares y acíclicos + `shared/`** directamente bajo `backend/src/`:
   `accounts`, `auth`, `backup`, `budgets`, `commitments`, `credit-cards`, `currencies`, `dashboard`, `ledger`, `loans`, `onboarding`, `periods`, `reports`, `settings` + `shared/`.
2. **Clean Architecture estricta e Inversión de Dependencias (DIP)**:
   - **`domain/` (100% puro)**: modelos/entidades de dominio sin decoradores TypeORM (DDD pragmático: clases ricas con invariantes en contextos core; interfaces/records limpios en contextos simples), calculadoras puras, excepciones puras de dominio y puertos de repositorio (`domain/repositories/*.repository.ts`). Cero `typeorm`, cero `@nestjs/*`, cero `application/` ni `infrastructure/`.
   - **`application/` (agnóstico de persistencia y HTTP)**: casos de uso, servicios de aplicación y **Query Ports (CQRS-lite)** en `application/ports/` para consultas analíticas complejas (`createQueryBuilder`). Permite `@Injectable()`/`@Inject()` de NestJS para DI sin boilerplate, pero **prohíbe estrictamente** `typeorm`, `@nestjs/typeorm`, `*.entity.ts`, `infrastructure/` y excepciones HTTP de NestJS (`BadRequestException`, `NotFoundException`, etc.).
   - **`infrastructure/`**: `<context>.module.ts` (wiring DI de puertos a adaptadores), `http/` (controllers, DTOs, guards, decorators, `DomainExceptionFilter`), `persistence/entities/*.entity.ts`, `persistence/mappers/*.mapper.ts`, `persistence/repositories/typeorm-*.repository.ts` y `persistence/queries/typeorm-*.query.ts`.
3. **Transacciones atómicas desacopladas (`TransactionManager` + `AsyncLocalStorage`)**:
   - Puerto `TransactionManager` en `src/shared/application/ports/transaction-manager.port.ts` implementado en `src/shared/infrastructure/database/typeorm-transaction-manager.ts` usando `AsyncLocalStorage` de Node.js.
   - Los 60 casos de uso que hoy inyectan `DataSource` pasan a invocar `this.txManager.runInTransaction({ isolation: 'SERIALIZABLE' }, async () => ...)` y todos los repositorios/servicios internos usan automáticamente el `EntityManager` activo sin contaminar firmas con un parámetro `tx` ni exponer `EntityManager`.
4. **Excepciones puras de dominio + `DomainExceptionFilter` global**:
   - Jerarquía pura `DomainException` en `src/shared/domain/exceptions/` (`EntityNotFoundException`, `DomainValidationException`, `DomainConflictException`, `DomainUnauthorizedException`, `DomainForbiddenException`, etc., más excepciones semánticas por contexto como `InvalidCurrentPasswordException`).
   - Un filtro global `@Catch(DomainException)` en `src/shared/infrastructure/http/domain-exception.filter.ts` traduce cada excepción de dominio al código HTTP y payload JSON exacto esperado por el frontend y los tests E2E.
5. **Raíz única `backend/test/` espejando `backend/src/` (estilo Spring Boot)**:
   - Eliminación total de `backend/tests/` y prohibición absoluta de `*.spec.ts` dentro de `backend/src/`.
   - Cobertura **1:1 (`.spec.ts`)** para todos los archivos con lógica/comportamiento, escritos **una sola vez** directamente sobre puertos limpios (mocks de Repository Ports, Query Ports y `TransactionManager`, eliminando el boilerplate de mockear `DataSource`/`EntityManager`).
   - Tests de integración y E2E agrupados dentro de cada contexto (`test/<contexto>/integration/` y `test/<contexto>/e2e/`, además de `test/shared/`).
6. **Blindaje automático en ESLint + Tooling + Documentación**:
   - Rutas relativas dentro de `src/` (cero fricción con Docker `node dist/main` y TypeORM CLI); alias `@/*` exclusivamente en `test/`.
   - Reglas ESLint bloqueando violaciones de capas tanto en `domain/` como en `application/`, bloqueando `@/*` en `src/` y bloqueando `*.spec.ts` en `src/`.
   - Actualización de `AGENTS.md`, `backend/package.json` y `.agents/skills/contawave-deployment/`.

---

## Alcance y No-Objetivos

### Dentro del Alcance (In Scope)

- Reubicación de todos los archivos de `backend/src/` a los 14 Bounded Contexts + `shared/`.
- Separación limpia de `accounts/`, `periods/` y `ledger/` en 3 módulos independientes sin ciclos ni `forwardRef`.
- Renombre del contexto `danger-zone` a `settings/` (`SettingsModule`), **preservando intactas las rutas HTTP** (`@Controller(['api/v1/danger-zone', 'api/danger-zone'])`).
- Reubicación de responsabilidades mal asignadas:
  - `SystemAccountService` desde `commitments/` hacia `ledger/application/` (eliminando la dependencia de `loans` y `credit-cards` sobre `CommitmentsModule`).
  - `CurrencyController` desde `LedgerModule` hacia `currencies/infrastructure/http/`.
  - `BalanceSheetUseCase`, `IncomeStatementUseCase` y `ReconstructBalancesUseCase` desde `application/periods/` hacia `reports/application/`.
- Implementación completa de **Inversión de Dependencias (DIP)** en los 14 contextos:
  - `TransactionManager` (`AsyncLocalStorage`) + `DomainException` + `DomainExceptionFilter`.
  - Domain Models / Entities puros + Mappers explícitos `Entity <-> Domain`.
  - Repository Ports en `domain/repositories/` + adaptadores TypeORM en `infrastructure/persistence/repositories/`.
  - Query Ports (CQRS-lite) en `application/ports/` + adaptadores `QueryBuilder` en `infrastructure/persistence/queries/` para los 27 archivos con agregaciones SQL complejas.
  - Extracción de `getOrCreateDefaultInterestExpenseAccount` fuera de `credit-card-calculator.ts` para mantener el dominio 100% puro.
- Consolidación de tests en `backend/test/` + creación/actualización de unit tests 1:1 para todos los archivos con lógica/comportamiento.
- Actualización de configuraciones (`tsconfig.json`, `tsconfig.build.json`, `jest.config.js`, `backend/package.json`, `.eslintrc.json`) y documentación (`AGENTS.md`, `.agents/skills/contawave-deployment/`).

### Fuera del Alcance (Out of Scope)

- Modificar contratos HTTP, rutas API, códigos de estado, payloads JSON de respuesta/error o esquemas en `@sistema-contable/shared` o `frontend/`.
- Modificar el esquema de base de datos, tablas, columnas o crear nuevas migraciones TypeORM (las 15 migraciones existentes solo se reubican sin alterar su SQL ni timestamps).
- Cambiar reglas de negocio contables (partida doble, cálculos de cuotas, préstamos, tarjetas, presupuestos o balances).

---

## Decisiones Arquitectónicas Fijas

| Dimensión                                  | Decisión Acordada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Profundidad**                            | Una sola spec `026` completa: reorganización en 14 Bounded Contexts + Clean Architecture real con DIP + tests espejo 1:1 escritos directamente contra los puertos limpios (sin retrabajo).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Primer nivel en `src/` y `test/`**       | Directamente `src/<contexto>/` + `src/shared/` (sin `contexts/` ni `modules/`), espejado en `test/<contexto>/` + `test/shared/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Bounded Contexts (14 + `shared`)**       | `accounts`, `auth`, `backup`, `budgets`, `commitments`, `credit-cards`, `currencies`, `dashboard`, `ledger`, `loans`, `onboarding`, `periods`, `reports`, `settings` + `shared`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Estructura interna de cada contexto**    | `domain/` (models, calculators, exceptions, `repositories/` — solo si aplica, sin `.gitkeep`), `application/` (use cases, services, `ports/`), `infrastructure/` (`<contexto>.module.ts`, `http/`, `persistence/{entities,mappers,repositories,queries}/`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Transacciones `SERIALIZABLE`**           | Puerto `TransactionManager` en `shared/application/ports/` implementado con `AsyncLocalStorage` en `TypeOrmTransactionManager`. Cero `DataSource` y cero `EntityManager` en `application/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Modelado de Dominio y Mappers**          | DDD pragmático: clases ricas con invariantes en contextos core (`ledger`, `accounts`, `periods`, `budgets`, `commitments`, `loans`, `credit-cards`); interfaces/records puros en contextos simples (`auth`, `currencies`, `dashboard`, etc.) + Mappers explícitos `Entity <-> Domain` en `infrastructure/persistence/mappers/`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Consultas SQL complejas (27 archivos)**  | CQRS-lite: escrituras/comandos vía Domain Repository Ports; reportes, dashboard, matriz presupuestaria y resúmenes analíticos vía Query Ports (`application/ports/*-query.port.ts`) implementados con `QueryBuilder` en `infrastructure/persistence/queries/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Pureza de `application/` y Excepciones** | Nivel intermedio: permite `@Injectable()`/`@Inject()` de NestJS (tokens por clase abstracta o Symbol), **prohíbe** `typeorm`, `@nestjs/typeorm`, `*.entity.ts`, `infrastructure/` y excepciones HTTP de NestJS. Todas las excepciones de negocio heredan de `DomainException` y se traducen en `DomainExceptionFilter`.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Base de datos**                          | Entidades TypeORM (`*.entity.ts`) dentro de cada contexto en `infrastructure/persistence/entities/`. `data-source.ts`, `database.module.ts`, `typeorm-transaction-manager.ts`, `migrations/` y `seeds/` en `src/shared/infrastructure/database/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Estructura de `test/` y cobertura 1:1**  | Raíz única `backend/test/` espejando `src/` + `integration/` y `e2e/` por contexto. Obligatorio `.spec.ts` espejo para todo archivo con lógica/comportamiento (`*.use-case.ts`, `*.service.ts`, `*.controller.ts`, `*.model.ts`, `*-calculator.ts`, `*-mapper.ts`, `*.mapper.ts`, `*-adapter.ts`, `*-builder.ts`, `*-helper.ts`, `*-guards.ts`, `*-trigger.ts`, `*.guard.ts`, `*.strategy.ts`, `*.pipe.ts`, `*.filter.ts`, `*.decorator.ts`, `*.exception.ts`, `*.utils.ts`, `typeorm-transaction-manager.ts`). Excluidos: `*.entity.ts`, `*.module.ts`, `*.dto.ts`, `*.port.ts`, `*.repository.ts` (interfaces/abstractos puros), `typeorm-*.repository.ts` y `typeorm-*.query.ts` (cubiertos por integración/E2E), `main.ts`, `data-source.ts`, `migrations/`, `seeds/`. |
| **Imports y ESLint**                       | Rutas relativas dentro de `src/`; alias `@/*` solo en `test/`. ESLint bloquea: (1) `typeorm`/`@nestjs/*`/`application`/`infrastructure` en `domain/`; (2) `typeorm`/`@nestjs/typeorm`/`infrastructure`/`*.entity`/`BadRequestException`/`NotFoundException`/etc. en `application/`; (3) `@/*` en `src/`; (4) `*.spec.ts` en `src/`.                                                                                                                                                                                                                                                                                                                                                                                                                                        |

---

## Criterios de Aceptación (Definition of Done)

1. **Arquitectura y pureza verificadas**:
   - Existen exactamente los 14 contextos + `shared/` + `app.module.ts` + `main.ts` en `backend/src/`.
   - No existen `backend/src/domain/`, `backend/src/application/`, `backend/src/infrastructure/` ni `backend/tests/`.
   - `0` archivos en `backend/src/*/domain/**` o `backend/src/*/application/**` importan `typeorm`, `@nestjs/typeorm`, `*.entity`, `infrastructure/` o excepciones HTTP de NestJS.
   - `0` apariciones de `forwardRef` en módulos NestJS del backend.
   - `0` archivos `*.spec.ts` o `*.e2e-spec.ts` dentro de `backend/src/`.
2. **Cobertura espejo 1:1**:
   - El 100% de los archivos con lógica/comportamiento en `backend/src/` tiene su `.spec.ts` en la ruta espejo exacta dentro de `backend/test/`.
   - Los 3 specs monolíticos (`commitments.spec.ts`, `loans.spec.ts`, `credit-cards.spec.ts`) han sido divididos en specs 1:1 sin perder ningún caso de prueba previo.
3. **Quality Gates en verde**:
   - `npm run format:check` → exit code `0`.
   - `npm run validate` (`type-check && lint && test`) → `0 errors`, `0 warnings`, 100% de tests en verde.
   - `npm run build --workspace=backend` → `dist/` compilado limpiamente sin referencias sin resolver a `@/*`.
   - `data-source.ts` resuelve automáticamente las 27 entidades TypeORM y las 15 migraciones.
   - Contratos HTTP y payloads de error (`DomainExceptionFilter`) 100% compatibles con los tests E2E existentes y el frontend.
4. **Documentación sincronizada**:
   - `AGENTS.md`, `backend/package.json` y `.agents/skills/contawave-deployment/` reflejan fielmente la nueva arquitectura Clean Architecture + DIP, rutas y reglas.
