# Feature Specification: Remediación Global — Arquitectura de Bounded Contexts, Mappers Puros, Dependencias Seguras y Hardening de Calidad Local

**Feature Branch**: `setup_local_code_quality`  
**Spec ID**: `027-architecture-quality-hardening`  
**Created**: 2026-12-28  
**Updated**: 2026-12-28  
**Status**: Approved — Ready for Orchestrator Execution  
**Technical Plan**: [plan.md](./plan.md)  
**Task Tracker**: [tasks.md](./tasks.md)  
**Input**: User description: "Remediación global del codebase entero para establecer buenas prácticas deterministas y guardrails de linter, refactorizar la arquitectura interna de los bounded contexts (carpetas estandarizadas de use-cases, mappers, helpers/utilities, services, adapters, ports, DTOs; mappers 100% puros sin lógica de negocio ni acceso a datos; guardrails ESLint para todas las fronteras de carpetas e imports), actualizar todas las dependencias a sus máximas versiones estables posibles eliminando vulnerabilidades de seguridad y eliminando sobrescrituras (`overrides`) y parches artificiales, migrar al último stack de análisis estático con cero listas de exclusión heredadas, y exigir cobertura real bloqueante >= 80% en los 3 workspaces (`shared`, `backend`, `frontend`)."

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Actualización Integral de Dependencias y Remediación de Seguridad sin Parches `overrides` (Priority: P1)

Como dueño del producto en etapa de construcción sin deuda productiva, necesito que todas las dependencias del monorepo (`root`, `shared`, `backend` y `frontend`) estén actualizadas a sus máximas versiones estables compatibles, sin versiones `alpha`/`beta` obsoletas, sin sobrescrituras manuales (`overrides`) ni paquetes parche falsos en `dependencies`, eliminando las brechas de seguridad reportadas por la auditoría de paquetes.

**Why this priority**: Actualizar primero el stack base (runtime, framework, ORM, validación de esquemas, motor de pruebas y herramientas de análisis estático) evita retrabajo en la refactorización arquitectónica y la escritura masiva de tests, además de cerrar de inmediato vulnerabilidades críticas y altas existentes (actualmente 34 vulnerabilidades: 4 críticas, 18 altas, 12 moderadas).

**Independent Test**: Puede verificarse inspeccionando todos los manifiestos de paquete (cero bloque `overrides`, cero versiones `alpha`/`beta` cuando existe versión estable, cero dependencias artificiales), ejecutando la auditoría de seguridad (`npm audit`) y validando que la compilación y las pruebas existentes siguen pasando al 100%.

**Acceptance Scenarios**:

1. **Given** los manifiestos de dependencias del monorepo (`package.json` raíz, `shared`, `backend`, `frontend`), **When** se completan las actualizaciones a las máximas versiones estables compatibles, **Then** no existe ningún bloque `overrides` para parchar versiones transitivas, no quedan dependencias dummy como `multer` o `uuid` declaradas artificialmente y no quedan paquetes en versiones `alpha`/`beta` donde exista versión estable.
2. **Given** una librería de terceros sin mantenimiento cuya cadena transitiva introduce vulnerabilidades críticas o altas sin corrección upstream (por ejemplo, exportación a Excel), **When** se evalúa durante la actualización, **Then** se reemplaza por una alternativa mantenida y libre de vulnerabilidades preservando el 100% de la funcionalidad de exportación, en lugar de introducir parches en `overrides`.
3. **Given** el árbol completo de dependencias actualizado y sincronizado (manteniendo la integración oficial `@nestjs/typeorm@^12.0.4` + `typeorm@^0.3.31` y `FROM node:26-alpine` en los 4 Dockerfiles sin `--legacy-peer-deps`), **When** se ejecuta la auditoría de seguridad del gestor de paquetes, **Then** reporta `0` vulnerabilidades críticas y `0` altas (`npm audit --audit-level=high`), quedando documentada únicamente la cadena moderada upstream `typeorm@0.3.31 → glob@10.5.0` hasta que `@nestjs/typeorm` soporte TypeORM `1.x`.
4. **Given** cualquier cambio de API introducido por actualizaciones mayores (validación de esquemas, ORM, framework web, linter o runner de tests), **When** se ejecutan los builds y la suite automatizada completa, **Then** el 100% de los contratos HTTP, migraciones y flujos funcionales siguen operando sin regresiones.

---

### User Story 2 - Estructura Interna Estandarizada por Bounded Context y Guardrails de Imports (Priority: P1)

Como desarrollador o agente de IA trabajando en cualquier bounded context del backend, necesito una taxonomía interna estricta y uniforme de carpetas dentro de `domain/`, `application/` e `infrastructure/` (separando `use-cases/`, `mappers/`, `helpers/`, `services/`, `adapters/`, `ports/`, `dto/`, etc.), respaldada por guardrails automáticos en el linter que impidan ubicar archivos fuera de su carpeta canónica o introducir dependencias prohibidas entre subcarpetas.

**Why this priority**: Una taxonomía uniforme y verificada de forma determinista por el linter es la base que garantiza que los 14 bounded contexts + `shared/` permanezcan ordenados a escala, sin que agentes o desarrolladores vuelvan a mezclar helpers, mappers, DTOs y casos de uso en carpetas planas.

**Independent Test**: Puede verificarse auditando los 14 bounded contexts + `shared/` contra la taxonomía canónica, verificando el espejo 1:1 en `backend/test/` y comprobando que violaciones deliberadas de importación entre subcarpetas o capas son rechazadas automáticamente por el linter.

**Acceptance Scenarios**:

1. **Given** cualquiera de los 14 bounded contexts del backend (más `shared/`), **When** se inspecciona su árbol de carpetas, **Then** cada artefacto reside exclusivamente en su subcarpeta estandarizada:
   - `domain/`: `models/`, `calculators/`, `exceptions/`, `repositories/`, `utils/` (creando cada subcarpeta solo si el contexto tiene archivos de esa categoría).
   - `application/`: `use-cases/`, `services/`, `mappers/`, `helpers/`, `adapters/`, `ports/` (sin archivos sueltos en la raíz de `application/`).
   - `infrastructure/`: `<contexto>.module.ts`, `http/` (`*.controller.ts`, `dto/`, `guards/`, `decorators/`, `strategies/`, `helpers/`, `filters/`, `pipes/`), `adapters/`, `persistence/` (`entities/`, `mappers/`, `repositories/`, `queries/`, `adapters/`), y `mail/` o `database/` en `shared/`.
2. **Given** un archivo en `application/mappers/` o `infrastructure/persistence/mappers/` que intenta importar un repositorio, un puerto, un caso de uso o un servicio con I/O, **When** se ejecuta el linter, **Then** rechaza el cambio con un error explícito describiendo la frontera violada.
3. **Given** un archivo en `helpers/` o `utils/` dentro de `domain/` o `application/` que intenta importar capas externas o módulos prohibidos, **When** se ejecuta el linter, **Then** bloquea el import automáticamente.
4. **Given** cualquier archivo reubicado en `backend/src/`, **When** se revisa `backend/test/`, **Then** su prueba unitaria correspondiente se reubica exactamente en la misma ruta espejo 1:1 y toda la suite pasa sin regresiones.

---

### User Story 3 - Mappers 100% Puros sin Lógica de Negocio ni Acceso a Datos (Priority: P1)

Como mantenedor del sistema contable, necesito que todos los mappers (tanto `application/mappers/` para proyecciones `Domain -> DTO/Response` como `infrastructure/persistence/mappers/` para `Entity <-> Domain`) sean funciones o clases estrictamente puras de transformación de datos —sin `async`, sin acceso a repositorios ni servicios con side-effects, sin lanzamiento de excepciones de negocio, sin cálculo de KPIs, sin resolución de tipos de cambio ni agregaciones contables— moviendo toda lógica de negocio a `domain/calculators/` (o `domain/models/`) y toda carga/orquestación de datos a `application/use-cases/` o `application/services/`.

**Why this priority**: Actualmente existen mappers en `application/` de hasta 618 líneas (`credit-card-mapper.ts`, `loan-mapper.ts`, `commitment-mapper.ts`) que consultan repositorios de forma asíncrona, resuelven tasas de cambio, lanzan `EntityNotFoundException`, arman cadenas de extractos y calculan KPIs agregados. Extraer esa lógica elimina el acoplamiento oculto, reduce drásticamente la complejidad cognitiva y permite testear reglas financieras de forma pura y aislada.

**Independent Test**: Puede verificarse inspeccionando el 100% de los archivos en `mappers/` de los 14 contextos: cero funciones `async`, cero dependencias de repositorios o servicios de I/O, cero excepciones de negocio, complejidad cognitiva dentro del límite estricto, y respuestas HTTP/E2E 100% idénticas.

**Acceptance Scenarios**:

1. **Given** los mappers actuales con lógica de negocio (`credit-cards`, `commitments`, `loans`) y el resto de mappers de aplicación y persistencia, **When** se extrae la lógica de cálculo a calculadoras/servicios de dominio y la orquestación de lectura a servicios/casos de uso dedicados, **Then** cada mapper queda reducido exclusivamente a proyectar estructuras de datos de entrada ya resueltas hacia su formato de salida.
2. **Given** cualquier archivo dentro de `application/mappers/` o `infrastructure/persistence/mappers/`, **When** se audita estáticamente por el linter, **Then** se bloquea automáticamente cualquier declaración `async`, cualquier import de repositorios/puertos/casos de uso/servicios de aplicación y cualquier lanzamiento de excepciones de dominio de flujo.
3. **Given** los endpoints de `credit-cards`, `commitments`, `loans`, `auth` y el resto de módulos del backend, **When** se ejecutan las suites de integración y E2E, **Then** el 100% de los contratos JSON de respuesta y códigos HTTP se mantienen exactamente idénticos.

---

### User Story 4 - Linting Moderno (Flat Config) con Cero Excepciones Heredadas y Código Muerto Cero (Priority: P2)

Como equipo trabajando con agentes de IA en un sistema en construcción, necesito que el linter corra en las últimas versiones estables con configuración plana moderna (`eslint.config.mjs`), **cero listas de exclusión heredadas** para complejidad cognitiva o ternarios/funciones anidadas, **cero excepciones artificiales** en detección de código muerto y **cero IPs o anotaciones parche** en el código productivo.

**Why this priority**: Mantener listas de exclusión de ~90 archivos heredados permite que el código más crítico y complejo del sistema financiero siga sin ser auditado por las reglas de calidad, mientras que los parches de visibilidad o dependencias ignoradas degradan la confianza en las herramientas deterministas.

**Independent Test**: Ejecutar el linter estricto (`0 errors`, `0 warnings`), el detector de código muerto (`0 issues`, `0 hints`, `0 ignoreDependencies` artificiales), la verificación de duplicación y los guardrails de diseño UI sobre todo el monorepo, verificando código de salida `0` y ausencia total de listas de exclusión heredadas en la configuración.

**Acceptance Scenarios**:

1. **Given** la migración al ecosistema más reciente de linting con configuración plana moderna, **When** se eliminan los archivos de configuración legacy y se ejecutan todas las reglas recomendadas del analizador estático (incluyendo complejidad cognitiva <= 15, prohibición de ternarios anidados, prohibición de funciones anidadas y todas las reglas nuevas de la última versión), **Then** todos los archivos productivos heredados de `shared/`, `backend/` y `frontend/` han sido refactorizados en funciones/componentes cohesivos y la configuración contiene `0` listas de archivos heredados excluidos.
2. **Given** la configuración del detector de código muerto y los manifiestos de paquete, **When** se ejecuta el análisis de código muerto, **Then** finaliza con `0` hallazgos, `0` advertencias de configuración y `0` entradas en `ignoreDependencies`.
3. **Given** contratos compartidos entre backend y frontend (como el reporte de flujo de caja real vs proyectado) y los orígenes locales de desarrollo en Next.js, **When** se revisa el código, **Then** los contratos compartidos residen en `@sistema-contable/shared` (eliminando `/** @public */`) y los orígenes LAN locales se inyectan vía variable de entorno documentada en `.env.example` (eliminando IPs hardcodeadas y su override en el linter).
4. **Given** las únicas excepciones permitidas en el linter, **When** se audita la configuración, **Then** se limitan estrictamente a fixtures de pruebas automatizadas, seeds y migraciones históricas inmutables (y falsos positivos verificables de cadenas de ruta/mensajes de validación si la regla no admite otra configuración).

---

### User Story 5 - Cobertura Real Bloqueante ≥ 80% en Todos los Workspaces (`shared`, `backend`, `frontend`) (Priority: P2)

Como dueño del producto, necesito que los 3 workspaces del monorepo recolecten cobertura sobre el 100% de su código productivo y apliquen umbrales bloqueantes estrictos (`>= 80%` mínimo en todas las métricas, protegiendo el piso alto actual de `backend` y el `95–100%` en dominio/calculadoras financieras), para que ninguna regresión pase desapercibida.

**Why this priority**: Actualmente `shared` no tiene suite Jest propia, `backend` tiene `71.22%` en branches (por debajo de `80%`) y `frontend` tiene `58.34% S / 53.47% B / 50.40% F / 59.34% L` al medir realmente los 145 archivos de `src/` (incluyendo 34 archivos hoy en `0%`).

**Independent Test**: Ejecutar las pruebas con cobertura de `shared`, `backend` y `frontend` de forma individual y a través del comando único de validación; verificar que cada workspace reporta cobertura real sobre todo su código productivo y cumple los pisos bloqueantes en las 4 métricas.

**Acceptance Scenarios**:

1. **Given** el workspace `shared`, **When** se ejecutan sus pruebas unitarias dedicadas con cobertura sobre `src/**/*.ts`, **Then** las 4 métricas (`statements`, `branches`, `functions`, `lines`) superan y exigen de forma bloqueante `>= 80%`.
2. **Given** el workspace `backend`, **When** se ejecuta la suite unitaria con cobertura, **Then** las métricas globales superan y exigen `>= 90%` en `statements`, `functions` y `lines` y `>= 80%` en `branches`, manteniendo `95–100%` en `domain/` y motores de cálculo financiero (`commitment-calculator`, `credit-card-calculator`, `loan-calculator`, `balance-update.service`).
3. **Given** el workspace `frontend`, **When** se ejecuta la suite con `collectCoverageFrom` explícito sobre todo `src/**/*.{ts,tsx}` (excluyendo únicamente `tests/`, `types/` y `*.d.ts`), **Then** los 34 archivos hoy en `0%` más los servicios/componentes con cobertura baja quedan cubiertos por pruebas automatizadas y las 4 métricas globales superan y exigen de forma bloqueante `>= 80%`.
4. **Given** una caída de cobertura bajo el umbral en cualquiera de los 3 workspaces, **When** se ejecuta la validación local o el hook `pre-push`, **Then** el comando falla de inmediato con código de salida distinto de cero.

---

### User Story 6 - Pipeline Unificado, Git Hooks, Higiene de Repositorio y Documentación Sincronizada (Priority: P3)

Como desarrollador o agente de IA operando en el monorepo, necesito que el comando único de validación, los git hooks, `.gitignore` y la documentación principal (`AGENTS.md` y contexto de agentes) reflejen exactamente los nuevos estándares y mantengan el árbol de trabajo limpio tras cada ejecución.

**Why this priority**: Garantiza que todo el trabajo de remediación global quede institucionalizado y operativo de forma automática en cada cambio futuro.

**Independent Test**: Ejecutar `npm run format:check && npm run validate && npm run build`, comprobar salida `0`, inspeccionar `.husky/` y `AGENTS.md`, y verificar que `git status` no muestre artefactos de `coverage/` ni modificaciones espurias.

**Acceptance Scenarios**:

1. **Given** el comando `npm run validate`, **When** se ejecuta desde la raíz del monorepo, **Then** corre en orden: `type-check`, `lint (--max-warnings=0)`, `check:guardrails`, `check:duplication`, `check:dead-code`, tests con cobertura en `shared`, tests unitarios con cobertura + integración + E2E en `backend`, y tests con cobertura en `frontend`.
2. **Given** el hook `.husky/pre-push`, **When** se dispara antes de un push, **Then** valida duplicación, código muerto y suites con cobertura bloqueante de `shared`, `backend` (unit) y `frontend`, manteniendo `.husky/pre-commit` liviano (`lint-staged`, `type-check`, `check:guardrails`).
3. **Given** el archivo `.gitignore` y el índice de git, **When** se corren repetidamente pruebas con cobertura y builds, **Then** los directorios `coverage/` de los 3 workspaces no están trackeados ni ensucian `git status`.
4. **Given** `AGENTS.md`, **When** un agente nuevo inicia una tarea, **Then** encuentra documentados con exactitud la taxonomía de subcarpetas de los bounded contexts, la prohibición de lógica en mappers, la configuración `eslint.config.mjs` con cero exclusiones heredadas, los umbrales de cobertura de los 3 workspaces y la política de dependencias sin `overrides`.

---

### Edge Cases

- **Contextos pequeños sin artefactos de alguna categoría**: No se crean carpetas vacías ni archivos `.gitkeep`; las subcarpetas canónicas existen únicamente cuando el contexto tiene archivos de esa categoría.
- **Mappers de persistencia con conversiones de tipo de BD**: Transformaciones deterministas y triviales de formato (por ejemplo `Number(entity.amount)` o `Date` ↔ string ISO) son válidas en mappers de persistencia siempre que no impliquen I/O, reloj del sistema implícito ni reglas de negocio.
- **Compatibilidad de contratos externos y migraciones**: Ninguna reorganización de carpetas, refactorización de complejidad cognitiva, extracción de mappers o actualización de dependencias debe alterar rutas HTTP, códigos de estado, estructura JSON de respuestas/errores ni el SQL/timestamps de las 16 migraciones TypeORM existentes.
- **Dependencias con cambios breaking en versiones mayores**: Si una librería mayor (ej. Zod v4, Tailwind CSS v4 estable, TypeORM 1.x, NestJS 12, Jest 30, ESLint 10) requiere adaptación de código o configuración, se adapta limpiamente todo el codebase afectado verificando compatibilidad entre pares antes de consolidar; si una versión mayor experimental/incompatible rompe el ecosistema (ej. TypeScript 7 frente al rango soportado por `typescript-eslint`/Next.js/NestJS), se fija la máxima versión estable compatible del ecosistema y se documenta el motivo técnico en el plan.
- **Resolución de rutas en `coverageThreshold`**: Los umbrales por archivo en Jest deben funcionar tanto invocados vía `--workspace=backend` como directamente dentro de `backend/` sin errores falsos por `cwd`.
- **Artefactos generados por Next.js (`frontend/next-env.d.ts`)**: `npm run build` no debe dejar `frontend/next-env.d.ts` en conflicto con `check:guardrails` ni `format:check`.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001 (Actualización Máxima Estable de Dependencias y Eliminación de `overrides`)**: Todas las dependencias y devDependencies de `root`, `shared`, `backend` y `frontend` DEBEN actualizarse a sus máximas versiones estables compatibles del ecosistema, eliminando versiones `alpha`/`beta` donde exista versión estable, eliminando completamente el bloque `"overrides"` del `package.json` raíz y eliminando dependencias parche (`multer`, `uuid`, etc.) declaradas artificialmente.
- **FR-002 (Remediación de Vulnerabilidades de Seguridad)**: El monorepo DEBE quedar libre de vulnerabilidades críticas y altas (`npm audit --audit-level=high` → `0` vulnerabilidades), manteniendo la integración oficial `@nestjs/typeorm@^12.0.4` + `typeorm@^0.3.31` (con su cadena moderada upstream `glob@10.5.0` documentada hasta soporte oficial de TypeORM `1.x`) y actualizando los 4 Dockerfiles a `FROM node:26-alpine` sin `--legacy-peer-deps`. Si un paquete sin mantenimiento (como `exceljs` o `jest-environment-jsdom`) introduce vulnerabilidades altas sin parche upstream, DEBE reemplazarse por una alternativa mantenida y segura preservando el comportamiento funcional.
- **FR-003 (Taxonomía Estandarizada por Bounded Context en Backend)**: Cada uno de los 14 bounded contexts del backend (y `shared/` en lo que corresponda) DEBE organizar sus archivos estrictamente en las siguientes subcarpetas canónicas (creando solo las que contengan archivos, sin `.gitkeep`):
  - `domain/`: `models/`, `calculators/`, `exceptions/`, `repositories/`, `utils/`.
  - `application/`: `use-cases/` (unificado, sin separación ambigua command/query), `services/`, `mappers/`, `helpers/`, `adapters/`, `ports/`.
  - `infrastructure/`: `<contexto>.module.ts`, `http/` (`*.controller.ts`, `dto/`, `guards/`, `decorators/`, `strategies/`, `helpers/`, `filters/`, `pipes/`), `adapters/`, `persistence/` (`entities/`, `mappers/`, `repositories/`, `queries/`, `adapters/`), y utilidades transversales en `shared/infrastructure/` (`database/`, `http/`, `mail/`).
- **FR-004 (Pureza Absoluta de Mappers)**: Todo archivo dentro de `application/mappers/` o `infrastructure/persistence/mappers/` DEBE ser estrictamente puro de transformación de datos:
  - Cero funciones `async` / promesas.
  - Cero imports o inyección de repositorios, puertos de datos, casos de uso o servicios con I/O.
  - Cero cálculos de KPIs, derivación de estados de negocio, cadenas contables o resolución de tasas de cambio.
  - Cero lanzamiento de excepciones de flujo de negocio (`EntityNotFoundException`, etc.).
- **FR-005 (Extracción de Lógica fuera de Mappers)**: Toda lógica de negocio y orquestación de lectura actualmente incrustada en mappers (`credit-card-mapper.ts`, `loan-mapper.ts`, `commitment-mapper.ts`, `user-profile.mapper.ts` y mappers de persistencia si correspondiera) DEBE trasladarse a `domain/calculators/` (cálculos puros) y a `application/services/` o `application/use-cases/` (orquestación y carga de datos).
- **FR-006 (Espejo 1:1 en `backend/test/`)**: Toda reubicación, división o creación de archivos con lógica en `backend/src/` DEBE espejarse exactamente 1:1 en `backend/test/`, manteniendo la prohibición total de `*.spec.ts` / `*.e2e-spec.ts` dentro de `backend/src/` y la prohibición de alias `@/*` dentro de `backend/src/`.
- **FR-007 (ESLint Flat Config Moderno + Guardrails de Subcarpetas + Cero Excepciones Heredadas)**:
  - Migrar a configuración plana moderna (`eslint.config.mjs`) en las últimas versiones estables de ESLint, `@eslint/js`, `typescript-eslint`, `eslint-plugin-sonarjs` y `globals`, eliminando `.eslintrc.json` y `.eslintignore`.
  - Incorporar guardrails deterministas de imports y sintaxis para todas las capas y subcarpetas estandarizadas (incluyendo: `domain/` puro, `application/` sin infraestructura/ORM/HTTP, `mappers/` sin `async` ni imports de `repositories/`/`ports/`/`use-cases/`/`services/`, `helpers/`/`utils/` respetando dirección de capas, `dto/` sin lógica de dominio/persistencia).
  - Refactorizar el 100% de los archivos heredados de `shared/`, `backend/` y `frontend/` que violen `sonarjs/cognitive-complexity`, `sonarjs/no-nested-conditional`, `sonarjs/no-nested-functions` y cualquier nueva regla de SonarJS v4, dejando **cero listas de exclusión de archivos heredados** en `eslint.config.mjs`.
- **FR-008 (Cero Excepciones Artificiales en Código Muerto y Configuración)**:
  - `knip.json` DEBE operar con `0` entradas en `ignoreDependencies`, `0` hallazgos y `0` configuration hints.
  - Los contratos compartidos de reportes (como `CashFlowAccountForecast` y la respuesta de flujo de caja real vs proyectado) DEBEN residir en `@sistema-contable/shared` y consumirse desde backend y frontend, eliminando el parche `/** @public */`.
  - Los orígenes LAN de desarrollo en `frontend/next.config.js` DEBEN leerse desde variable de entorno (`NEXT_ALLOWED_DEV_ORIGINS`, documentada en `.env.example`), eliminando las IPs hardcodeadas y su override en el linter.
- **FR-009 (Cobertura Bloqueante en los 3 Workspaces)**:
  - **`shared`**: crear suite Jest + `ts-jest` en `shared/test/` con cobertura sobre `src/**/*.ts` y `coverageThreshold` bloqueante `>= 80%` en `statements`, `branches`, `functions` y `lines`.
  - **`backend`**: subir `branches` global a `>= 80%` y fijar `coverageThreshold` global en `statements: 90`, `branches: 80`, `functions: 92`, `lines: 90`, manteniendo umbrales estrictos de `95–100%` en `domain/` y motores financieros (`commitment-calculator`, `credit-card-calculator`, `loan-calculator`, `balance-update.service`).
  - **`frontend`**: configurar `collectCoverageFrom` real sobre `['src/**/*.{ts,tsx}', '!src/tests/**', '!src/types/**', '!src/**/*.d.ts']`, cubrir todos los archivos/páginas/servicios faltantes y fijar `coverageThreshold` bloqueante `>= 80%` en `statements`, `branches`, `functions` y `lines`.
- **FR-010 (Invarianza Funcional y Contratos)**: Todas las rutas HTTP, payloads de request/response/error, reglas contables de partida doble y las 16 migraciones de base de datos DEBEN mantener comportamiento 100% equivalente.
- **FR-011 (Pipeline Unificado, Hooks, `.gitignore` y Documentación)**:
  - `npm run validate` DEBE ejecutar todos los quality gates incluyendo pruebas con `--coverage` en `shared`, `backend` y `frontend` más integración y E2E.
  - `.husky/pre-push` DEBE ejecutar duplicación, código muerto y cobertura bloqueante de los 3 workspaces (`backend` unit + `shared` + `frontend`), manteniendo `.husky/pre-commit` liviano (`< 10s`).
  - `coverage/` DEBE quedar ignorado en `.gitignore` y destrackeado del repositorio si existiera en caché de git.
  - `AGENTS.md` DEBE actualizarse para documentar la taxonomía estandarizada, la pureza de mappers, `eslint.config.mjs`, la política de cero excepciones/overrides y los umbrales de cobertura de los 3 workspaces.

### Key Architectural Concepts

- **Standard Bounded Context Taxonomy**: Sub-organización obligatoria por tipo de artefacto dentro de `domain/`, `application/` e `infrastructure/` en los 14 bounded contexts + `shared/`.
- **Pure Mapper**: Transformador síncrono, determinista y sin estado (`Domain -> DTO` o `Entity <-> Domain`), blindado por reglas del linter contra I/O, repositorios, excepciones y lógica de negocio.
- **Zero-Exception Static Quality Gate**: Configuración moderna de ESLint (Flat Config + SonarJS última versión) y Knip sin listas de archivos heredados ni `ignoreDependencies` artificiales.
- **Zero-Override Dependency Hygiene**: Dependencias actualizadas a su máxima versión estable compatible con `npm audit` limpio y sin bloque `overrides`.
- **Monorepo-Wide Coverage Floor**: Cobertura real bloqueante (`>= 80%` en las 4 métricas en `shared` y `frontend`; `>= 90%` S/L/F y `>= 80%` Branches en `backend` + `95–100%` en `domain/` y calculadoras).

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001 (Seguridad y Dependencias)**: `0` bloque `overrides` en `package.json`, `0` `--legacy-peer-deps` en comandos y en los 4 Dockerfiles (`FROM node:26-alpine`), `0` paquetes en `alpha`/`beta` donde exista versión estable, y `npm audit --audit-level=high` con `0` vulnerabilidades críticas y altas.
- **SC-002 (Taxonomía de Bounded Contexts)**: `100%` de los 14 bounded contexts del backend + `shared/` cumplen la taxonomía de subcarpetas estandarizada, con `0` archivos sueltos fuera de su carpeta canónica y `100%` de espejo 1:1 en `backend/test/`.
- **SC-003 (Pureza de Mappers)**: `100%` de los archivos en `mappers/` (aplicación y persistencia) tienen `0` funciones `async`, `0` imports de repositorios/puertos/servicios de I/O y `0` lógica de negocio o cálculo de KPIs.
- **SC-004 (Linting Estricto sin Excepciones Heredadas)**: `npm run lint` (`eslint --max-warnings=0 .` sobre `eslint.config.mjs` con ESLint y SonarJS en última versión estable) finaliza con `0 errors`, `0 warnings` y `0` listas de exclusión de archivos heredados.
- **SC-005 (Código Muerto y Duplicación)**: `npm run check:dead-code` finaliza con `0` hallazgos, `0` configuration hints y `0` `ignoreDependencies` artificiales; `npm run check:duplication` y `npm run check:guardrails` pasan con `0` violaciones.
- **SC-006 (Cobertura Real en los 3 Workspaces)**:
  - `shared`: `>= 80%` en `statements`, `branches`, `functions`, `lines`.
  - `backend`: `>= 90%` en `statements`/`functions`/`lines`, `>= 80%` en `branches`, y `95–100%` en `domain/` y calculadoras financieras.
  - `frontend`: `>= 80%` en `statements`, `branches`, `functions`, `lines` sobre el `100%` de `src/**/*.{ts,tsx}` (excluyendo `tests/`, `types/`, `*.d.ts`).
- **SC-007 (Validación Integral e Higiene)**: `npm run format:check && npm run validate && npm run build` finaliza con código `0` (unit + integration + E2E + builds de `shared`, `backend` y `frontend`) y `git status` queda libre de artefactos de `coverage/` o temporales.

---

## Assumptions

- El sistema está en fase de construcción sin usuarios productivos; priorizamos cero deuda técnica, últimas versiones estables y máxima rigurosidad determinista sobre la retrocompatibilidad interna.
- La partición en 14 bounded contexts de la Spec `026` se conserva intacta; Spec `027` estandariza su anatomía interna, purifica mappers, actualiza dependencias, limpia toda deuda de linting y eleva la cobertura real de todo el monorepo.
- Para el ecosistema TypeScript/Node se selecciona la máxima versión estable **mutuamente compatible** entre framework, ORM, bundler y linter (por ejemplo, si una versión mayor recién salida rompe peerDependencies del ecosistema principal, se documentará la versión máxima estable soportada en `plan.md`).
- Los tests de integración y E2E del backend continúan corriendo contra el contenedor PostgreSQL local de desarrollo sin modificar el esquema ni crear migraciones innecesarias.
