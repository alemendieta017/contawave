---
name: ticket-factory
description: >-
  End-to-end Agentic Software Factory v2 runbook for ContaWave. Accepts either
  a Notion ticket (01_Proyectos / Contawave / Tablero de tareas) or a direct
  conversation/brainstorming//grill-me brief without Notion, creates an
  isolated git worktree on feature/<CODIGO>/<slug> and Spec Pack, orchestrates
  the unified 4-agent pipeline (Planner -> Implementer -> Dual-Axis Code
  Reviewer -> Adversarial QA) via run_workflow with idempotent resume and token
  telemetry, opens a structured GitHub PR for human review, and optionally
  syncs status/comments back to Notion.
---

# ContaWave Ticket Factory v2 (Unified 4-Agent Pipeline)

Runbook for executing a ticket autonomously from intake to an executive, review-ready GitHub Pull Request targeting `develop` — with **one uniform, high-rigor 4-agent pipeline** (`planner` → `implementer` → `code-reviewer` → `qa`), idempotent checkpointing, accumulated token telemetry, and out-of-band periodic learning (`batch-learner`).

---

## Notion Source of Truth (ContaWave Backlog)

- **Workspace path:** `01_Proyectos / Contawave / Tablero de tareas`
- **Database URL:** `https://app.notion.com/p/3afd233cf96280f894dddd231aca8d41`
- **Data Source URL:** `collection://3afd233c-f962-8041-90eb-000b54003c5a`
- **Key properties:**
  - `Nombre` (`title`): Ticket title
  - `Codigo` (`auto_increment_id`, read-only): Ticket code, e.g. `SCO-61`
  - `Estado` (`status`): `Backlog` | `Pendiente` | `En progreso` | `Listo`
  - `Prioridad` (`select`): `Alta` | `Media` | `Baja`
  - `Complejidad` (`select`): `Facil` | `Medio` | `Dificil`
  - `Seleccionar` (`select`): `Bug` | `Desarrollo` | `QA` | `Spike` | `DevOps`
  - `Subtarea` / `tarea principal` (`relation`)
- **Branch naming convention (mandatory):**
  `feature/<Codigo>/<nombre-descriptivo-separado-con-guiones>` (e.g. `feature/SCO-61/saldo-inicial-caja-anual`).

---

## Prerequisites

1. **GitHub CLI authenticated:** `gh auth status` must be logged in for opening the final PR (or GitHub plugin in Remote Agents).
2. **Clean base branch:** Confirm `develop` is up to date (do not pull or mutate unrelated dirty worktrees).
3. **Notion MCP (only for Notion mode):** Required only when pulling from or syncing back to Notion. If the user provides a direct brief / `/grill-me` summary without Notion, skip all Notion steps.

---

## Execution Procedure

### Step 1 — Intake (Two Supported Modes)

#### Mode A — Direct / Brainstorming / `/grill-me` (No Notion required)

- **When to use:** The user describes a feature/bug directly in chat, pastes notes, or just finished a `/grill-me` or brainstorming session and asks to run the pipeline.
- **Spec ID:** Use the code the user gives, or assign a local ID (e.g. `CW-001` or next unused `CW-NNN` / `ADHOC-NNN` checking `docs/specs/active/` and `docs/specs/archive/`).
- **Intake snapshot:** Distill the agreed decisions, scope, edge cases, and constraints from the conversation (without losing user wording) into a temporary intake file inside the conversation scratch directory.
- Leave `--notion-page-id` and `--notion-url` omitted in Step 2, and skip all Notion updates/comments in Steps 2, 4, and 5.

#### Mode B — Ticket Intake from Notion

- **If the user provided a Notion page URL/ID or ticket code (e.g. `SCO-61`):** Fetch the page via `notion-fetch` (or locate it in `collection://3afd233c-f962-8041-90eb-000b54003c5a`) and read `Nombre`, `Codigo`, `Prioridad`, `Complejidad`, `Seleccionar`, `Estado`, subtasks if any, and full markdown body.
- **If the user asked for the next pending ticket:** Query `collection://3afd233c-f962-8041-90eb-000b54003c5a` via `notion-query-data-sources` filtering `Estado = "Pendiente"`, ordered by `Prioridad` (`Alta` → `Media` → `Baja`) and `Fecha de creación` ascending, and pick the top item. If none exist, report cleanly and stop.
- Save the verbatim raw Notion ticket body (including properties and any linked subtask context) to a temporary intake file inside the conversation scratch directory.

### Step 2 — Bootstrap Persistent Worktree & Spec Pack

Run from the main repository root (or pass `--no-worktree` and `git checkout -b feature/<Codigo>/<slug> develop` when running inside an already-isolated Remote Agent container):

```bash
node scripts/factory-bootstrap.mjs \
  --id "<SCO-NN>" \
  --slug "<nombre-descriptivo-separado-con-guiones>" \
  --title "<Nombre del ticket>" \
  --base develop \
  --notion-page-id "<notion_page_id>" \
  --notion-url "<notion_url>" \
  --priority "<Alta|Media|Baja>" \
  --intake-file "<abs_path_to_raw_intake.md>"
```

Parse the JSON output (`spec_id`, `folder_name`, `spec_dir`, `worktree_path`, `feature_branch` = `feature/<Codigo>/<slug>`).

Ensure dependencies are available in the new worktree if needed (`npm ci` only if `node_modules` is absent in `worktree_path`). **If running in Notion mode**, update the Notion ticket via `notion-update-page`:

- `Estado` → `En progreso`

### Step 3 — Run the Unified 4-Agent Workflow (`run_workflow`)

Launch the deterministic Python orchestrator directly in the isolated worktree:

```text
run_workflow(
  ScriptPath="<repo_root>/.agents/workflows/ticket-factory/run.py",
  Cwd="<worktree_path>",
  Description="Ticket Factory [<spec_id>]: <Ticket Title>",
  Args={
    "spec_dir": "<spec_dir>",
    "base_branch": "develop",
    "max_review_cycles": 2,
    "max_qa_cycles": 2,
    "max_stage_retries": 2,
    "max_tokens": 12000000,
    "max_agents": 12,
    "max_seconds": 3600
  }
)
```

> **Checkpointing & Resuming:** `run.py` is **100% idempotent and resumable**. If a run ever stops on `PAUSED_BUDGET` or a transient error, never write ad-hoc resume scripts — simply call `run_workflow` again on the exact same `run.py` (with higher `max_tokens` if cumulative budget was reached). Already-validated stages (`01-spec.md`/`02-plan.md`, `03-impl.md`, `04-review.md`, `05-qa.md`) are skipped automatically, and token usage accumulates across resumes in `state.json`.

Stop calling tools and wait for the workflow notification.

### Step 4 — Handle Workflow Outcome

Inspect `<spec_dir>/state.json` and the workflow output:

1. **`NEEDS_CLARIFICATION`:**
   - Read blocking questions from `<spec_dir>/01-spec.md`.
   - _(Notion mode only)_ Post the questions as a comment on the Notion page (`notion-create-comment`) and move `Estado` back to `Pendiente`.
   - Report the questions clearly to the user and recommend `/grill-me` to resolve them before resuming.
2. **`READY_FOR_REVIEW`:**
   - Verify `<spec_dir>/PR_BODY.md` exists (regenerate with `node scripts/factory-pr-summary.mjs <spec_dir>` if needed).
   - Inside `<worktree_path>`, ensure all work is cleanly committed on `<feature_branch>` (`feature/<Codigo>/<slug>`) and push:
     ```bash
     git -C "<worktree_path>" status -sb
     git -C "<worktree_path>" push -u origin "<feature_branch>"
     ```
   - Open the GitHub Pull Request for human review:
     ```bash
     gh pr create \
       --base develop \
       --head "<feature_branch>" \
       --title "[<spec_id>] <Ticket Title>" \
       --body-file "<spec_dir>/PR_BODY.md"
     ```
   - Record the PR URL in `<spec_dir>/state.json` (`pr.url`, `pr.number`), _(Notion mode only)_ post a comment on the Notion page with the PR link and executive summary (keeping `Estado = "En progreso"` until merged), and share the PR link + token summary with the user.
3. **`NEEDS_HUMAN_REVIEW`** (max Review or QA cycles reached):
   - Keep `<worktree_path>` intact. `run.py` already generated `<spec_dir>/PR_BODY.md` detailing the exact open findings/defects.
   - Commit and push `<feature_branch>` and open a **Draft PR** (`gh pr create --draft ...`) so the user can inspect and resolve in minutes, or report the exact blocking stage (`04-review.md` / `05-qa.md`) and ask how to proceed.
4. **`PAUSED_BUDGET` or `FAILED`:**
   - Keep `<worktree_path>` intact (never destroy work in progress).
   - _(Notion mode only)_ Post a comment on the Notion page with the blocking stage, cumulative token spend, and exact failure summary. Report to the user with `<spec_dir>/history.log.md` and note they can resume directly via `run.py` with a higher `max_tokens`.

### Step 5 — Post-Merge Archival (After Human Merges PR)

Once the user approves and merges the PR into `develop`:

```bash
npm run spec:archive -- "<folder_name>"
```

_(Notion mode only)_ Update `Estado` → `Listo` (and `Finalizado en`), and optionally remove the finished worktree (`git worktree remove "<worktree_path>"`).

> **Periodic Compounding (`batch-learner`):** Learnings are no longer executed per ticket. Run the [`batch-learner`](../batch-learner/SKILL.md) skill on demand (or every 5 days via `/schedule`) to analyze accumulated frictions & token telemetry across recent tickets in a single pass.
