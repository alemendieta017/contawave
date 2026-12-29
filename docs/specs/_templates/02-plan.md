---
spec_id: CW-000
stage: plan
schema_version: 1
status: ready
author_agent: architect
updated_at: '2026-12-29T00:00:00Z'
---

# Plan Técnico: <Título>

## Bounded Contexts y Superficie Impactada

- **Bounded contexts backend:** <lista de contextos bajo backend/src/ o "Ninguno">
- **Paquete compartido (`shared`):** <esquemas Zod, enums, tipos o helpers>
- **Frontend (`frontend`):** <rutas, componentes, hooks, services>

## Diseño por Capas

### Shared (`@sistema-contable/shared`)

- <Contratos, validaciones Zod, constantes/enums.>

### Backend (`domain` → `application` → `infrastructure`)

- **Domain:** <modelos, calculadoras, puertos de repositorio, excepciones.>
- **Application:** <casos de uso, servicios, mappers puros, TransactionManager.>
- **Infrastructure:** <entidades TypeORM, repositorios, DTOs, controladores.>

### Frontend (Next.js + Tailwind + Manual de Marca)

- <Server vs Client components, tokens visuales, ergonomía contable y a11y.>

## Persistencia, Migraciones y Seeds

- **Cambios de esquema DB:** <No / Sí — detallar entidades y migración TypeORM reversible `up`/`down`.>
- **Impacto en seeds:** <No / Sí — detallar ajustes en `default.scenario.ts` / `base.scenario.ts`.>

## Trazabilidad y Plan de Tareas

| Tarea                     | Capa / Archivos clave                 | Cubre (`REQ` / `INV`) |
| :------------------------ | :------------------------------------ | :-------------------- |
| T1: <descripción atómica> | `shared/src/...`                      | `REQ-01`              |
| T2: <descripción atómica> | `backend/src/...`, `backend/test/...` | `REQ-01`, `INV-01`    |
| T3: <descripción atómica> | `frontend/src/...`                    | `REQ-02`              |

## Estrategia de Pruebas

- **Unitarios / Integración / E2E Backend:** <qué casos y coberturas críticas.>
- **Unitarios Frontend:** <componentes/hooks en Happy DOM.>
- **QA Navegador / Playwright E2E:** <flujos de usuario a verificar.>

## Riesgos y Decisiones de Diseño

- <Trade-offs evaluados, por qué se eligió esta arquitectura y mitigaciones.>
