# ContaWave — Ciclo de Vida de Especificaciones (Agentic Factory v2)

Este directorio gestiona los **deltas de cambio** (especificaciones por ticket/feature). La **verdad viva** del sistema reside siempre en [AGENTS.md](../../AGENTS.md), [docs/architecture/FEATURE_MAP.md](../architecture/FEATURE_MAP.md) y [docs/design/Manual de Marca y Sistema de Diseño UI.md](../design/Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md).

---

## Estructura

- `_templates/`: Plantillas canónicas normalizadas para cada etapa del pipeline.
- `active/`: **Únicamente** especificaciones actualmente en ejecución (una carpeta por ticket/rama, ej. `CW-042-conciliacion-bancaria/`).
- `learnings/`: Reportes consolidados de aprendizaje compuesto generados periódicamente por `batch-learner` (cada ~5 días, fuera del flujo por ticket).
- `archive/`: Especificaciones cerradas o históricas (solo lectura, indexadas en [`archive/INDEX.md`](./archive/INDEX.md)):
  - `archive/legacy-speckit/`: Histórico migrado desde `/specs/001..027` sin pérdida de contenido.
  - `archive/legacy-manual/`: Histórico migrado desde `/docs/specs/spec-00..03e` sin pérdida de contenido.
  - `archive/2026/`: Especificaciones completadas por la factory durante 2026.

---

## Estructura de un Spec Pack (`active/<id>-<slug>/`)

| Archivo          | Dueño (escritura)                           | Propósito                                                                                            |
| :--------------- | :------------------------------------------ | :--------------------------------------------------------------------------------------------------- |
| `state.json`     | Orquestador (`run.py` / `orca-factory.mjs`) | Checkpoints reanudables, contadores, límites, telemetría opcional, fricciones y metadata Notion/Git. |
| `history.log.md` | Orquestador (`run.py` / `orca-factory.mjs`) | Bitácora append-only de cada ejecución, gate y transición.                                           |
| `00-intake.md`   | Bootstrap / Orquestador                     | Snapshot inmutable del ticket original (Notion o brief directo).                                     |
| `01-spec.md`     | Agente `planner`                            | Requisitos `REQ-XX`, invariantes `INV-XX`, criterios `AC-XX`, fuera de alcance y DoD.                |
| `02-plan.md`     | Agente `planner`                            | Bounded contexts, capas Clean Architecture, migraciones/seeds y trazabilidad `REQ-XX`/`INV-XX`.      |
| `03-impl.md`     | Agente `implementer`                        | Handoff estructurado de archivos tocados, decisiones y evidencia de pruebas dirigidas.               |
| `04-review.md`   | `code-reviewer` dual-axis                   | Revisión en dos ejes separados (`Standards` + `Spec Compliance`) con veredicto consolidado.          |
| `05-qa.md`       | Agente `qa`                                 | Matriz adversaria de casos de prueba (`AC-XX` / `INV-XX`), tests Jest/Playwright y evidencia.        |
| `PR_BODY.md`     | Orquestador (`factory-pr-summary.mjs`)      | Resumen ejecutivo + telemetría listo para el Pull Request en GitHub.                                 |
| `evidence/`      | Agente `qa`                                 | Capturas de navegador, trazas o evidencia de pruebas E2E.                                            |

> **Modo Orca:** el coordinador usa `.agents/skills/ticket-factory-orca/SKILL.md`, workers de Orca y `scripts/orca-factory.mjs` para gates, límites y estado. El flujo Antigravity (`run.py` / `run_workflow`) sigue disponible sin cambios.

---

## Comandos Deterministas

```bash
# 1. Inicializar worktree + rama feature/<CODIGO>/<slug> + carpeta de spec pack
npm run factory:bootstrap -- --id SCO-61 --slug saldo-inicial-caja-anual --title "Saldo inicial en caja anual"

# 2. Validar contratos de un Spec Pack (por etapa o completo)
npm run spec:validate -- docs/specs/active/SCO-61-saldo-inicial-caja-anual
npm run spec:validate -- docs/specs/active/SCO-61-saldo-inicial-caja-anual --stage spec

# 3. Generar PR_BODY.md consolidado para revisión humana en GitHub
npm run factory:pr-body -- docs/specs/active/SCO-61-saldo-inicial-caja-anual

# 4. Archivar tras mergear la PR (mueve a archive/<YYYY>/ y regenera archive/INDEX.md)
npm run spec:archive -- SCO-61-saldo-inicial-caja-anual

# 5. Previsualizar digest determinista de fricciones y telemetría (últimos 5 días, 0 tokens)
npm run factory:collect-learnings -- --days 5

# 6. Harness Orca: estado, gates y finalize (coordinador)
node scripts/orca-factory.mjs status docs/specs/active/SCO-61-saldo-inicial-caja-anual
```
