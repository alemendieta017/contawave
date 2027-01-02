# Protocolo Orca del Spec Pack

Extensión del [`spec-pack-protocol`](../../spec-pack-protocol/SKILL.md) para el harness de Orca. Las plantillas canónicas viven en `docs/specs/_templates/` y los gates deterministas en `scripts/orca-factory.mjs`.

## 1. Propiedad de archivos en modo Orca

- **`state.json` y `history.log.md`:** escritura exclusiva de `scripts/orca-factory.mjs`. Ni el coordinador ni los workers los editan a mano.
- **`00-intake.md`:** inmutable.
- **`01-spec.md` y `02-plan.md`:** solo los escribe el Planner.
- **Código de aplicación y tests exigidos por `AGENTS.md` + `03-impl.md`:** los escribe el Implementer.
- **`04-review.md`:** lo escribe únicamente el Reviewer. El Reviewer no modifica código, tests ni ningún otro archivo.
- **Tests adversariales/regresión, `evidence/` y `05-qa.md`:** los escribe el QA. El QA no modifica código productivo (`shared/src/`, `backend/src/`, `frontend/src/` fuera de `tests/`).
- **`PR_BODY.md`:** lo genera `scripts/factory-pr-summary.mjs` dentro de `finalize`; nadie lo edita a mano.

El coordinador puede hacer commits checkpoint y ejecutar gates/scripts, pero no escribe artefactos del Spec Pack ni código.

## 2. Ciclo de commits y revisión

El Reviewer usa la skill `code-review` sobre commits, no sobre cambios sin commitear (`git diff <base>...HEAD`). Por eso:

1. Después de un `gate --stage impl` exitoso, el coordinador commitea el checkpoint en el worktree del ticket.
2. Recién entonces lanza un Reviewer nuevo.
3. Después de `gate --stage review` o `gate --stage qa`, el coordinador commitea el reporte/artefacto generado antes de continuar.
4. Si un gate falla, no se commitea: se devuelve el error al worker correspondiente con `send` si es el mismo gate/worker; si es un fix de review/QA/UX se abre un Implementer fresco con brief de handoff.

## 3. Contrato de reporte de workers

Cada worker recibe un brief corto con:

- ruta absoluta de su rol en `.agents/skills/ticket-factory-orca/references/roles/<rol>.md`;
- ruta del Spec Pack y del worktree;
- artefactos de entrada y entregable exacto.

El worker lee los archivos por su cuenta y responde en su reporte final (el que despierta al coordinador) con **máximo 150 palabras**:

- resultado (`READY` / `NEEDS_CLARIFICATION` / `APPROVE` / `REQUEST_CHANGES` / `PASS` / `FAIL`);
- artefactos escritos o commits realizados;
- comandos dirigidos ejecutados y su resultado;
- bloqueos concretos, si existen.

El reporte corto es para el coordinador; la verdad completa queda en los `.md` del Spec Pack. El coordinador no debe leer artefactos completos salvo que el gate falle o necesite resolver una ambigüedad puntual.

## 4. Gates

```bash
node scripts/orca-factory.mjs status <spec_dir>
node scripts/orca-factory.mjs begin <spec_dir> --stage plan|impl|review|qa [--mode fix]
node scripts/orca-factory.mjs gate <spec_dir> --stage plan|impl|review|qa
node scripts/orca-factory.mjs finalize <spec_dir>
```

Responsabilidades de `gate`:

| Etapa      | Verifica                                                                                 | Transición                                                                |
| :--------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `plan`     | `01-spec.md`, `02-plan.md` (si aplica), sin escrituras fuera del Spec Pack               | `PLAN_READY` o `NEEDS_CLARIFICATION`                                      |
| `impl`     | `npm run format`, `03-impl.md`, `npm run validate`                                       | `IMPL_READY` o error de contrato                                          |
| `review`   | `04-review.md`, sin escrituras fuera del Spec Pack                                       | `REVIEW_APPROVED`, `FIX_REQUESTED` o `NEEDS_HUMAN_REVIEW`                 |
| `qa`       | `05-qa.md`, sin código productivo modificado, `npm run validate` si el veredicto es PASS | `QA_PASSED`, `FIX_REQUESTED`, `QA_VALIDATE_FAILED` o `NEEDS_HUMAN_REVIEW` |
| `finalize` | Spec Pack completo y `npm run validate`                                                  | `READY_FOR_REVIEW` + `PR_BODY.md`                                         |

Los máximos de ciclos (`max_review_cycles`, `max_qa_cycles`) se leen de `references/config.json` la primera vez que el script inicializa `state.json` y quedan persistidos en `state.limits`.

## 5. Higiene de tokens y cuota

- No cargar en el coordinador `01`..`05` completos; usar reportes cortos y la salida JSON de los gates.
- **Config efectiva:** `$WORKTREE_PATH/.agents/skills/ticket-factory-orca/references/config.json`. Nunca adoptar el `config.json` de un stash u otra rama, ni cambiar `agent`/`model`/`effort` por chat sin confirmación explícita del usuario.
- **Workers de vida corta:** Planner con exploración dirigida y escritura temprana; Implementer fresco por etapa y por cada fix nuevo de review/QA/UX; Reviewer y QA siempre frescos por ciclo. Reutilizar con `send` solo para el mismo gate fallido del worker vigente.
- **Rotación de contexto:** si un hilo de Implementer supera ~3 rondas de fix o ~120-150k tokens de contexto, relanzarlo fresco con handoff corto (rutas + commit actual + hallazgos concretos).
- No usar `effort` fuera de config (evitar `xhigh` con contextos grandes: puede colgar al Planner).
- No lanzar workers en paralelo cuando comparten el mismo worktree.
- No ejecutar `npm run validate` en el coordinador si un gate ya lo hizo; el gate es la fuente de verdad.
- Si un worker termina con error de contrato, corregir con el mismo worker antes de abrir otro ciclo.
- Ante una `escalation` de "Worker has made no progress", revisar la última salida en el mismo turno y detener/relanzar si no hay actividad nueva en ~2 minutos.
