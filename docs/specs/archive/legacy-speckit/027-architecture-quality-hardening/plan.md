# Master Implementation Plan — Spec `027`: Remediación Global de Arquitectura, Dependencias y Calidad Determinista

**Spec ID:** `027-architecture-quality-hardening`  
**Spec:** [spec.md](./spec.md)  
**Task Tracker (Estado Vivo):** [tasks.md](./tasks.md)  
**Status:** Approved & Sealed — Ready for Orchestrator Execution  
**Audit:** Auditado por subagente independiente **Specification Analyst & Auditor** (21 hallazgos incorporados) y aprobado con todas las decisiones cerradas.

---

## 1. Goal Description

Ejecutar una remediación global e integral del monorepo **ContaWave** (`shared` + `backend` + `frontend`) para establecer una base moderna, libre de vulnerabilidades críticas/altas, estricta en Clean Architecture y blindada por controles deterministas locales:

1. **Dependencias al día y seguridad limpia (`0` `overrides`, `0` CVEs críticos/altos):** Actualizar el 100% de dependencias y devDependencies a sus máximas versiones estables compatibles del ecosistema, eliminar versiones `alpha`/`beta`, eliminar el bloque `overrides` y paquetes parche (`multer`, `uuid`), reemplazar `exceljs` → `@cj-tech-master/excelts` (0 deps), reemplazar `jest-environment-jsdom` → `@happy-dom/jest-environment` (elimina CVE HIGH `parse5`), mantener la integración oficial `@nestjs/typeorm@^12.0.4` + `typeorm@^0.3.31` y actualizar los 4 Dockerfiles a `FROM node:26-alpine` sin `--legacy-peer-deps`.
2. **Taxonomía Canónica de los 14 Bounded Contexts + Mappers 100% Puros:** Estandarizar las subcarpetas de `domain/`, `application/` e `infrastructure/` en `backend/src/` (con espejo 1:1 en `backend/test/`), extraer toda lógica de negocio, acceso a datos, reloj implícito y cálculo de KPIs fuera de `credit-card-mapper.ts`, `loan-mapper.ts`, `commitment-mapper.ts` y `user-profile.mapper.ts`, y blindar todas las fronteras con reglas componibles en ESLint 10.
3. **ESLint 10 Flat Config + SonarJS v4.2.3 + Cero Excepciones Heredadas:** Migrar `.eslintrc.json` / `.eslintignore` a `eslint.config.mjs` (ESLint `10.17.0`, `@eslint/js@10.0.1`, `typescript-eslint@8.79.0`, `eslint-plugin-sonarjs@4.2.3`, `globals@17.15.1`) con arreglos componibles de reglas (cero _rule-wipeout_), refactorizando el **100%** de los archivos heredados que violan `cognitive-complexity`, `no-nested-conditional`, `no-nested-functions` y nuevas reglas de SonarJS v4 (**0 listas de archivos heredados excluidos**).
4. **Knip Cero Excepciones y Contratos Compartidos:** `knip.json` con `0 ignoreDependencies` y `0 configuration hints`, contrato de flujo de caja real vs proyectado centralizado en `@sistema-contable/shared` (sin `/** @public */`), e IPs LAN de `frontend/next.config.js` parametrizadas vía `NEXT_ALLOWED_DEV_ORIGINS`.
5. **Cobertura Real Bloqueante ≥ 80% en los 3 Workspaces:**
   - `shared`: suite Jest propia (`shared/test/`) + `shared/tsconfig.build.json` con piso bloqueante `>= 80%` en S/B/F/L.
   - `backend`: branches globales `71.22% → >= 80%`, piso bloqueante global `90/80/92/90` + `95–100%` en `domain/` y los 4 motores financieros (`commitment-calculator`, `credit-card-calculator`, `credit-card-statement-calculator`, `loan-calculator`, `balance-update.service`).
   - `frontend`: `collectCoverageFrom` real sobre el 100% de `src/**/*.{ts,tsx}` (incluyendo los 34 archivos hoy en 0%), subiendo de `58.3/53.5/50.4/59.3%` a piso bloqueante `>= 80%` en S/B/F/L.
6. **Smoke Test E2E Completo en Navegador (16 pasos):** Verificación real de los **14 bounded contexts** + flujos de ciclo de vida de cuenta (`logout`, `signup`, `delete-account`) siguiendo [docs/FEATURE_MAP.md](../../docs/FEATURE_MAP.md), finalizando con `docker compose down`.

---

## 2. Reglas Innegociables (Non-Negotiable Invariants)

El agente orquestador y todos sus subagentes **JAMÁS** pueden violar ninguna de estas 10 reglas. Cualquier incumplimiento invalida la fase:

1. **Cero `overrides` y cero parches de dependencias:** Prohibido mantener o reintroducir `"overrides"` en `package.json`, así como dependencias transitivas dummy (`multer`, `uuid`) o flags `--legacy-peer-deps` / `--force` (ni en local ni en los 4 `Dockerfile`).
2. **Cero listas de exclusión heredadas en `eslint.config.mjs`:** Prohibido excluir archivos productivos heredados de `sonarjs/cognitive-complexity`, `sonarjs/no-nested-conditional`, `sonarjs/no-nested-functions` o cualquier regla de SonarJS v4. Prohibido `eslint-disable` sin justificación técnica crítica documentada.
3. **Cero `ignoreDependencies` artificiales en `knip.json`:** Todo paquete declarado debe tener uso real o eliminarse; imports solo de tipos usan `import type`.
4. **Mappers 100% Puros y Deterministas:** Ningún archivo en `**/mappers/**` puede contener funciones `async`, `Promise`, `throw`, `new Date()` / lectura implícita de reloj del sistema, imports de `repositories/`, `ports/`, `use-cases/`, `services/`, `DataSource`, `EntityManager` ni cálculos de KPIs o derivación contable.
5. **Partida Doble y Ownership Inmutables:** Toda transacción cumple $\sum \text{Debe} = \sum \text{Haber}$ en aislamiento `SERIALIZABLE`. Cero estados `REVERSED`; ownership estricto de sub-ledgers (`COMMITMENT`, `LOAN`, `CREDIT_CARD`, `BALANCE_ADJUSTMENT`).
6. **Cero Regresión de Contratos Externos ni Esquema BD:** Rutas HTTP, códigos de estado, payloads JSON de respuesta/error (incluidos `@Controller(['api/v1/danger-zone', 'api/danger-zone'])`) y las **16 migraciones** existentes en `backend/src/shared/infrastructure/database/migrations/` permanecen 100% equivalentes.
7. **Imports y Espejo 1:1 en Backend:** Solo rutas relativas dentro de `backend/src/` (cero `@/*`); alias `@/*` exclusivo de `backend/test/`; cero `*.spec.ts` / `*.e2e-spec.ts` dentro de `backend/src/`; toda unidad con lógica en `backend/src/` tiene su `.spec.ts` espejo exacto en `backend/test/`.
8. **Cobertura Real sin Trampas:** Prohibido excluir archivos productivos con lógica de `collectCoverageFrom` para inflar porcentajes; prohibido escribir tests vacíos o sin aserciones reales.
9. **Manual de Marca y Guardrails UI:** Cero utilidades arbitrarias Tailwind (`w-[...]`, `text-[...]`), cero `font-extrabold`, cero HEX inline, `inputMode` obligatorio en `<input type="number">`, `tabular-nums` en importes.
10. **Cero Avance de Fase con Gate Rojo:** Ninguna fase puede iniciar sin que el **Exit Gate** de la fase anterior retorne `exit code 0` y sin actualizar el estado en [tasks.md](./tasks.md).

---

## 3. Decisiones Arquitectónicas Selladas

1. **Runtime Node 26 Alpine en los 4 Dockerfiles:** `backend/Dockerfile`, `backend/Dockerfile.dev`, `frontend/Dockerfile`, `frontend/Dockerfile.dev` pasan a `FROM node:26-alpine` (alineado con Node local `v26.13.1` y `@types/node@^26.6.12`) y se eliminan todos los `--legacy-peer-deps`.
2. **Integración oficial `@nestjs/typeorm@^12.0.4` + `typeorm@^0.3.31`:** Se conserva el ecosistema oficial de NestJS (`TypeOrmModule.forRootAsync`/`forFeature`, `@InjectDataSource()`, `getRepositoryToken`). `npm audit --audit-level=high` debe devolver **`0` críticas y `0` altas**; se acepta temporalmente la única cadena moderada upstream (`typeorm@0.3.31 → glob@10.5.0`) sin introducir `overrides` ni `--legacy-peer-deps`.
3. **TypeScript `^6.0.3` (máxima estable compatible):** `@nestjs/cli@12.1.0` depende de `"typescript": "~6.0.2"`, y `typescript@6.0.3` cumple tanto `typescript-eslint@8.79.0` (`<6.1.0`) como `ts-jest@29.4.16` (`<7`). Se unifican los 4 workspaces en `typescript@^6.0.3` (adaptando opciones deprecadas de `backend/tsconfig.json`). Solo si `next@16.5.3` o `ts-jest` presentara incompatibilidad real con TS 6.0 durante `T1.1`, se documenta el error exacto y se alinea a `^5.9.3` verificando que `nest build` compile limpio.
4. **Reemplazos de librerías con CVEs HIGH sin parche upstream:**
   - `exceljs@4.4.0` (CVE HIGH `unzipper`) → **`@cj-tech-master/excelts@^10.2.0`** (0 dependencias runtime; envolver `Buffer.from(await workbook.xlsx.writeBuffer())` ya que devuelve `Uint8Array`).
   - `jest-environment-jsdom` (CVE HIGH `parse5` en `jsdom@26`, incluso en `30.5.2`) → **`@happy-dom/jest-environment@^21.0.4`** (0 CVEs, más rápido; validar todos los mocks DOM existentes).
5. **Limpieza post-Smoke Test E2E (Fase 7):** Al finalizar el smoke test completo en navegador, detener `backend:dev` y `frontend:dev`, restaurar `frontend/next-env.d.ts` si corresponde y ejecutar `docker compose down` (sin `-v`).

---

## 4. Arquitectura de Fases (Orquestación)

```mermaid
flowchart TD
    F1["Fase 1: Upgrade Total Dependencias + 0 CVEs High/Crit<br/>+ NestJS 12 + TypeORM 0.3.31 + Zod 4 + Tailwind 4.3 + Node 26 + Shared Jest"] --> F2A["Fase 2 — Ola 2A: Contextos Fundacionales<br/>(shared, auth, currencies, accounts, periods)"]
    F2A --> F2B["Fase 2 — Ola 2B (Paralela): Resto de Contextos<br/>+ Purificación Total de Mappers (commitments, loans, credit-cards)"]
    F2B --> F2C["Fase 2 — Ola 2C: Seeds, Jest Paths & Verificación Espejo 1:1"]
    F2C --> F3["Fase 3: ESLint 10 Flat Config Componible + SonarJS v4<br/>+ Guardrails Subcarpetas + Knip 0 Excepciones"]
    F3 --> F4["Fase 4: Refactor Cero-Excepciones SonarJS v4<br/>(4 olas paralelas: shared, backend A/B, frontend + scripts)"]
    F4 --> F5["Fase 5: Cobertura Real Bloqueante >= 80%<br/>(Paralelo: shared, backend branches, frontend 3 oleadas)"]
    F5 --> F6["Fase 6: Pipeline validate (con shared:build),<br/>Git Hooks, .gitignore & Docs (AGENTS.md + FEATURE_MAP)"]
    F6 --> F7["Fase 7: Smoke Test E2E Completo en Navegador<br/>(16 pasos: 14 Bounded Contexts + Auth/Delete-Account + down)"]
```

---

## 5. Detalle Técnico por Fases

### FASE 1: Upgrade Total de Dependencias, Seguridad (`0 overrides`, `0 CVEs High/Crit`), Node 26 y Scaffold Jest de `shared`

#### Matriz Exacta de Dependencias Objetivo

| Workspace    | Paquete                                                                         | Versión Actual                                         | Versión Objetivo                                                                                                                                                                                                                                                                                            | Motivo / Impacto                                                                |
| :----------- | :------------------------------------------------------------------------------ | :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **root**     | `multer`, `uuid` (deps) + `overrides`                                           | `^2.3.0`, `^11.1.1`                                    | **ELIMINAR**                                                                                                                                                                                                                                                                                                | Parches innecesarios tras NestJS 12 y `@cj-tech-master/excelts`                 |
| **root**     | `ts-node`, `tsconfig-paths` (devDeps)                                           | `^10.9.2`, `^4.2.0`                                    | **ELIMINAR**                                                                                                                                                                                                                                                                                                | Sin uso en raíz (`backend` conserva su `ts-node`)                               |
| **root**     | `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-sonarjs`, `globals` | `eslint@8.57`, `@ts-eslint/*@8.62`, `sonarjs@3.0.7`    | `eslint@^10.17.0`, `@eslint/js@^10.0.1`, `typescript-eslint@^8.79.0`, `eslint-plugin-sonarjs@^4.2.3`, `globals@^17.15.1`                                                                                                                                                                                    | Elimina CVEs `minimatch`/`semver`, habilita Flat Config ESLint 10               |
| **root**     | `prettier`, `lint-staged`, `husky`, `jscpd`, `knip`, `typescript`               | varios (`ts@5.3.3`)                                    | `prettier@^3.10.3`, `lint-staged@^17.7.1`, `husky@^9.1.7`, `jscpd@^5.5.0`, `knip@^6.59.0`, `typescript@^6.0.3` _(fallback `^5.9.3` solo si Next/ts-jest falla)_                                                                                                                                             | Máxima estable compatible                                                       |
| **shared**   | `zod`, `typescript` + devDeps Jest                                              | `zod@^3.23.8`, `ts@^5.3.3`                             | `zod@^4.6.7`, `typescript@^6.0.3`, `jest@^30.5.2`, `ts-jest@^29.4.16`, `@types/jest@^30.0.0`                                                                                                                                                                                                                | Elimina CVE HIGH en `zod`; habilita suite Jest en `shared` desde Fase 1         |
| **backend**  | `@nestjs/{common,core,platform-express,testing}`                                | `^11.2.3`                                              | `^12.7.6`                                                                                                                                                                                                                                                                                                   | Elimina CVEs HIGH en `multer`/`body-parser`/`proxy-addr` (Express 5)            |
| **backend**  | `@nestjs/{jwt,passport,cli,typeorm}`                                            | `^11.0.0`                                              | `@nestjs/jwt@^12.0.6`, `@nestjs/passport@^12.0.3`, `@nestjs/cli@^12.1.0`, `@nestjs/typeorm@^12.0.4`                                                                                                                                                                                                         | Elimina CVE moderado `glob` en CLI; mantiene integración oficial NestJS-TypeORM |
| **backend**  | `@nestjs/schematics`, `multer`, `uuid`                                          | presentes                                              | **ELIMINAR**                                                                                                                                                                                                                                                                                                | Elimina dependencias no usadas / parches artificiales                           |
| **backend**  | `typeorm`, `pg`, `dotenv`, `class-validator`, `rxjs`, `zod`                     | `typeorm@0.3.20`, `pg@8.12`, `dotenv@16.4`, `zod@3.23` | `typeorm@^0.3.31`, `pg@^8.23.1`, `dotenv@^18.0.10`, `class-validator@^0.15.1`, `rxjs@^7.8.2`, `zod@^4.6.7`                                                                                                                                                                                                  | Máxima TypeORM compatible con `@nestjs/typeorm@12.0.4` + elimina CVE HIGH `zod` |
| **backend**  | `exceljs` → `@cj-tech-master/excelts`                                           | `exceljs@^4.4.0`                                       | `@cj-tech-master/excelts@^10.2.0`                                                                                                                                                                                                                                                                           | Elimina CVE HIGH `unzipper` (0 dependencias runtime)                            |
| **backend**  | `jest`, `ts-jest`, `supertest`, `@types/*`, `typescript`                        | `jest@29.7`, `supertest@6.3`, `ts@5.3.3`               | `jest@^30.5.2`, `ts-jest@^29.4.16`, `supertest@^7.3.2`, `@types/jest@^30.0.0`, `@types/supertest@^7.2.1`, `@types/express@^5.0.6`, `@types/passport-jwt@^4.0.2`, `@types/node@^26.6.12`, `typescript@^6.0.3`                                                                                                | Elimina deprecated `superagent@8` y unifica Jest 30 + Node 26                   |
| **frontend** | `next`, `react`, `react-dom`                                                    | `next@16.3.5`, `react@19.0.0`                          | `next@^16.5.3`, `react@^19.3.1`, `react-dom@^19.3.1`                                                                                                                                                                                                                                                        | Elimina CVE **CRITICAL** en Next.js                                             |
| **frontend** | `tailwindcss`, `@tailwindcss/postcss`, `postcss`                                | `4.0.0-alpha.15`, `8.4.38`                             | `tailwindcss@^4.3.5`, `@tailwindcss/postcss@^4.3.5`, `postcss@^8.5.35` (evaluar mover plugins PostCSS a `devDependencies` si `next start` no los requiere)                                                                                                                                                  | Sale de `alpha.15` a Tailwind v4.3 estable                                      |
| **frontend** | `lucide-react`, `recharts`, `tailwind-merge`                                    | `0.395`, `3.9.0`, `2.3.0`                              | `lucide-react@^1.96.0`, `recharts@^3.11.3` _(verificar peer `react-is`)_, `tailwind-merge@^3.7.3`                                                                                                                                                                                                           | Máximas estables (95 íconos `lucide-react` verificados en `1.96.0`)             |
| **frontend** | `jest`, `ts-jest`, `@testing-library/*`, DOM env, `@types/*`, `typescript`      | `jest@29.7`, `jsdom@30.4.1`, `ts@5.8.2`                | `jest@^30.5.2`, `ts-jest@^29.4.16`, `@testing-library/dom@^10.4.2`, `@testing-library/jest-dom@^8.0.0`, `@testing-library/react@^16.3.3`, **`@happy-dom/jest-environment@^21.0.4`**, `@types/jest@^30.0.0`, `@types/react@^19.3.4`, `@types/react-dom@^19.3.0`, `@types/node@^26.6.12`, `typescript@^6.0.3` | Elimina CVE HIGH `parse5` de `jsdom@26` y unifica Jest 30 + Node 26             |

#### Breaking Changes Clave de Fase 1

- **Zod v4 (`T1.2`):** 23 ocurrencias de `z.ZodIssueCode.custom` → `'custom'` (`shared/src/index.ts` ×9, `shared/src/credit-cards.ts` ×14); 3 usos de `z.record(z.any())` (`shared/src/index.ts:218,841,857`) → `z.record(z.string(), z.unknown())`; `z.nativeEnum(X)` → `z.enum(X)`; `errorMap` (`shared/src/index.ts:675`) → `error`; UUID nil en `create-account.use-case.spec.ts:76` a RFC-4122 válido; `ZodValidationPipe<T>` usando `ZodType<T, unknown>`.
- **Tailwind CSS 4.3.5 (`T1.5`):** `frontend/src/app/globals.css:63` migrar `@variant dark (&:where(.dark, .dark *));` → `@custom-variant dark (&:where(.dark, .dark *));`.
- **Excel (`T1.4`):** `@cj-tech-master/excelts` devuelve `Uint8Array`; envolver `Buffer.from(await workbook.xlsx.writeBuffer())` en `export-excel.service.ts`.
- **Express 5 / NestJS 12 / `dotenv@18` / Jest 30 (`T1.5`):** `import type { Response } from 'express'`; verificar `periodIds[]` (añadir `app.set('query parser', 'extended')` en `main.ts` si Express 5 lo requiere); `{ quiet: true }` en `dotenv` si imprime banner; `--testPathPattern` → `--testPathPatterns` en `backend/package.json`; `@happy-dom/jest-environment` validando `ResizeObserver`, `getBoundingClientRect`, `window.matchMedia`, `URL.createObjectURL`, `scrollIntoView`.
- **Scaffold Jest `shared/` (`T1.6`):** `shared/tsconfig.build.json` (`rootDir: "./src"`, `include: ["src/**/*"]`), `shared/tsconfig.json` (`rootDir: "."`, `include: ["src/**/*", "test/**/*"]`), `shared/jest.config.js`, y migración de `backend/test/onboarding/application/shared-contracts.spec.ts` → `shared/test/shared-contracts.spec.ts`.
- **Dockerfiles (`T1.7`):** `FROM node:26-alpine` y `0` `--legacy-peer-deps` en `backend/Dockerfile`, `backend/Dockerfile.dev`, `frontend/Dockerfile`, `frontend/Dockerfile.dev`.

**Exit Gate Fase 1:** `npm audit --audit-level=high` (`0` high/critical) + `npm run shared:build && npm run type-check && npm test --workspace=shared && npm test --workspace=backend && npm test --workspace=frontend && npm run build`.

---

### FASE 2: Taxonomía Canónica de Bounded Contexts, Purificación Total de Mappers y Espejo 1:1

#### Taxonomía Canónica y Convención Única de Nombres (`backend/src/<contexto>/`)

- **Cero carpetas vacías / cero `.gitkeep`**.
- **Convenciones:** calculadoras `*-calculator.ts`, helpers `*.helper.ts` (renombrando `transaction-guards.ts`, `credit-card-review-trigger.ts`, `credit-card-payment-plan-builder.ts`), adaptadores `*.adapter.ts` / `typeorm-*.adapter.ts` (renombrando `google-token-verifier.service.ts` y `jwt-token-signer.service.ts` en `auth/infrastructure/adapters/`), mappers `*.mapper.ts`.

```text
backend/src/<contexto>/
├── domain/{models,calculators,exceptions,repositories,utils}/
├── application/{use-cases,services,mappers,helpers,adapters,ports}/
└── infrastructure/
    ├── <contexto>.module.ts
    ├── http/{*.controller.ts,dto,guards,decorators,strategies,helpers,filters,pipes}/
    ├── adapters/
    └── persistence/{entities,mappers,repositories,queries,adapters}/
```

#### Purificación de Mappers

- **`credit-cards` (`credit-card-mapper.ts` 618L):** dividir en `domain/calculators/credit-card-statement-calculator.ts` (puro) + `application/services/credit-card-read.service.ts` (`@Injectable()`, registrado en `CreditCardsModule`, actualiza 14 use cases + `credit-card-payment-plan-builder.helper.ts` + `credit-card-harness.ts`) + `application/mappers/credit-card.mapper.ts` (100% puro, síncrono, sin `new Date()`).
- **`commitments` (`commitment-mapper.ts` 171L):** mover `computeCommitmentsKpis` y `deriveCommitmentView` a `domain/calculators/commitment-calculator.ts`; dejar `application/mappers/commitment.mapper.ts` 100% puro sin `getTodayIsoDate()`.
- **`loans` (`loan-mapper.ts` 193L):** añadir `deriveLoanView` en `domain/calculators/loan-calculator.ts`; dejar `application/mappers/loan.mapper.ts` 100% puro sin `getTodayIsoDate()`.
- **`auth`:** mover `user-profile.mapper.ts` a `application/mappers/user-profile.mapper.ts`.
- **Persistencia (9 archivos):** mantener en `infrastructure/persistence/mappers/*.mapper.ts` asegurando CC <= 15 y 0 reloj implícito.

#### Olas sin Colisiones

- **Ola 2A (`T2.1`):** `shared/`, `auth/`, `currencies/`, `accounts/`, `periods/` + tests espejo 1:1.
- **Ola 2B (Paralela tras 2A):** `T2.2` (`ledger`, `budgets`, `dashboard`, `reports`, `backup`, `settings`, `onboarding` + 4 `typeorm-*.adapter.ts` a `persistence/adapters/`), `T2.3` (`commitments` + `loans`), `T2.4` (`credit-cards`).
- **Ola 2C (`T2.5`):** dueño único de `seeds/**`, actualización de rutas en `backend/jest.config.js` (añadiendo `credit-card-statement-calculator.ts` a `98/80/100/98`) y auditoría espejo 1:1 (excl. `integration/`, `e2e/`, `helpers/*-harness.ts`).

**Exit Gate Fase 2:** `npm run type-check && npm run test:unit --workspace=backend -- --coverage && npm run test:integration --workspace=backend && npm run test:e2e --workspace=backend && npm run build --workspace=backend` + `0` archivos sueltos en raíz de `domain/`/`application/` + `0` `async`/`throw`/`new Date()` en `**/mappers/**`.

---

### FASE 3: ESLint 10 Flat Config Componible + SonarJS v4 + Guardrails + Knip Cero Excepciones

- **`T3.1` (`eslint.config.mjs`):** eliminar `.eslintrc.json` + `.eslintignore`; usar arreglos componibles con spread explícito (evita _rule-wipeout_ entre bloques `backend/src`, `application`, `mappers`, `helpers`, `dto`, `credit-cards`); declarar `languageOptions`/`globals` explícitos para `**/*.js` (commonjs + node), `**/*.mjs` (module + node), `backend/**/*.ts` (node), `frontend/**/*.{ts,tsx}` (browser + node); bloquear archivos sueltos en raíz de `domain/` y `application/`; bloquear `async`/`throw`/`new Date()` y repos/ports/services/use-cases en `**/mappers/**`; **0 listas de archivos productivos heredados**.
- **`T3.2` (Contrato de flujo de caja DRY):** mover `ForecastPeriodStatus`, `CashFlowAccountForecast` y `CashFlowStatementForecastReport` a `shared/src/index.ts`, eliminar `/** @public */`, tipar `CashFlowStatementForecastUseCase`, `ReportsController.getCashFlowRealVsProjected`, `api.reports.realVsProjectedCashFlow` (`frontend/src/services/api.ts:696`) y alinear `frontend/src/components/reports/forecast-helpers.ts`.
- **`T3.3` (`frontend/next.config.js`):** parametrizar IPs LAN vía `NEXT_ALLOWED_DEV_ORIGINS` (documentada en `.env.example`), eliminando override `sonarjs/no-hardcoded-ip`.
- **`T3.4` (`knip.json`):** añadir `"src/**/*.css"` a `frontend.project`, registrar `shared` workspace, validar `import type { Response } from 'express'`, logrando `0` issues, `0` hints, **`0 ignoreDependencies`**.

**Exit Gate Fase 3:** `npm run shared:build && npm run type-check && npm run check:dead-code && npm run check:guardrails` + reporte JSON de `npx eslint .` (ESLint 10 + SonarJS v4.2.3) para Fase 4.

---

### FASE 4: Refactorización Cero-Excepciones SonarJS v4 (4 Olas Paralelas)

- **`T4.1`:** `shared/src/` + `scripts/check-guardrails.mjs` (incluyendo `ARBITRARY_TAILWIND_RE`).
- **`T4.2`:** `backend/src/` Grupo A (`accounts`, `auth`, `backup`, `currencies`, `dashboard`, `ledger`, `onboarding`, `periods`, `settings`).
- **`T4.3`:** `backend/src/` Grupo B (`budgets`, `commitments`, `credit-cards`, `loans`, `reports`).
- **`T4.4`:** `frontend/src/` (29 archivos CC + 48 ternarios anidados + 5 funciones anidadas + reglas SonarJS v4).
- Control tras cada ola: `npm run check:duplication` (`< 2%`), `npm run check:guardrails`, `npm run type-check` y tests.

**Exit Gate Fase 4:** `npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm test --workspace=shared && npm test --workspace=backend && npm test --workspace=frontend`.

---

### FASE 5: Cobertura Real Bloqueante ≥ 80% en los 3 Workspaces (Paralelo por Workspace)

- **`T5.1` (`shared/`):** activar `coverageThreshold: 80/80/80/80` en `shared/jest.config.js`; completar `account-policies.spec.ts`, `money-input.spec.ts`, `credit-cards.spec.ts`, `dashboard.spec.ts`, `index.spec.ts`.
- **`T5.2` (`backend/`):** subir branches `71.22% → >= 80%` (cubriendo `system-account.service`, `cash-flow-statement`, `get-dashboard-summary`, `close-or-adjust-statement`, `create-installment-plan`, `credit-card-payment-plan-builder.helper`, `update-loan-plan`, `income-statement-forecast`, `apply-budget-driver`, `get-budget-control`, `credit-card-read.service`, `credit-card-statement-calculator`); fijar `global: 90/80/92/90` + `domain/` `95/80/95/95` + 4 calculadores `98/80-90/100/98` + `balance-update.service` `95/88/100/95`.
- **`T5.3` (`frontend/` Oleada A):** añadir stub CSS `src/tests/__mocks__/styleMock.ts`, `collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/tests/**', '!src/types/**', '!src/**/*.d.ts']` y `coverageThreshold: 80/80/80/80` en `frontend/jest.config.js`; crear `api.test.ts`, `AuthContext.test.tsx`, `ThemeAndSearchContext.test.tsx`.
- **`T5.4` (`frontend/` Oleada B):** cubrir los 34 archivos hoy en 0% (`BudgetControlPage`, `TransactionsPage` + `TransactionFilters`, `ForecastReportWorkspace`, `PeriodsPage`, `IncomeStatementPage`, `SettingsPage`, `AuthAndRedirectPages` con mock de `next/font/google`, `LoanAndCardDetailPages`).
- **`T5.5` (`frontend/` Oleada C):** reforzar componentes parciales (`BudgetMobileView`, modales de compromisos y tarjetas, `LoanPlanForm`, `budgets/matrix`, `accounts/page`, `commitments/[id]`, `commitments/new`, `GoogleSignInButton`) hasta superar `>= 80%` en S/B/F/L.

**Exit Gate Fase 5:** `npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm test --workspace=frontend -- --coverage && npm run lint && npm run check:dead-code && npm run check:duplication`.

---

### FASE 6: Pipeline Unificado, Git Hooks, `.gitignore` y Documentación

- **`T6.1`:** `package.json` `"validate"` incluye `npm run shared:build` al inicio y `--coverage` en los 3 workspaces + integración + E2E.
- **`T6.2`:** `.husky/pre-push` incluye `npm run shared:build`, `check:duplication`, `check:dead-code` y cobertura bloqueante de los 3 workspaces; `.husky/pre-commit` se mantiene liviano.
- **`T6.3`:** añadir `coverage/` a `.gitignore` y ejecutar `git rm -r --cached backend/coverage`.
- **`T6.4`:** sincronizar `AGENTS.md` (§1, §5, §6), `docs/FEATURE_MAP.md` (`16 migraciones`) y correr `npm run format && npm run format:check`.

**Exit Gate Fase 6:** `npm audit --audit-level=high && npm run format:check && npm run validate && npm run build` + `git status` limpio de `coverage/` y `frontend/next-env.d.ts`.

---

### FASE 7: Smoke Test End-to-End en Navegador (`docs/FEATURE_MAP.md` — 16 Pasos)

- **`T7.1`:** levantar Postgres Docker, compilar `shared`, aplicar las 16 migraciones, sembrar `default`, iniciar `backend:dev` (`:3001`) y `frontend:dev` (`:3000`).
- **`T7.2`:** ejecutar los 16 pasos reales con escritura + recarga + `0` errores HTTP/consola (1 `auth` login → 2 `dashboard` → 3 `accounts` & `categories` → 4 `ledger` → 5 `periods` → 6 `budgets` → 7 `commitments` → 8 `loans` → 9 `credit-cards` → 10 `reports` + Balance comparativo Express 5 + descarga `.xlsx` `@cj-tech-master/excelts` → 11 `currencies` → 12 `backup` → 13 `settings` reset-data → 14 `onboarding` → 15 `auth` logout + `/signup` desechable → 16 `settings` delete-account desechable + verificación de toggle modo oscuro Tailwind 4.3.5).
- **`T7.3`:** detener `backend:dev` y `frontend:dev`, restaurar `frontend/next-env.d.ts` si corresponde (`npm run check:guardrails`), ejecutar `docker compose down`, y documentar el resultado final.
