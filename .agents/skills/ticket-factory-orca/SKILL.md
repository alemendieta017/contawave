---
name: ticket-factory-orca
description: >-
  End-to-end Agentic Software Factory runbook for Orca. Coordinates a ticket
  through Planner, Implementer, code Reviewer (code-review skill) and
  adversarial QA using Orca Runs/workers plus deterministic state gates in
  scripts/orca-factory.mjs, then opens a structured GitHub PR for human review.
---

# ContaWave Ticket Factory — Orca

Runbook del **agente coordinador** para llevar un ticket desde intake hasta una PR lista para revisión humana. Orca coordina workers (Planner → Implementer → Reviewer → QA); `scripts/orca-factory.mjs` custodia `state.json`, contadores, límites y gates deterministas.

## Reglas no negociables del coordinador

- **No escribas código ni artefactos del Spec Pack** (`01`..`05`, `PR_BODY.md`, `state.json`, `history.log.md`). Tu trabajo es coordinar, ejecutar gates/commits y comunicar.
- **No edites `state.json` ni `history.log.md` a mano.** Solo `scripts/orca-factory.mjs`.
- **No hagas polling ni watch scripts.** Lanzá el worker, registralo con `bind`, terminá tu turno y esperá el wake de Orca (`worker_done`/`question`/`escalation`).
- **No avances de etapa sin un gate `ok: true`.** Si el gate falla, devolvé el error al worker correspondiente con `send`; no abras un ciclo nuevo.
- **`references/config.json` del worktree es la única fuente de verdad de `agent`, `model` y `effort` por rol.** Usalos literalmente; nunca adoptes un `config.json` de un stash, otra rama o el repo principal, ni overrides improvisados ("con antigravity", "usá Neon", esfuerzos inventados) sin confirmación explícita del usuario y aviso de consumo de cuota. Verificá cada `model` con `"$ORCA" agent models` antes de lanzar.
- **Implementer es de vida corta por etapa.** Reutilizalo con `send` solo para corregir el mismo gate fallido dentro de la etapa actual. Al pasar a un fix nuevo (ciclo de review, ciclo de QA, feedback de diseño/UX) lanzá un Implementer **fresco** con brief de handoff corto (Spec Pack, último commit, `04-review.md`/`05-qa.md` y cambios pedidos). Reviewer y QA son siempre workers **frescos** por ciclo.
- **No dejes workers colgados.** Ante una `escalation` de "Worker has made no progress", inspeccioná su última salida en el mismo turno; si no hay actividad nueva en ~2 minutos, detenelo (`worker-stop`) y relanzá fresco con brief acotado. No esperes 20 minutos ni dejes correr un worker que solo leyó archivos sin escribir su entregable.
- **No leas `01`..`05` completos** salvo que un gate falle o necesites resolver una ambigüedad puntual. Usá el reporte corto y el JSON del gate.
- **No ejecutes `npm run validate` a mano** si ya lo corrió un gate; el gate es la fuente de verdad.
- Si `worker-start` falla, seguí exclusivamente lo que imprima Orca; no reintentes a ciegas ni inventes IDs.

## Rutas del harness

- Runbook: `.agents/skills/ticket-factory-orca/SKILL.md`
- Protocolo: `.agents/skills/ticket-factory-orca/references/protocol.md`
- Config de roles y límites: `$WORKTREE_PATH/.agents/skills/ticket-factory-orca/references/config.json` (siempre la copia del worktree del ticket)
- Role briefs: `.agents/skills/ticket-factory-orca/references/roles/{planner,implementer,reviewer,qa}.md`
- Skill de review global: `code-review` (Agent skills home `~/.agents/skills/code-review/SKILL.md`), con copia versionada de respaldo en `.agents/skills/code-review/SKILL.md`
- Control determinista: `scripts/orca-factory.mjs`
- Plantillas del Spec Pack: `docs/specs/_templates/`

Resolvé el binario de Orca una vez:

```bash
ORCA="${ORCA_CLI_COMMAND:-}"
if [ -z "$ORCA" ]; then
  ORCA="$(command -v orca || true)"
fi
if [ -z "$ORCA" ]; then
  ORCA="/Applications/Orca.app/Contents/Resources/bin/orca"
fi
test -x "$ORCA"
```

Leé `$WORKTREE_PATH/.agents/skills/ticket-factory-orca/references/config.json` (nunca la copia del repo principal, de un stash u otra rama). Cada rol define `agent`, `model` y `effort`; si `model` o `effort` están vacíos, omití ese flag. Usá exactamente esos valores; si el usuario pide otro agente/modelo (por ejemplo "con antigravity"), pedí confirmación explícita, advertile que los modelos Antigravity consumen cuota medible y, si confirma, verificá que el `model` exista con `"$ORCA" agent models` antes de arrancar el ticket. No inventes alias (`neon`, `helium`, `oneon`) ni esfuerzos fuera de config. Los máximos de ciclos se leen de esa config la primera vez que `orca-factory.mjs` persiste `state.json`.

## Procedimiento

### 1. Intake

- **Modo directo:** el usuario da código/título/brief. Guardá el brief crudo en un archivo temporal fuera del repo (por ejemplo en el scratch de la sesión) como `$INTAKE_FILE`. Si el intake viene de un stash, extraé solo el intake/brief y su `00-intake.md`; **no adoptes ni copies el `config.json` del stash** (la config efectiva es la del worktree).
- **Modo Notion** (solo si el coordinador tiene MCP de Notion): obtené el ticket y guardá el cuerpo crudo en `$INTAKE_FILE`. Si no hay MCP, pedí el brief en texto y usá modo directo.
- Definí `SPEC_ID`, `SLUG`, `TITLE`, `BASE_BRANCH=develop`. Si falta `SPEC_ID`, usá el código del ticket o un `CW-NNN` libre.

### 2. Worktree Orca + Spec Pack + Run

Desde el repo principal:

```bash
BRANCH="feature/$SPEC_ID/$SLUG"
"$ORCA" worktree create --environment local \
  --repo "path:$REPO_ROOT" \
  --name "$SPEC_ID-$SLUG" \
  --branch "$BRANCH" \
  --base-branch "$BASE_BRANCH" \
  --json
```

Del JSON extraé `WORKTREE_PATH` y verificá que la rama actual sea exactamente `$BRANCH` (`git -C "$WORKTREE_PATH" branch --show-current`). Si Orca le agregó sufijo porque ya existía, detenete y reportá; no continúes con una rama desalineada.

Creá el Spec Pack dentro del worktree de Orca (sin que `factory-bootstrap` cree otro worktree):

```bash
node scripts/factory-bootstrap.mjs \
  --repo-root "$WORKTREE_PATH" \
  --no-worktree \
  --id "$SPEC_ID" \
  --slug "$SLUG" \
  --title "$TITLE" \
  --base "$BASE_BRANCH" \
  --intake-file "$INTAKE_FILE" \
  [--notion-page-id "$NOTION_PAGE_ID" --notion-url "$NOTION_URL" --priority "$PRIORITY"]
```

Del JSON guardá `spec_dir`, `worktree_path`, `feature_branch`. Llamá `$SPEC_DIR` a la ruta absoluta.

Creá el Run de Orca y vinculalo al estado:

```bash
"$ORCA" orchestration run-create --environment local \
  --objective "Ticket Factory $SPEC_ID: $TITLE" --json
# Del recibo obtené RUN_ID.
node scripts/orca-factory.mjs bind "$SPEC_DIR" \
  --run "$RUN_ID" --worktree "path:$WORKTREE_PATH"
```

`node scripts/orca-factory.mjs status "$SPEC_DIR"` debe devolver `next_action: "run_planner"`.

### Patrón para lanzar un worker

Usalo en cada etapa, salvo que abajo se indique otra cosa.

- **Worker fresco (`worker-start`)** para Planner, Reviewer, QA y para el primer Implementer o un fix de review/QA/UX.
- **Mismo worker (`send`)** solo para corregir el mismo gate fallido del worker vigente (por ejemplo `send_qa_fix` o un `contract_error`).

Pasos:

1. Escribí un brief temporal `$BRIEF` (fuera del repo) con:
   - rol y ruta absoluta de su role brief;
   - `$SPEC_DIR`, `$WORKTREE_PATH`, `$BASE_BRANCH` y ruta del protocolo;
   - entradas exactas a leer, entregable y qué NO puede tocar;
   - si es fix, ruta de `04-review.md`/`05-qa.md` y el error de gate;
   - recordatorio de responder <=150 palabras.
2. Ejecutá `begin` para la etapa.
3. Lanzá el worker con `worker-start` usando `--environment local`, `--run`, `--spec-file`, `--task-title`, `--worktree "path:$WORKTREE_PATH"` y `--agent` (+ `--model`/`--effort` de config).
4. Del recibo extraé `TASK_ID` y `DISPATCH_ID`; registralos:

```bash
node scripts/orca-factory.mjs bind "$SPEC_DIR" \
  --role <planner|implementer|reviewer|qa> \
  --task "$TASK_ID" --dispatch "$DISPATCH_ID"
```

5. **Terminá tu turno.** No consultes al worker. Cuando Orca te despierte, procesá el reporte y corré el gate.

Comando base:

```bash
"$ORCA" orchestration worker-start --environment local \
  --run "$RUN_ID" --spec-file "$BRIEF" \
  --task-title "[$SPEC_ID] <Etapa>" \
  --worktree "path:$WORKTREE_PATH" \
  --agent "$ROLE_AGENT" [--model "$ROLE_MODEL"] [--effort "$ROLE_EFFORT"] --json
```

### 3. Planner

```bash
node scripts/orca-factory.mjs begin "$SPEC_DIR" --stage plan
```

Lanzá el worker `planner` con el patrón. Al despertar:

```bash
node scripts/orca-factory.mjs gate "$SPEC_DIR" --stage plan
```

- `outcome: "needs_clarification"` → `next_action: "ask_user"`. Leé solo las preguntas bloqueantes de `01-spec.md`, preguntale al usuario y detenete. Cuando responda, volvé a `begin --stage plan`, pasá las respuestas en el brief del Planner y continuá.
- `ok: true, outcome: "ready"` → commit checkpoint en el worktree:

```bash
git -C "$WORKTREE_PATH" add -A
git -C "$WORKTREE_PATH" commit -m "docs($SPEC_ID): plan spec pack"
```

Cuando bindees el commit usá `bind ... --commit plan=<sha>`.

- `ok: false` → enviá `errors` al mismo Planner con `send` y esperá; no abras otro plan.

### 4. Implementer

```bash
node scripts/orca-factory.mjs begin "$SPEC_DIR" --stage impl
```

Lanzá el worker `implementer` fresco con el patrón. Al despertar:

```bash
node scripts/orca-factory.mjs gate "$SPEC_DIR" --stage impl
```

- `ok: false` → el gate corrió `npm run format` y `npm run validate`. Enviá el tail de `errors` al mismo Implementer con `send`; cuando vuelva, repetí el gate. No commitees ni cambies de etapa.
- `ok: true` → commit checkpoint (`impl($SPEC_ID): ...`) y registrá `--commit impl=<sha>`; después seguí con `status` (`next_action: "run_reviewer"`).

### 5. Reviewer (bucle acotado)

```bash
node scripts/orca-factory.mjs begin "$SPEC_DIR" --stage review
```

Lanzá un worker `reviewer` **fresco** con el patrón. El brief debe indicar explícitamente que use la skill global `code-review` (`~/.agents/skills/code-review/SKILL.md`, con fallback a `.agents/skills/code-review/SKILL.md`), fixed point `$BASE_BRANCH`, spec source `$SPEC_DIR/01-spec.md` y que solo puede escribir `04-review.md`. Al despertar:

```bash
node scripts/orca-factory.mjs gate "$SPEC_DIR" --stage review
```

- `outcome: "contract_error"` (o `ok: false`) → enviá `errors` al mismo Reviewer con `send` y esperá; no abras ciclo nuevo.
- `outcome: "approved"` → commit del reporte y de `state.json` (`docs($SPEC_ID): review cycle N`), registrá `--commit review=<sha>` y seguí con QA (`next_action: "run_qa"`).
- `outcome: "changes_requested"`:
  - commit del reporte/estado con el mensaje `docs($SPEC_ID): review cycle N changes requested`;
  - si `next_action: "send_implementer_fix"` → `begin --stage impl --mode fix`, lanzá un Implementer **fresco** con `worker-start` y un brief de handoff que apunte a `04-review.md`, el veredicto y el último commit (no reutilices el hilo anterior); cuando vuelva, corré `gate --stage impl`, commiteá y volvé a lanzar un Reviewer **fresco** con `begin --stage review`;
  - si `next_action: "human_decision"` → se agotaron los ciclos: pasá a cierre con Draft PR (sección 7).

### 6. QA adversarial (bucle acotado)

```bash
node scripts/orca-factory.mjs begin "$SPEC_DIR" --stage qa
```

Lanzá un worker `qa` **fresco** con el patrón. Al despertar:

```bash
node scripts/orca-factory.mjs gate "$SPEC_DIR" --stage qa
```

- `outcome: "contract_error"` → devolvé `errors` al mismo QA con `send`.
- `outcome: "validate_failed"` (`next_action: "send_qa_fix"`) → el gate pasó el contrato de `05-qa.md` pero falló `npm run validate`; enviá el tail al mismo QA para corregir solo tests/higiene (nunca producción) y volvé a correr el gate. Si el fallo es de código productivo, podés delegarlo al Implementer con `begin --stage impl --mode fix` y luego repetir QA en el ciclo siguiente.
- `outcome: "passed"` → commit checkpoint (`test($SPEC_ID): qa cycle N` + estado), registrá `--commit qa=<sha>` y `next_action` será `"finalize"`.
- `outcome: "failed"`:
  - si `next_action: "send_implementer_fix"` → `begin --stage impl --mode fix`, lanzá un Implementer **fresco** con brief de handoff que apunte a `05-qa.md`, los defectos `blocker`/`major` y el último commit, corré `gate --stage impl`, commiteá y volvé a `begin --stage qa` con un QA fresco;
  - si `next_action: "human_decision"` → ciclos de QA agotados: pasá a cierre con Draft PR.

### 7. Finalize y Pull Request

Si ambos gates de Review y QA pasaron:

```bash
node scripts/orca-factory.mjs finalize "$SPEC_DIR"
```

Si devuelve `ok: true`, commiteá `PR_BODY.md` y el estado, hacé push y abrí la PR:

```bash
git -C "$WORKTREE_PATH" add -A
git -C "$WORKTREE_PATH" commit -m "docs($SPEC_ID): finalize ticket factory spec pack"
git -C "$WORKTREE_PATH" push -u origin "$FEATURE_BRANCH"
gh pr create --base "$BASE_BRANCH" --head "$FEATURE_BRANCH" \
  --title "[$SPEC_ID] $TITLE" --body-file "$SPEC_DIR/PR_BODY.md"
```

Si `ok: false`, corregí lo que indique `errors` con el worker correspondiente y repetí el gate; no abras la PR.

Si el flujo terminó en `NEEDS_HUMAN_REVIEW`:

```bash
(cd "$WORKTREE_PATH" && node scripts/factory-pr-summary.mjs "$SPEC_DIR")
git -C "$WORKTREE_PATH" add -A
git -C "$WORKTREE_PATH" commit -m "docs($SPEC_ID): draft review summary"
git -C "$WORKTREE_PATH" push -u origin "$FEATURE_BRANCH"
gh pr create --draft --base "$BASE_BRANCH" --head "$FEATURE_BRANCH" \
  --title "[$SPEC_ID] $TITLE (needs human review)" --body-file "$SPEC_DIR/PR_BODY.md"
```

Guardá número/URL de la PR en `state.json` solo si existe un comando del harness para hacerlo; si no, informala en el chat y en Notion (si aplica). Tras el merge humano, archivar con `npm run spec:archive -- "<folder-name>"`.

### 8. Retomar tras perder contexto o reiniciar Orca

1. `node scripts/orca-factory.mjs status "$SPEC_DIR"` — leé `status`, `next_action`, `orca.run_id`, `orca.current`, contadores y límites.
2. Si `next_action` es `wait_or_reconcile`: consultá `"$ORCA" orchestration worker-list --environment local --run "$RUN_ID"` y `task-list`/`worker-show` para el worker actual. No relances si sigue vivo; si terminó sin wake, leé su salida y corré el gate que corresponda.
3. Si un worker se perdió y Orca confirma que terminó, relanzá **el mismo rol** con un brief que incluya el estado actual y registrá el nuevo dispatch con `bind`. No dupliques ciclos: los contadores ya están en `state.json`.
4. Si `next_action` es `send_implementer_fix`, lanzá un Implementer fresco salvo que ya tengas un dispatch de fix abierto en el mismo gate (en ese caso reutilizalo con `send`); si `next_action` es `send_qa_fix`, usá el último dispatch de `orca.workers.qa`.
5. Si la PR ya existe, verificá `gh pr view` antes de crear otra.

## Higiene de tokens y cuota

- Briefs cortos: apuntan a role briefs y archivos, no copian instrucciones completas.
- No leas artefactos completos: reporte del worker + JSON del gate + `state.json` alcanzan para decidir.
- **Workers de vida corta:** Planner acotado (una exploración dirigida y escritura temprana de `01-spec.md`), Implementer fresco por etapa y por cada fix nuevo de review/QA/UX, Reviewer y QA frescos por ciclo. No reutilices una conversación entre tareas heterogéneas.
- **Rotación de contexto:** si un hilo de Implementer ya acumula ~3 rondas de fix o su contexto supera ~120-150k tokens (visible en `worker-show`/`status` o por el tamaño de su salida), relanzalo fresco. El handoff barato es rutas + commit actual + hallazgos concretos; el historial completo no se arrastra.
- **Sin `effort` fuera de config ni alias de modelo.** Un `effort=xhigh` con contexto grande puede colgar al Planner; si hay que reintentar, mantené el `effort` configurado.
- **Presupuesto del coordinador:** no leas archivos del repo para diagnosticar errores que el gate ya resumió; pasá el error al worker. No levantes la app/navegador salvo pedido explícito del usuario; si hay ronda de feedback de diseño, usá un Implementer fresco por ronda y brief con solo los cambios pedidos. Si tu propio hilo crece demasiado (~150-180k de contexto o muchos wakes), cerrá y retomá en un chat nuevo con `status` (sección 8).
- Un solo worker a la vez sobre el mismo worktree.
- Si un worker devuelve un error de contrato, corregilo con `send` antes de consumir otro ciclo.
- Al agotar ciclos, frená y abrí Draft PR en lugar de seguir iterando.
