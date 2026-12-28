# Task Tracker (Estado Vivo de Ejecución) — Spec `027`: Remediación Global

**Spec:** [spec.md](./spec.md) | **Plan Técnico:** [plan.md](./plan.md)  
**Regla para el Agente Orquestador:** Actualizar cada checkbox `[x]` al completar y verificar la tarea. **Prohibido iniciar la siguiente fase** sin haber marcado el **Exit Gate** de la fase actual en `[x]`.

---

## FASE 1: Upgrade Total de Dependencias, Seguridad (`0 overrides`, `0 CVEs High/Crit`), Node 26 y Scaffold Jest de `shared`

- [ ] **T1.1** Actualizar los 4 `package.json` (`root`, `shared`, `backend`, `frontend`) según la matriz de `plan.md §5`: eliminar `overrides`, eliminar `multer`/`uuid`/`ts-node`/`tsconfig-paths`/`@nestjs/schematics`, subir a ESLint `10.17.0`, `@eslint/js@10.0.1`, `typescript-eslint@8.79.0`, `eslint-plugin-sonarjs@4.2.3`, `globals@17.15.1`, NestJS `12.7.6`, `@nestjs/typeorm@^12.0.4`, `typeorm@^0.3.31`, Zod `4.6.7`, Next `16.5.3`, React `19.3.1`, Tailwind `4.3.5`, Jest `30.5.2`, `@happy-dom/jest-environment@^21.0.4`, `@cj-tech-master/excelts@^10.2.0`, `@types/node@^26.6.12`, TypeScript `^6.0.3` (fallback `^5.9.3` solo si Next/ts-jest falla). Regenerar `package-lock.json` limpio con `npm install` sin `--legacy-peer-deps`.
- [ ] **T1.2** Migrar `shared/` y `backend/` a Zod v4 (`zod@^4.6.7`): 23 `z.ZodIssueCode.custom` → `'custom'`, 3 `z.record(z.any())` → `z.record(z.string(), z.unknown())`, `z.nativeEnum` → `z.enum`, `errorMap` → `error`, UUID nil de test en `create-account.use-case.spec.ts:76` a RFC-4122, y firma de `ZodValidationPipe<T>` (`ZodType<T, unknown>`).
- [ ] **T1.3** Validar `@nestjs/typeorm@^12.0.4` + `typeorm@^0.3.31` + `pg@^8.23.1` con `DatabaseModule`, `data-source.ts`, las 16 migraciones, los seeds y las suites de integración y E2E.
- [ ] **T1.4** Reemplazar `exceljs` por `@cj-tech-master/excelts@^10.2.0` en `export-excel.service.ts` (`Buffer.from(await workbook.xlsx.writeBuffer())`), `reports.controller.ts` y `export-excel.service.spec.ts`.
- [ ] **T1.5** Adaptar breaking changes de Tailwind `4.3.5` (`@variant dark` → `@custom-variant dark` en `frontend/src/app/globals.css:63`), NestJS 12 / Express 5 (`import type { Response } from 'express'`, `periodIds[]` query parser), `dotenv@18` (`quiet`), Jest 30 (`--testPathPatterns` en `backend/package.json`) y `@happy-dom/jest-environment` en `frontend/jest.config.js` (validar mocks DOM de las 44 suites existentes).
- [ ] **T1.6** Crear `shared/tsconfig.build.json` (`rootDir: "./src"`), actualizar `shared/tsconfig.json` (`include: ["src/**/*", "test/**/*"]`), crear `shared/jest.config.js`, activar `"test": "npx jest"` en `shared/package.json` y migrar `backend/test/onboarding/application/shared-contracts.spec.ts` → `shared/test/shared-contracts.spec.ts`.
- [ ] **T1.7** Actualizar los 4 Dockerfiles (`backend/Dockerfile`, `backend/Dockerfile.dev`, `frontend/Dockerfile`, `frontend/Dockerfile.dev`) a `FROM node:26-alpine` y eliminar todo `--legacy-peer-deps`.
- [ ] **EXIT GATE FASE 1:** `npm audit --audit-level=high` (`0` high/critical) + `npm run shared:build && npm run type-check && npm test --workspace=shared && npm test --workspace=backend && npm test --workspace=frontend && npm run build` → `exit code 0`.

---

## FASE 2: Taxonomía Canónica de Bounded Contexts, Purificación Total de Mappers y Espejo 1:1

### Ola 2A (Secuencial primero — Fundacionales)

- [ ] **T2.1** Reorganizar `shared/`, `auth/` (incluyendo `infrastructure/adapters/{google-token-verifier,jwt-token-signer}.adapter.ts`, `infrastructure/http/{helpers,decorators,guards,strategies}/`, `application/mappers/user-profile.mapper.ts`), `currencies/`, `accounts/`, `periods/` + sus tests espejo 1:1 en `backend/test/`.

### Ola 2B (Paralela tras congelar Ola 2A)

- [ ] **T2.2** Reorganizar `ledger/` (renombrando `transaction-guards.helper.ts`, `credit-card-review-trigger.helper.ts`), `budgets/`, `dashboard/`, `reports/`, `backup/`, `settings/`, `onboarding/` + mover los 4 `typeorm-*.adapter.ts` a `persistence/adapters/` + tests espejo 1:1.
- [ ] **T2.3** Reorganizar y purificar `commitments/` (mover `computeCommitmentsKpis` + `deriveCommitmentView` a `domain/calculators/commitment-calculator.ts`; dejar `application/mappers/commitment.mapper.ts` 100% puro sin `getTodayIsoDate()`) y `loans/` (añadir `deriveLoanView` en `domain/calculators/loan-calculator.ts`; dejar `application/mappers/loan.mapper.ts` 100% puro) + tests espejo 1:1.
- [ ] **T2.4** Reorganizar y purificar `credit-cards/`: dividir `credit-card-mapper.ts` (618L) en `domain/calculators/credit-card-statement-calculator.ts` (puro) + `application/services/credit-card-read.service.ts` (`@Injectable()` en `CreditCardsModule`) + `application/mappers/credit-card.mapper.ts` (100% puro sin `new Date()`); actualizar los 14 use cases, `credit-card-payment-plan-builder.helper.ts` y `credit-card-harness.ts` + tests espejo 1:1 nuevos y existentes.

### Ola 2C (Convergencia)

- [ ] **T2.5** Actualizar todos los imports en `backend/src/shared/infrastructure/database/seeds/**`, actualizar rutas de `coverageThreshold` en `backend/jest.config.js` (incluyendo `credit-card-statement-calculator.ts` a `98/80/100/98`), y verificar espejo 1:1 completo (excl. `integration/`, `e2e/`, `helpers/*-harness.ts`).
- [ ] **EXIT GATE FASE 2:** `npm run type-check && npm run test:unit --workspace=backend -- --coverage && npm run test:integration --workspace=backend && npm run test:e2e --workspace=backend && npm run build --workspace=backend` → `exit code 0`; `0` archivos sueltos en raíz de `domain/`/`application/`; `0` `async`/`throw`/`new Date()` en `**/mappers/**`.

---

## FASE 3: ESLint 10 Flat Config Componible + SonarJS v4 + Guardrails + Knip Cero Excepciones

- [ ] **T3.1** Crear `eslint.config.mjs` componible (ESLint 10 + `typescript-eslint@8.79` + `sonarjs@4.2.3`) con `languageOptions`/`globals` por entorno, spread explícito sin _rule-wipeout_, guardrails de subcarpetas (`domain/`, `application/`, `mappers/`, `helpers/`, `dto/`), pureza de mappers (`async`/`throw`/`new Date()`), y **0 listas de archivos productivos heredados**. Eliminar `.eslintrc.json` y `.eslintignore`.
- [ ] **T3.2** Centralizar `ForecastPeriodStatus`, `CashFlowAccountForecast` y `CashFlowStatementForecastReport` en `shared/src/index.ts`; eliminar `/** @public */`; tipar `CashFlowStatementForecastUseCase`, `ReportsController.getCashFlowRealVsProjected`, `api.reports.realVsProjectedCashFlow` (`frontend/src/services/api.ts:696`) y alinear `frontend/src/components/reports/forecast-helpers.ts`.
- [ ] **T3.3** Parametrizar IPs LAN de `frontend/next.config.js` mediante `NEXT_ALLOWED_DEV_ORIGINS` (documentada en `.env.example`), eliminando override `sonarjs/no-hardcoded-ip`.
- [ ] **T3.4** Limpiar `knip.json` (`"src/**/*.css"` en `frontend.project`, workspace `shared` completo, **`0 ignoreDependencies`**, **`0 configuration hints`**).
- [ ] **EXIT GATE FASE 3:** `npm run shared:build && npm run type-check && npm run check:dead-code && npm run check:guardrails` → `exit code 0` + inventario JSON de `npx eslint .` listo para Fase 4.

---

## FASE 4: Refactorización Cero-Excepciones SonarJS v4 (100% Producción + Scripts)

- [ ] **T4.1** Refactor `shared/src/` + `scripts/check-guardrails.mjs` (0 errores/warnings ESLint 10 + SonarJS v4).
- [ ] **T4.2** Refactor `backend/src/` Grupo A (`accounts`, `auth`, `backup`, `currencies`, `dashboard`, `ledger`, `onboarding`, `periods`, `settings`) + tests espejo 1:1 para nuevos helpers.
- [ ] **T4.3** Refactor `backend/src/` Grupo B (`budgets`, `commitments`, `credit-cards`, `loans`, `reports`) + tests espejo 1:1 para nuevos helpers.
- [ ] **T4.4** Refactor `frontend/src/` (CC <= 15, 0 ternarios anidados, 0 funciones anidadas, 0 hallazgos SonarJS v4, respetando `check:guardrails` y `jscpd < 2%`).
- [ ] **EXIT GATE FASE 4:** `npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm test --workspace=shared && npm test --workspace=backend && npm test --workspace=frontend` → `exit code 0` (con `0` listas heredadas en `eslint.config.mjs`).

---

## FASE 5: Cobertura Real Bloqueante ≥ 80% en los 3 Workspaces (Paralelo por Workspace)

- [ ] **T5.1 (`shared/`):** Activar `coverageThreshold: 80/80/80/80` en `shared/jest.config.js` y completar `account-policies.spec.ts`, `money-input.spec.ts`, `credit-cards.spec.ts`, `dashboard.spec.ts`, `index.spec.ts`.
- [ ] **T5.2 (`backend/`):** Cerrar brecha de branches (`71.22% → >= 80%`) en los archivos de mayor déficit + nuevas unidades de Fases 2 y 4; activar `global: 90/80/92/90` + `domain/` `95/80/95/95` + 4 calculadores `98/80-90/100/98` + `balance-update.service` `95/88/100/95` en `backend/jest.config.js`.
- [ ] **T5.3 (`frontend/` Oleada A):** Configurar `styleMock.ts`, `collectCoverageFrom` real sobre `src/**/*.{ts,tsx}` y `coverageThreshold: 80/80/80/80` en `frontend/jest.config.js`; crear `api.test.ts`, `AuthContext.test.tsx`, `ThemeAndSearchContext.test.tsx`.
- [ ] **T5.4 (`frontend/` Oleada B):** Cubrir los 34 archivos hoy en 0% (`BudgetControlPage`, `TransactionsPage`, `TransactionFilters`, `ForecastReportWorkspace`, `PeriodsPage`, `IncomeStatementPage`, `SettingsPage`, `AuthAndRedirectPages` con mock de `next/font/google`, `LoanAndCardDetailPages`).
- [ ] **T5.5 (`frontend/` Oleada C):** Reforzar componentes parciales (`BudgetMobileView`, modales de compromisos y tarjetas, `LoanPlanForm`, `budgets/matrix`, `accounts/page`, `commitments/[id]`, `commitments/new`, `GoogleSignInButton`) hasta superar `>= 80%` en S/B/F/L.
- [ ] **EXIT GATE FASE 5:** `npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm test --workspace=frontend -- --coverage && npm run lint && npm run check:dead-code && npm run check:duplication` → `exit code 0`.

---

## FASE 6: Pipeline Unificado, Git Hooks, `.gitignore` y Documentación

- [ ] **T6.1** Actualizar `package.json` `"validate"` (con `npm run shared:build` al inicio y `--coverage` en `shared`, `backend` unit y `frontend` + integración + E2E).
- [ ] **T6.2** Actualizar `.husky/pre-push` (con `shared:build`, `check:duplication`, `check:dead-code` y cobertura bloqueante de los 3 workspaces) y verificar `.husky/pre-commit`.
- [ ] **T6.3** Añadir `coverage/` a `.gitignore` y ejecutar `git rm -r --cached backend/coverage`.
- [ ] **T6.4** Sincronizar `AGENTS.md` (§1, §5, §6), `docs/FEATURE_MAP.md` (`16 migraciones`) y ejecutar `npm run format && npm run format:check`.
- [ ] **EXIT GATE FASE 6:** `npm audit --audit-level=high && npm run format:check && npm run validate && npm run build` → `exit code 0` + `git status` sin `coverage/` ni `frontend/next-env.d.ts` sucios.

---

## FASE 7: Smoke Test End-to-End en Navegador (`docs/FEATURE_MAP.md` — 16 Pasos)

- [ ] **T7.1** Levantar DB Docker, compilar `shared`, aplicar 16 migraciones, sembrar `default`, iniciar `backend:dev` (`:3001`) y `frontend:dev` (`:3000`).
- [ ] **T7.2** Ejecutar y verificar en navegador real los 16 pasos (`0` errores HTTP inesperados, `0` errores consola):
  - [ ] Paso 1: `auth` (login `test@sistema.com` / `password123`)
  - [ ] Paso 2: `dashboard` (KPIs y gráficos)
  - [ ] Paso 3: `accounts` & `categories` (CRUD + recarga)
  - [ ] Paso 4: `ledger` (Asiento Libre crear/editar/eliminar + recarga)
  - [ ] Paso 5: `periods` (24 períodos + acciones)
  - [ ] Paso 6: `budgets` (matrix editar + Guardar Todo + control)
  - [ ] Paso 7: `commitments` (contacto + compromiso + liquidación + recarga)
  - [ ] Paso 8: `loans` (pago cuota + capital reducido + recarga)
  - [ ] Paso 9: `credit-cards` (alta tarjeta + compra en cuotas + extracto + recarga)
  - [ ] Paso 10: `reports` (Balance General Cuadrado + Comparativo Express 5 + ER + Cash Flow + descarga `.xlsx` con `@cj-tech-master/excelts`)
  - [ ] Paso 11: `currencies` (cambio tasa USD + recarga)
  - [ ] Paso 12: `backup` (exportación JSON `200`)
  - [ ] Paso 13: `settings` (`reset-data` → redirección `/onboarding`)
  - [ ] Paso 14: `onboarding` (wizard 4 pasos → saldos iniciales contra `Capital`)
  - [ ] Paso 15: `auth` (logout + `/signup` usuario desechable `e2e.smoke@sistema.com` + onboarding mínimo)
  - [ ] Paso 16: `settings` (`delete-account` sobre usuario desechable → redirección `/login`) + toggle modo oscuro Tailwind 4.3.5
- [ ] **T7.3** Detener `backend:dev` y `frontend:dev`, restaurar `frontend/next-env.d.ts` si corresponde (`npm run check:guardrails`), ejecutar `docker compose down` (sin `-v`), y registrar resultados finales.

---

## Global Definition of Done (Sign-Off Final)

- [ ] `npm audit --audit-level=high` → `0` críticas y `0` altas; `0` `overrides`; `0` `--legacy-peer-deps`; 4 Dockerfiles en `FROM node:26-alpine`; `0` paquetes `alpha`/`beta`.
- [ ] 14 bounded contexts + `shared/` 100% en taxonomía canónica + espejo 1:1 en `backend/test/`.
- [ ] 100% de mappers puros (`0` `async`, `0` `throw`, `0` `new Date()`, `0` repos/services/KPIs).
- [ ] `eslint.config.mjs` (ESLint 10 + SonarJS v4) con `0` errors, `0` warnings y `0` listas heredadas.
- [ ] `knip.json` con `0` issues, `0` hints, `0 ignoreDependencies`.
- [ ] Cobertura bloqueante en verde: `shared >= 80%` (S/B/F/L), `backend >= 90/80/92/90` (+ `95–100%` dominio/calculadoras), `frontend >= 80%` (S/B/F/L real sobre 100% `src/`).
- [ ] `npm run format:check && npm run validate && npm run build` → `exit code 0`.
- [ ] 16/16 pasos del Smoke Test E2E en navegador en `PASS` + `docker compose down` ejecutado.
- [ ] `git status` limpio de artefactos generados (`coverage/`, `next-env.d.ts`).
