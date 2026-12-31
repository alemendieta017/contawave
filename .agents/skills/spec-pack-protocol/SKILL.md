---
name: spec-pack-protocol
description: >-
  Shared contract and rules for reading, writing, and validating ContaWave
  Agentic Factory Spec Packs under docs/specs/active/<id>-<slug>/. Activate for
  any agent participating in the ticket pipeline (planner, implementer,
  code-reviewer, qa).
---

# ContaWave Spec Pack Protocol

Every ticket executed by the Agentic Factory owns one isolated directory:
`docs/specs/active/<id>-<slug>/`. This folder is the **single source of truth**
shared across isolated subagent contexts.

---

## 1. File Ownership & Isolation Rules

- **`state.json` and `history.log.md`**: Read-only for subagents. Owned
  exclusively by the active orchestrator: `run.py` in Antigravity mode and
  `scripts/orca-factory.mjs` in Orca mode. `state.json` persists stage
  checkpoints, counters, limits, optional telemetry, and structured frictions
  for the periodic `batch-learner`.
- **`00-intake.md`**: Immutable snapshot of the original ticket / intake brief.
- **Stage artifacts (`01`..`05`)**: Each specialist subagent writes ONLY its
  assigned artifact(s) following the canonical templates in `docs/specs/_templates/`:
  - `planner` -> `01-spec.md` and `02-plan.md` (stops after `01-spec.md` if `NEEDS_CLARIFICATION`)
  - `implementer` -> code/tests + `03-impl.md`
  - `code-reviewer` -> read-only on code; in Antigravity mode returns separated `standards` + `spec` findings (the orchestrator writes `04-review.md`); in Orca mode writes only `04-review.md` using the `code-review` skill
  - `qa` -> tests + `05-qa.md` + screenshots/traces in `evidence/` (no production code edits)

> **Orca mode:** see `.agents/skills/ticket-factory-orca/SKILL.md` and its
> `references/protocol.md`. The coordinator commits checkpoints after each
> passed gate so `code-review` can review committed diffs, and all state
> transitions go through `scripts/orca-factory.mjs`.

- **Batch learnings (out-of-band):** `learner` runs periodically (outside individual tickets) via `.agents/workflows/batch-learner/run.py` and writes ONLY proposal-only reports under `docs/specs/learnings/`.
- **Frozen archive**: Never modify any file under `docs/specs/archive/`.

---

## 2. Frontmatter Contract (Mandatory on `01`..`05`)

Every stage Markdown artifact MUST begin with valid YAML frontmatter:

```yaml
---
spec_id: CW-042
stage: spec
schema_version: 1
status: ready
author_agent: planner
updated_at: '2026-12-29T21:00:00Z'
---
```

Allowed `status` values by stage:

- `intake`: `ready`
- `spec`: `ready` | `needs_clarification`
- `plan`: `ready`
- `impl`: `ready`
- `review`: `approved` | `changes_requested`
- `qa`: `pass` | `fail`
- `learnings` _(legacy per-ticket packs only)_: `ready`

---

## 3. Traceability ID Conventions

- Functional requirements in `01-spec.md`: `REQ-01`, `REQ-02`, ...
- Domain & accounting invariants in `01-spec.md`: `INV-01`, `INV-02`, ...
- Acceptance criteria in `01-spec.md`: `AC-01`, `AC-02`, ...
- **`02-plan.md` MUST reference every `REQ-XX` and `INV-XX`** defined in `01-spec.md`.
- **`05-qa.md` MUST report an explicit `PASS`/`FAIL` verification row for every `AC-XX` and `INV-XX`** defined in `01-spec.md`.

---

## 4. Conciseness & Quality Rules (Anti-Bloat)

- Never leave placeholders (`TODO`, `TBD`, `<completar>`, `...`) in a finished artifact.
- Keep each artifact crisp, scannable, and high-signal (target <= 250 lines; hard cap 450 lines).
- Always run the deterministic validator before returning `finish`:

```bash
node scripts/validate-spec-pack.mjs <spec-pack-dir> --stage <stage>
```
