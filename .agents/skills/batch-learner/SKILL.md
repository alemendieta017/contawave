---
name: batch-learner
description: >-
  Periodic compounding-learning runbook for ContaWave Agentic Factory. Collects
  friction and token telemetry across recent tickets (last 5 days by default),
  runs the single-pass proposal-only batch-learner workflow, and optionally
  opens a single maintenance PR with high-signal guardrail/doc/skill proposals.
---

# ContaWave Batch Learner (Periodic Compounding)

Runs **outside** the per-ticket factory so everyday tickets stay fast and lean, while recurring patterns across multiple PRs still compound into stronger guardrails.

---

## When to Run

- **On demand (manual):** Every ~5 days or every ~5 merged tickets (e.g. Friday afternoon: _"corré el batch learner de los últimos 5 días"_).
- **Scheduled (optional):** Use Antigravity's `/schedule` command with cron `0 18 */5 * *` (every 5 days at 18:00) pointing to this skill.

---

## Execution Procedure

### Step 1 — Run the Batch Workflow (`run_workflow`)

Launch `.agents/workflows/batch-learner/run.py` from the repository root:

```text
run_workflow(
  ScriptPath="<repo_root>/.agents/workflows/batch-learner/run.py",
  Cwd="<repo_root>",
  Description="Batch Learner: compounding review (last 5 days)",
  Args={
    "days": 5,
    "max_tokens": 2500000,
    "max_seconds": 900
  }
)
```

Stop calling tools and wait for the workflow notification.

### Step 2 — Handle Outcome

1. **`NO_SIGNAL`:** Report cleanly that no recent tickets or `fix:` commits occurred in the window (0 LLM tokens spent) and stop.
2. **`READY` with `proposal_count == 0`:** Share the short summary from `report_path` and confirm the pipeline ran cleanly.
3. **`READY` with `proposal_count > 0`:**
   - Present the concise list of prioritized proposals from `report_path` (`docs/specs/learnings/YYYY-MM-DD-batch-learnings.md`).
   - Optionally (if the user asks for a maintenance PR, or in scheduled runs), commit the report on a dedicated branch `chore/batch-learnings-YYYY-MM-DD` from `develop` and open a single maintenance PR so the user can review and promote selected guardrails (e.g. with `/learn`) in 2 minutes.

---

## CLI Inspection (0 Tokens)

You can preview the raw deterministic friction & telemetry digest anytime without calling any model:

```bash
npm run factory:collect-learnings -- --days 5
```
