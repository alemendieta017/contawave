# AGENTS.md — Reglas Arquitectónicas y Quality Gates

Directrices técnicas innegociables para **Antigravity** y desarrolladores en este monorepo (NestJS 11 + Next.js 16 + TypeScript + Tailwind CSS).

> **Mapa funcional y guía de ejecución:** Para entender cómo levantar la app, qué sentido y razón de ser tiene cada uno de los 14 bounded contexts, sus endpoints/rutas y cómo verificar sus flujos E2E en navegador, consulta [docs/architecture/FEATURE_MAP.md](docs/architecture/FEATURE_MAP.md).
> **Flujo de desarrollo agéntico y specs:** Toda especificación activa vive en `docs/specs/active/<id>-<slug>/` (histórico congelado en `docs/specs/archive/`). Consulta [docs/specs/README.md](docs/specs/README.md) y la skill [`ticket-factory`](.agents/skills/ticket-factory/SKILL.md).

---

## 1. Backend: Clean Architecture & DDD por Boundaries

La lógica backend se estructura directamente bajo `backend/src/` en **14 Bounded Contexts** autónomos y acíclicos (`accounts`, `auth`, `backup`, `budgets`, `commitments`, `credit-cards`, `currencies`, `dashboard`, `ledger`, `loans`, `onboarding`, `periods`, `reports`, `settings`) más el núcleo transversal `shared/`. Cada módulo contiene estrictamente **3 capas concéntricas**:

1. **`domain/` (Núcleo Puro — 100% TypeScript):**
   - Taxonomía canónica (sin archivos sueltos en la raíz; crear solo subcarpetas con archivos): `models/`, `calculators/`, `exceptions/`, `repositories/`, `utils/`.
   - Modelos/entidades puras con reglas de negocio e invariantes protegidos, calculadoras puras (`*-calculator.ts`) y excepciones semánticas (`DomainException` y subclases en `shared/domain/exceptions/domain.exception.ts`).
   - Interfaces/Puertos abstractos de persistencia (`domain/repositories/*.repository.ts`, p. ej. `AccountRepository`, `LedgerRepository`).
   - **Prohibiciones estrictas:** cero `typeorm`, cero `@nestjs/*`, cero `application/`, `infrastructure/` o `*.entity`.
2. **`application/` (Casos de Uso, Servicios y Puertos):**
   - Taxonomía canónica (sin archivos sueltos en la raíz; crear solo subcarpetas con archivos): `use-cases/`, `services/`, `mappers/`, `helpers/`, `adapters/`, `ports/`.
   - Casos de uso atómicos (`CreateTransactionUseCase`, método `execute`) y servicios de aplicación (`@Injectable()`, `@Inject()`, `@Optional()`, `Logger` permitidos para DI).
   - **Mappers 100% puros (`application/mappers/` y `infrastructure/persistence/mappers/`):** funciones/clases síncronas y deterministas de proyección de datos. Cero `async`, cero `throw`, cero `new Date()`/`Date.now()`/`getTodayIsoDate()`, cero repositorios, puertos, casos de uso, servicios, TypeORM o NestJS.
   - **Transacciones desacopladas:** coordinación transaccional vía puerto `TransactionManager` (`shared/application/ports/transaction-manager.port.ts`), implementado con `AsyncLocalStorage<EntityManager>` en `TypeOrmTransactionManager` (cero `DataSource` o `EntityManager` en `application/`).
   - **Excepciones puras:** lanzar subclases de `DomainException`, nunca excepciones HTTP de NestJS (`BadRequestException`, `NotFoundException`, `UnauthorizedException`, `ConflictException`, `ForbiddenException`, `InternalServerErrorException`, `HttpException`).
   - **CQRS-lite Query Ports:** consultas analíticas o agregaciones SQL complejas declaradas como puertos abstractos en `application/ports/*-query.port.ts`.
   - **Prohibiciones estrictas:** cero `typeorm`, `@nestjs/typeorm`, `*.entity`, `infrastructure/` ni excepciones HTTP de NestJS.
3. **`infrastructure/` (Adaptadores, HTTP y Persistencia):**
   - `<context>.module.ts` con wiring DI acíclico (cero `forwardRef`) vinculando puertos abstractos con adaptadores concretos.
   - `http/`: controladores NestJS (`*.controller.ts`), `dto/`, `guards/`, `decorators/`, `strategies/`, `helpers/`, `filters/`, `pipes/` (y `DomainExceptionFilter` global en `shared/infrastructure/http/filters/domain-exception.filter.ts`).
   - `adapters/`: adaptadores de infraestructura externos (`*.adapter.ts`).
   - `persistence/`: `entities/*.entity.ts` (`@Entity`), `mappers/*.mapper.ts` (`Entity <-> Domain`, 100% puros), `repositories/typeorm-*.repository.ts`, `queries/typeorm-*.query.ts` y `adapters/typeorm-*.adapter.ts` (más `database/` y `mail/` en `shared/infrastructure/`).

**Regla de Dependencias, Imports y Guardrails ESLint:**

- `Infrastructure -> Application -> Domain` (unidireccional; el dominio no conoce capas externas).
- Inversión de dependencias en NestJS mediante clases abstractas o tokens (`Symbol`) para desacoplar casos de uso de implementaciones.
- **Imports:** rutas relativas **únicamente** dentro de `backend/src/`; el alias `@/*` está reservado exclusivamente para `backend/test/` (para garantizar que `backend/dist/` funcione sin alias en producción).
- **Guardrails automáticos (`eslint.config.mjs`):** ESLint 10 Flat Config + SonarJS v4 bloquean en build/lint cualquier archivo suelto en raíz de `domain/` o `application/`, cualquier importación prohibida en `domain/`, `application/`, `mappers/` y `dto/`, cualquier constructo impuro en `mappers/` (`async`, `throw`, `new Date()`, `Date.now()`, `getTodayIsoDate()`), el uso de `@/*` en `backend/src/` y la presencia de `*.spec.ts` / `*.e2e-spec.ts` dentro de `backend/src/`.
- **Composición anti-wipeout en `eslint.config.mjs`:** en ESLint Flat Config, un bloque posterior que redefina `no-restricted-imports` o `no-restricted-syntax` reemplaza por completo las opciones anteriores; componer siempre los arreglos de reglas con spread (`...BASE_PATTERNS`, `...LOOSE_FILE_SELECTOR`) para no anular guardrails previos.

---

## 2. Principios de Diseño: SOLID, DRY & Reglas Contables

- **SOLID Estricto:**
  - **S:** Clases, funciones y componentes con una única razón para cambiar.
  - **O:** Extensión mediante interfaces, puertos y adaptadores; evitar modificar código existente probado.
  - **L:** Implementaciones de repositorios y servicios 100% intercambiables (producción vs testing).
  - **I:** Interfaces pequeñas y cohesivas; no obligar a implementar métodos innecesarios.
  - **D:** Módulos de alto nivel dependen de abstracciones, nunca de detalles de bajo nivel.
- **DRY (Don't Repeat Yourself - ¡DRY, DRY, DRY!):**
  - **Única Fuente de Verdad:** Esquemas Zod, tipos TypeScript inferidos (`z.infer`), enums, constantes y utilidades financieras residen exclusivamente en `@sistema-contable/shared`.
  - Prohibida la duplicación de tipos, contratos o validaciones entre backend y frontend.
  - Reutilizar helpers y componentes existentes antes de crear nuevos.
- **Reglas Contables:**
  - **Partida Doble:** Toda transacción debe balancear estrictamente: $$\sum \text{Debe} = \sum \text{Haber}$$.
  - **Eliminación Limpia y Ownership de Sub-ledgers:** No existen estados `REVERSED`, columnas `status` o `reversal_of_id` en `transactions`, contra-asientos de reversión ni préstamos `CANCELLED`. Los errores en asientos manuales se corrigen editando o eliminando físicamente la transacción dentro de una transacción `SERIALIZABLE` y recalculando los snapshots de balance en cascada (`BalanceUpdateService`). Los asientos generados por sub-ledgers (`COMMITMENT`, `LOAN`, `CREDIT_CARD`) se gestionan exclusivamente desde su módulo de origen; los ajustes de saldo se registran como asientos `MANUAL` estándar (y los registros legacy `BALANCE_ADJUSTMENT` permanecen editables/eliminables desde el Libro Diario); los eventos económicos reales posteriores (condonaciones, quitas, ajustes de capital) se registran como nuevas operaciones fechadas en el día del hecho.
  - **Cero Magic Strings:** Estados, tipos de cuenta y roles deben usar enums o constantes de `shared/`.

---

## 3. Frontend: Next.js 16 + React 19 + Tailwind CSS

### 3.1 Arquitectura de Componentes

- **Server Components por defecto:** Todo componente es de servidor salvo necesidad interactiva.
- **Client Components (`'use client'`):** Restringidos estrictamente a hojas del árbol con estado (`useState`), efectos (`useEffect`), listeners o consumo de browser APIs.
- **Separación UI / Negocio:** Componentes presentacionales (`components/ui/`) desacoplados de lógica; Custom Hooks para estado y side-effects; llamadas API centralizadas en `services/`.

### 3.2 Tailwind CSS y Estándares de Diseño

- **Manual de Marca (Fuente de Verdad Visual):** Toda nueva pantalla o componente debe seguir estrictamente [docs/design/Manual de Marca y Sistema de Diseño UI.md](docs/design/Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md).
- **Tipografía y Counters/KPIs:**
  - Fuente oficial única: `Plus Jakarta Sans` (`--font-plus-jakarta-sans`).
  - Todo counter, KPI y cifra monetaria destacada debe usar **`font-bold tracking-tight tabular-nums`** (PROHIBIDO `font-extrabold` o `font-mono` para importes monetarios).
  - Para tarjetas de KPIs/counters, reutilizar el componente compartido `<KpiCard />` (`frontend/src/components/ui/KpiCard.tsx`).
- **Geometría y Radios:** `rounded-xl` (`--radius: 0.75rem`) para cards y contenedores, `rounded-lg` para inputs/botones internos, `rounded-full` para pills/badges.
- **Prohibición de Valores Arbitrarios (No Magic Numbers):**
  - **PROHIBIDO** el uso de brackets arbitrarios (`w-[500px]`, `h-[300px]`, `text-[13px]`, `p-[18px]`, `bg-[#1a2b]`).
  - Usar la escala estándar de Tailwind (`max-w-md`, `max-w-xl`, `w-full`, múltiplos de 4px: `p-2`, `p-4`, `gap-3`, etc.).
  - Dimensiones estructurales fijas repetitivas (ej. ancho de sidebar) se declaran como variables CSS en `globals.css`, nunca inline.
- **Mobile-First & Cero Clipping:**
  - Diseño base para móviles (`320px`+) con modificadores responsivos progresivos (`sm:`, `md:`, `lg:`).
  - Prohibido el scroll horizontal y prohibido tapar layouts rotos con `overflow-x-hidden`.
  - Formularios adaptables: bottom sheets en móvil, tablas y grids fluidos en escritorio.
- **Tokens Semánticos de Color:**
  - Usar variables de `globals.css` (`bg-background`, `text-foreground`, `bg-card`, `bg-muted`, `border-border`, `bg-primary`, etc.). Prohibido hardcodear colores HEX inline.
- **Composición con `cn()`:** Toda clase condicional o extensible debe componerse con `cn(...)` (`lib/utils.ts`).

### 3.3 Ergonomía Contable y Accesibilidad (a11y)

- **Alineación Tabular (`tabular-nums`):** Obligatorio en todo importe o saldo monetario para alineación vertical precisa de dígitos.
- **Alineación Financiera:** Débitos, Créditos y Saldos alineados a la derecha (`text-right`); conceptos y cuentas a la izquierda (`text-left`).
- **Semántica Neutral:** No usar verde/rojo para Debe/Haber; usar etiquetas y badges neutros.
- **Inputs Monetarios:** `inputMode="decimal"` (o `numeric` según `decimalPlaces` de la moneda); formatear vía `formatCurrency(...)`.
- **Accesibilidad:**
  - Focus visible accesible (`focus-visible:ring-2 focus-visible:ring-ring`).
  - Touch targets $\ge 44$px en móviles (`h-11` o padding adecuado).
  - Soporte de teclado fluido (`Tab`, `Shift+Tab`) y atajo para asentar (`Ctrl+Enter`).
  - Skeletons para carga (cero CLS) y empty states claros con CTA.

---

## 4. Persistencia, Migraciones TypeORM y Mantenimiento de Seeds

> [!IMPORTANT]
> Para cualquier tarea que involucre migraciones, seeds, Docker o despliegue en desarrollo/producción, consulta y sigue obligatoriamente la skill del proyecto **[`contawave-deployment`](.agents/skills/contawave-deployment/SKILL.md)**.

Cualquier cambio estructural en la base de datos (entidades TypeORM `@Entity` ubicadas en `backend/src/<contexto>/infrastructure/persistence/entities/`, columnas, relaciones, restricciones, enums o tablas eliminadas/creadas) **exige obligatoriamente**:

1. **Migraciones TypeORM Versionadas:**
   - Crear el archivo de migración TypeORM correspondiente en `backend/src/shared/infrastructure/database/migrations/` con timestamp secuencial (`npm run migration:generate --workspace=backend` o `migration:create`).
   - Toda migración debe implementar tanto `up(queryRunner)` como `down(queryRunner)` para garantizar reversibilidad segura.
   - **Prohibido** dejar cambios de esquema que dependan únicamente de `synchronize: true`.
2. **Mantenimiento y Coherencia de Seeds:**
   - Si se alteran entidades, relaciones, planes de cuentas o períodos, los seeders (`backend/src/shared/infrastructure/database/seeds/`, incluyendo `default.scenario.ts` y `base.scenario.ts`) deben actualizarse inmediatamente para mantener coherencia con el esquema.
   - Para aplicar cambios de esquema en desarrollo local, ejecutar `npm run migration:run --workspace=backend` (`exit code 0`), preservando los datos existentes. **No ejecutar `npm run db:reset --workspace=backend` ni `npm run db:drop --workspace=backend`** de forma automática salvo solicitud explícita del usuario.
   - Cuando el usuario solicite validar la ruta completa de migraciones limpias y seeds (o en entornos desechables/CI), ejecutar `npm run db:drop --workspace=backend && npm run migration:run --workspace=backend && npm run db:seed --workspace=backend` (o `npm run db:reset --workspace=backend`).

---

## 5. Quality Gates y Criterios de Aceptación (Definition of Done)

Ninguna tarea se considera completa ni entregable si no supera el 100% de estas verificaciones:

1. **ESLint 10 + SonarJS v4 (Flat Config):** `0 errors` y `0 warnings` con `npm run lint` (`eslint --max-warnings=0 .` sobre `eslint.config.mjs`). **Cero listas de exclusión heredadas** para archivos productivos. Prohibido `eslint-disable` sin justificación crítica documentada.
2. **Prettier:** Código 100% formateado con `npm run format:check` (corregir con `npm run format`).
3. **Type-Check & Dependencias:** Cero errores de tipos en todos los workspaces con `npm run type-check` (TypeScript 6). Cero bloque `overrides`, cero parches dummy y cero `--legacy-peer-deps` (Dockerfiles en `node:26-alpine`); `npm audit --audit-level=high` con `0` vulnerabilidades críticas/altas.
   - **Imports CJS bajo TypeScript 6.0:** usar default imports (`import bcrypt from 'bcrypt'`, `import cookieParser from 'cookie-parser'`, `import request from 'supertest'`) en lugar de `import * as ...` (evita `TS2349` y fallos de `jest.spyOn`). En `backend/src/main.ts`, mantener `new ExpressAdapter()` explícito y `app.set('query parser', 'extended')`.
4. **Guardrails de Diseño, Duplicación y Código Muerto:**
   - `npm run check:guardrails` (`scripts/check-guardrails.mjs`): sistema de diseño UI y `next-env.d.ts`.
   - `npm run check:duplication` (`jscpd`, `.jscpd.json`): duplicación de código controlada bajo umbral (`< 2%`).
   - `npm run check:dead-code` (`knip`, `knip.json`): `0` archivos, exports, tipos o dependencias muertas, `0` `ignoreDependencies` y `0` configuration hints.
5. **Tests en Verde, `coverageThreshold` en los 3 Workspaces y Espejo 1:1 en `backend/test/`:**
   - `shared`: `>= 80%` bloqueante en S/B/F/L (`shared/jest.config.js`).
   - `backend`: `>= 90%` S/L, `>= 80%` B, `>= 92%` F global + `95–100%` en `domain/`, los 4 calculadores (`commitment-calculator`, `credit-card-calculator`, `credit-card-statement-calculator`, `loan-calculator`) y `balance-update.service.ts` (`backend/jest.config.js`).
   - `frontend`: `>= 80%` bloqueante real en S/B/F/L sobre todo `src/**/*.{ts,tsx}` (excluyendo `tests/`, `types/`, `*.d.ts`) con `@happy-dom/jest-environment` (`frontend/jest.config.js`).
   - **Ejecución de Jest 30:** en `backend`, ejecutar siempre con `node --experimental-vm-modules` (por ESM de NestJS 12); en `frontend` (`@happy-dom/jest-environment`), mockear `window.confirm`/`alert`/`print` por asignación directa o `Object.defineProperty` en lugar de `jest.spyOn`.
   - **Regla Espejo 1:1:** todos los tests del backend viven en `backend/test/` espejando exactamente la estructura `backend/src/<contexto>/` (unitarios 1:1 `.spec.ts` para cada archivo con lógica/comportamiento + carpetas `<contexto>/integration/` y `<contexto>/e2e/`). Está **prohibido** colocar archivos `*.spec.ts` o `*.e2e-spec.ts` dentro de `backend/src/`.
6. **Git Hooks (`.husky/`):**
   - `pre-commit` (rápido): `npx lint-staged && npm run type-check && npm run check:guardrails`.
   - `pre-push`: `npm run shared:build && npm run check:duplication && npm run check:dead-code && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm test --workspace=frontend -- --coverage`.
7. **Migraciones y Seeds:** Si hubo cambios en entidades o esquema, migración TypeORM creada y aplicada con `npm run migration:run --workspace=backend` (sin ejecutar `db:reset` salvo pedido explícito).

---

## 6. Comando Único de Validación

Antes de reportar una tarea como completada, ejecutar obligatoriamente:

```bash
npm run validate
```

_(Ejecuta: `npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm run test:integration --workspace=backend && npm run test:e2e --workspace=backend && npm test --workspace=frontend -- --coverage`)_.

---

## 7. Despliegue, Entornos y Operaciones (Skill del Proyecto)

Para desplegar ContaWave en **desarrollo** (`docker-compose.yml`, puertos custom, reinicio de `shared/` en `frontend`) o **producción** (`backend/Dockerfile`, `frontend/Dockerfile` con `--build-arg NEXT_PUBLIC_API_URL`, `JWT_SECRET`, `migrationsRun: true`), así como para operar migraciones TypeORM y escenarios de seed (`default`, `base`), **carga y sigue siempre la skill**:

- **Skill:** [`contawave-deployment`](.agents/skills/contawave-deployment/SKILL.md)
- **Referencia de variables y troubleshooting:** [`env-and-troubleshooting.md`](.agents/skills/contawave-deployment/references/env-and-troubleshooting.md)
