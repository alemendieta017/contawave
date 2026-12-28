<!-- SPECKIT START -->

For additional context about technologies to be used, project structure,
shell commands, and other important information, read the current plan
at specs/023-personal-wealth-hub/plan.md

<!-- SPECKIT END -->

# AGENTS.md — Reglas Arquitectónicas y Quality Gates

Directrices técnicas innegociables para **Antigravity** y desarrolladores en este monorepo (NestJS 11 + Next.js 16 + TypeScript + Tailwind CSS).

> **Mapa funcional y guía de ejecución:** Para entender cómo levantar la app, qué sentido y razón de ser tiene cada uno de los 14 bounded contexts, sus endpoints/rutas y cómo verificar sus flujos E2E en navegador, consulta [docs/FEATURE_MAP.md](docs/FEATURE_MAP.md).

---

## 1. Backend: Clean Architecture & DDD por Boundaries

La lógica backend se estructura directamente bajo `backend/src/` en **14 Bounded Contexts** autónomos y acíclicos (`accounts`, `auth`, `backup`, `budgets`, `commitments`, `credit-cards`, `currencies`, `dashboard`, `ledger`, `loans`, `onboarding`, `periods`, `reports`, `settings`) más el núcleo transversal `shared/`. Cada módulo contiene estrictamente **3 capas concéntricas**:

1. **`domain/` (Núcleo Puro — 100% TypeScript):**
   - Modelos/entidades puras con reglas de negocio e invariantes protegidos, calculadoras puras y excepciones semánticas (`DomainException` y subclases en `shared/domain/exceptions/domain.exception.ts`).
   - Interfaces/Puertos abstractos de persistencia (`domain/repositories/*.repository.ts`, p. ej. `AccountRepository`, `LedgerRepository`).
   - **Prohibiciones estrictas:** cero `typeorm`, cero `@nestjs/*`, cero `application/`, `infrastructure/` o `*.entity`.
2. **`application/` (Casos de Uso, Servicios y Puertos):**
   - Casos de uso atómicos (`CreateTransactionUseCase`, método `execute`) y servicios de aplicación (`@Injectable()`, `@Inject()`, `@Optional()`, `Logger` permitidos para DI).
   - **Transacciones desacopladas:** coordinación transaccional vía puerto `TransactionManager` (`shared/application/ports/transaction-manager.port.ts`), implementado con `AsyncLocalStorage<EntityManager>` en `TypeOrmTransactionManager` (cero `DataSource` o `EntityManager` en `application/`).
   - **Excepciones puras:** lanzar subclases de `DomainException`, nunca excepciones HTTP de NestJS (`BadRequestException`, `NotFoundException`, `UnauthorizedException`, `ConflictException`, `ForbiddenException`, `InternalServerErrorException`, `HttpException`).
   - **CQRS-lite Query Ports:** consultas analíticas o agregaciones SQL complejas declaradas como puertos abstractos en `application/ports/*-query.port.ts`.
   - **Prohibiciones estrictas:** cero `typeorm`, `@nestjs/typeorm`, `*.entity`, `infrastructure/` ni excepciones HTTP de NestJS.
3. **`infrastructure/` (Adaptadores, HTTP y Persistencia):**
   - `<context>.module.ts` con wiring DI acíclico (cero `forwardRef`) vinculando puertos abstractos con adaptadores concretos.
   - `http/`: controladores NestJS (`@Controller`), DTOs de red, guards, decorators y `DomainExceptionFilter` global (`shared/infrastructure/http/domain-exception.filter.ts`).
   - `persistence/`: `entities/*.entity.ts` (`@Entity`), `mappers/*.mapper.ts` (`Entity <-> Domain`), `repositories/typeorm-*.repository.ts` y `queries/typeorm-*.query.ts`.

**Regla de Dependencias, Imports y Guardrails ESLint:**

- `Infrastructure -> Application -> Domain` (unidireccional; el dominio no conoce capas externas).
- Inversión de dependencias en NestJS mediante clases abstractas o tokens (`Symbol`) para desacoplar casos de uso de implementaciones.
- **Imports:** rutas relativas **únicamente** dentro de `backend/src/`; el alias `@/*` está reservado exclusivamente para `backend/test/` (para garantizar que `backend/dist/` funcione sin alias en producción).
- **Guardrails automáticos (`.eslintrc.json`):** ESLint bloquea en build/lint cualquier importación prohibida en `domain/` y `application/`, el uso de `@/*` en `backend/src/` y la presencia de `*.spec.ts` / `*.e2e-spec.ts` dentro de `backend/src/`.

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
  - **Eliminación Limpia y Ownership de Sub-ledgers:** No existen estados `REVERSED`, columnas `status` o `reversal_of_id` en `transactions`, contra-asientos de reversión ni préstamos `CANCELLED`. Los errores en asientos manuales se corrigen editando o eliminando físicamente la transacción dentro de una transacción `SERIALIZABLE` y recalculando los snapshots de balance en cascada (`BalanceUpdateService`). Los asientos generados por sub-ledgers (`COMMITMENT`, `LOAN`, `CREDIT_CARD`, `BALANCE_ADJUSTMENT`) se gestionan exclusivamente desde su módulo de origen; los eventos económicos reales posteriores (condonaciones, quitas, ajustes de capital) se registran como nuevas operaciones fechadas en el día del hecho.
  - **Cero Magic Strings:** Estados, tipos de cuenta y roles deben usar enums o constantes de `shared/`.

---

## 3. Frontend: Next.js 16 + React 19 + Tailwind CSS

### 3.1 Arquitectura de Componentes

- **Server Components por defecto:** Todo componente es de servidor salvo necesidad interactiva.
- **Client Components (`'use client'`):** Restringidos estrictamente a hojas del árbol con estado (`useState`), efectos (`useEffect`), listeners o consumo de browser APIs.
- **Separación UI / Negocio:** Componentes presentacionales (`components/ui/`) desacoplados de lógica; Custom Hooks para estado y side-effects; llamadas API centralizadas en `services/`.

### 3.2 Tailwind CSS y Estándares de Diseño

- **Manual de Marca (Fuente de Verdad Visual):** Toda nueva pantalla o componente debe seguir estrictamente [docs/Manual de Marca y Sistema de Diseño UI.md](docs/Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md).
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

1. **ESLint + SonarJS:** `0 errors` y `0 warnings` con `npm run lint` (`eslint --max-warnings=0 .`). Incluye `eslint-plugin-sonarjs` (reglas activas en código nuevo y ratchet explícito de archivos heredados en `.eslintrc.json`). Prohibido `eslint-disable` sin justificación crítica documentada.
2. **Prettier:** Código 100% formateado con `npm run format:check` (corregir con `npm run format`).
3. **Type-Check:** Cero errores de tipos en todos los workspaces con `npm run type-check`. Cero uso de `any` injustificado.
4. **Guardrails de Diseño, Duplicación y Código Muerto:**
   - `npm run check:guardrails` (`scripts/check-guardrails.mjs`): sistema de diseño UI y `next-env.d.ts`.
   - `npm run check:duplication` (`jscpd`, `.jscpd.json`): duplicación de código controlada bajo umbral.
   - `npm run check:dead-code` (`knip`, `knip.json`): cero archivos, exports, tipos o dependencias muertas.
5. **Tests en Verde, `coverageThreshold` y Espejo 1:1 en `backend/test/`:**
   - Suite completa en verde con `npm test` (y granulares en backend: `npm run test:unit --workspace=backend`, `npm run test:integration --workspace=backend`, `npm run test:e2e --workspace=backend`).
   - `backend/jest.config.js` aplica `coverageThreshold` automático al correr con `--coverage` (piso global, `domain/` y umbrales estrictos en calculadoras financieras y `balance-update.service.ts`).
   - **Regla Espejo 1:1:** todos los tests del backend viven en `backend/test/` espejando exactamente la estructura `backend/src/<contexto>/` (unitarios 1:1 `.spec.ts` para cada archivo con lógica/comportamiento + carpetas `<contexto>/integration/` y `<contexto>/e2e/`). Está **prohibido** colocar archivos `*.spec.ts` o `*.e2e-spec.ts` dentro de `backend/src/`.
6. **Git Hooks (`.husky/`):**
   - `pre-commit` (rápido): `npx lint-staged && npm run type-check && npm run check:guardrails`.
   - `pre-push`: `npm run check:duplication && npm run check:dead-code && npm run test:unit --workspace=backend -- --coverage && npm test --workspace=frontend`.
7. **Migraciones y Seeds:** Si hubo cambios en entidades o esquema, migración TypeORM creada y aplicada con `npm run migration:run --workspace=backend` (sin ejecutar `db:reset` salvo pedido explícito).

---

## 6. Comando Único de Validación

Antes de reportar una tarea como completada, ejecutar obligatoriamente:

```bash
npm run validate
```

_(Ejecuta: `npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:unit --workspace=backend -- --coverage && npm run test:integration --workspace=backend && npm run test:e2e --workspace=backend && npm test --workspace=frontend`)_.

---

## 7. Despliegue, Entornos y Operaciones (Skill del Proyecto)

Para desplegar ContaWave en **desarrollo** (`docker-compose.yml`, puertos custom, reinicio de `shared/` en `frontend`) o **producción** (`backend/Dockerfile`, `frontend/Dockerfile` con `--build-arg NEXT_PUBLIC_API_URL`, `JWT_SECRET`, `migrationsRun: true`), así como para operar migraciones TypeORM y escenarios de seed (`default`, `base`), **carga y sigue siempre la skill**:

- **Skill:** [`contawave-deployment`](.agents/skills/contawave-deployment/SKILL.md)
- **Referencia de variables y troubleshooting:** [`env-and-troubleshooting.md`](.agents/skills/contawave-deployment/references/env-and-troubleshooting.md)
