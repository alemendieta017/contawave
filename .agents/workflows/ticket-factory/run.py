"""ContaWave Agentic Software Factory — Deterministic Python Orchestrator.

Invoked via Antigravity's `run_workflow` tool with `Cwd` pointing at the isolated
feature worktree created by `scripts/factory-bootstrap.mjs`.
"""

import datetime
import json
import os
import subprocess
from pathlib import Path

# ---------------------------------------------------------------------------
# Configuration & Paths
# ---------------------------------------------------------------------------

WORKTREE_ROOT = Path(os.getcwd()).resolve()
RAW_SPEC_DIR = args.get("spec_dir")
if not RAW_SPEC_DIR:
    raise ValueError("Missing required workflow arg: spec_dir")

SPEC_DIR = Path(RAW_SPEC_DIR)
if not SPEC_DIR.is_absolute():
    SPEC_DIR = (WORKTREE_ROOT / SPEC_DIR).resolve()

STATE_PATH = SPEC_DIR / "state.json"
HISTORY_PATH = SPEC_DIR / "history.log.md"
BASE_BRANCH = str(args.get("base_branch", "develop"))
MAX_STAGE_RETRIES = int(args.get("max_stage_retries", 2))
MAX_REVIEW_CYCLES = int(args.get("max_review_cycles", 2))
MAX_QA_CYCLES = int(args.get("max_qa_cycles", 2))
MAX_TOKENS = int(args.get("max_tokens", 2_500_000))
MAX_AGENTS = int(args.get("max_agents", 18))
MAX_SECONDS = int(args.get("max_seconds", 3600))

# ---------------------------------------------------------------------------
# JSON Schemas for Agent `finish` Contracts
# ---------------------------------------------------------------------------

ANALYST_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY", "NEEDS_CLARIFICATION"]},
        "ambiguity_score": {"type": "integer", "minimum": 0, "maximum": 5},
        "blocking_questions": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": ["status", "ambiguity_score", "blocking_questions", "summary"],
}

ARCHITECT_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY"]},
        "bounded_contexts": {"type": "array", "items": {"type": "string"}},
        "requires_migration": {"type": "boolean"},
        "requires_ui_qa": {"type": "boolean"},
        "summary": {"type": "string"},
    },
    "required": [
        "status",
        "bounded_contexts",
        "requires_migration",
        "requires_ui_qa",
        "summary",
    ],
}

IMPL_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY"]},
        "changed_files": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": ["status", "changed_files", "summary"],
}

FINDING_SCHEMA = {
    "type": "object",
    "properties": {
        "severity": {"type": "string", "enum": ["blocker", "major", "nit"]},
        "location": {"type": "string"},
        "rule_or_req": {"type": "string"},
        "description": {"type": "string"},
        "remediation": {"type": "string"},
    },
    "required": ["severity", "location", "rule_or_req", "description", "remediation"],
}

REVIEW_AXIS_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["APPROVE", "REQUEST_CHANGES"]},
        "summary": {"type": "string"},
        "findings": {"type": "array", "items": FINDING_SCHEMA},
    },
    "required": ["verdict", "summary", "findings"],
}

QA_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["PASS", "FAIL"]},
        "tests_added": {"type": "array", "items": {"type": "string"}},
        "browser_checked": {"type": "boolean"},
        "defects": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": ["verdict", "tests_added", "browser_checked", "defects", "summary"],
}

LEARNER_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY"]},
        "proposal_count": {"type": "integer", "minimum": 0},
        "summary": {"type": "string"},
    },
    "required": ["status", "proposal_count", "summary"],
}

# ---------------------------------------------------------------------------
# Deterministic Helpers (State, History, Git Guard, Validators)
# ---------------------------------------------------------------------------


def utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_state() -> dict:
    return json.loads(STATE_PATH.read_text(encoding="utf-8"))


def save_state(state: dict) -> None:
    state["updated_at"] = utc_now()
    STATE_PATH.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")


def append_history(stage: str, actor: str, result: str, notes: str) -> None:
    safe_notes = notes.replace("\n", " ").replace("|", "\\|")[:280]
    row = f"| `{utc_now()}` | `{stage}` | `{actor}` | `{result}` | {safe_notes} |\n"
    with HISTORY_PATH.open("a", encoding="utf-8") as fh:
        fh.write(row)


def run_cmd(cmd: list, timeout: int = 900) -> tuple:
    proc = subprocess.run(
        cmd,
        cwd=str(WORKTREE_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    return proc.returncode, proc.stdout, proc.stderr


def git_dirty_paths() -> set:
    code, stdout, _ = run_cmd(["git", "status", "--porcelain"])
    if code != 0:
        return set()
    paths = set()
    for line in stdout.splitlines():
        if len(line) >= 4:
            raw_path = line[3:].strip()
            if " -> " in raw_path:
                raw_path = raw_path.split(" -> ", 1)[1].strip()
            paths.add(raw_path.strip('"'))
    return paths


def check_disallowed_writes(before: set, allowed_rel_path: str) -> list:
    after = git_dirty_paths()
    new_or_changed = sorted(after - before)
    return [p for p in new_or_changed if p != allowed_rel_path]


def validate_stage(stage: str) -> tuple:
    code, stdout, stderr = run_cmd(
        [
            "node",
            str(WORKTREE_ROOT / "scripts" / "validate-spec-pack.mjs"),
            str(SPEC_DIR),
            "--stage",
            stage,
            "--json",
        ],
        timeout=60,
    )
    try:
        payload = json.loads(stdout)
        return bool(payload.get("ok")), payload.get("errors", [])
    except Exception:
        return code == 0, [stderr.strip() or stdout.strip() or "Validator failed"]


def run_monorepo_validate() -> tuple:
    code, stdout, stderr = run_cmd(["npm", "run", "validate"], timeout=1200)
    tail = "\n".join((stdout + "\n" + stderr).splitlines()[-60:])
    return code == 0, tail


def format_findings_md(axis_result: dict) -> str:
    findings = axis_result.get("findings", [])
    lines = [f"- **Veredicto:** `{axis_result['verdict']}`", f"- **Resumen:** {axis_result['summary']}"]
    if not findings:
        lines.append("- **Hallazgos:** Ninguno.")
        return "\n".join(lines)
    lines.append("- **Hallazgos:**")
    for item in findings:
        lines.append(
            f"  - `[{item['severity'].upper()}]` `{item['location']}` ({item['rule_or_req']}): "
            f"{item['description']} → _{item['remediation']}_"
        )
    return "\n".join(lines)


def write_review_artifact(
    spec_id: str,
    title: str,
    iteration: int,
    standards_res: dict,
    spec_res: dict,
) -> str:
    both_ok = standards_res["verdict"] == "APPROVE" and spec_res["verdict"] == "APPROVE"
    status = "approved" if both_ok else "changes_requested"
    verdict = "APPROVE" if both_ok else "REQUEST_CHANGES"

    required_actions = []
    for axis_name, res in (("Standards", standards_res), ("Spec", spec_res)):
        for f in res.get("findings", []):
            if f["severity"] in ("blocker", "major"):
                required_actions.append(
                    f"- [{axis_name} / {f['severity']}] `{f['location']}`: {f['description']} ({f['remediation']})"
                )

    actions_md = "\n".join(required_actions) if required_actions else "Ninguna."

    md = "\n".join(
        [
            "---",
            f"spec_id: {spec_id}",
            "stage: review",
            "schema_version: 1",
            f"status: {status}",
            "author_agent: orchestrator",
            f'updated_at: "{utc_now()}"',
            f"iteration: {iteration}",
            "---",
            "",
            f"# Revisión de Código Dual-Axis: {title}",
            "",
            "## Eje 1: Standards (`reviewer-standards`)",
            "",
            format_findings_md(standards_res),
            "",
            "## Eje 2: Spec Compliance (`reviewer-spec`)",
            "",
            format_findings_md(spec_res),
            "",
            "## Veredicto Consolidado",
            "",
            f"- **Estado final:** `{verdict}` (ciclo {iteration})",
            "- **Acciones requeridas antes de QA:**",
            actions_md,
            "",
        ]
    )
    (SPEC_DIR / "04-review.md").write_text(md, encoding="utf-8")
    return verdict


# ---------------------------------------------------------------------------
# Main Bounded Factory Pipeline
# ---------------------------------------------------------------------------


async def run_factory(scope) -> dict:
    state = read_state()
    spec_id = state["spec_id"]
    title = state["title"]
    rel_spec_dir = os.path.relpath(SPEC_DIR, WORKTREE_ROOT)

    # ------------------------------------------------------------------
    # PHASE 1: Requirements Analyst
    # ------------------------------------------------------------------
    phase("1. Requirements Analyst")
    state["status"] = "RUNNING"
    state["current_stage"] = "spec"
    save_state(state)

    analyst = agent(
        f"Spec Pack directory: {SPEC_DIR}\n"
        f"Worktree root: {WORKTREE_ROOT}\n"
        "Distill 00-intake.md into 01-spec.md following docs/specs/_templates/01-spec.md and spec-pack-protocol.",
        schema=ANALYST_SCHEMA,
        role=f"Analyst ({spec_id})",
        type_name="analyst",
        model="pro",
    )

    analyst_res = None
    analyst_prompt = (
        f"Read {SPEC_DIR / '00-intake.md'}, docs/architecture/FEATURE_MAP.md, and AGENTS.md. "
        f"Write {SPEC_DIR / '01-spec.md'} and validate it with `node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage spec`."
    )

    for attempt in range(1, MAX_STAGE_RETRIES + 2):
        before = git_dirty_paths()
        state["counters"]["analyst_attempts"] += 1
        save_state(state)

        analyst_res = await analyst(analyst_prompt, ANALYST_SCHEMA)
        bad_writes = check_disallowed_writes(before, f"{rel_spec_dir}/01-spec.md")
        ok, errors = validate_stage("spec")
        if bad_writes:
            ok = False
            errors.append(f"Analyst wrote outside 01-spec.md: {', '.join(bad_writes)}")

        append_history(
            "spec",
            "analyst",
            analyst_res["status"] if ok else "CONTRACT_ERROR",
            analyst_res["summary"] if ok else "; ".join(errors),
        )
        if ok:
            break
        if attempt > MAX_STAGE_RETRIES:
            state["status"] = "FAILED"
            state["stages"]["spec"] = "failed"
            save_state(state)
            raise RuntimeError(f"Analyst contract failed after retries: {errors}")
        analyst_prompt = (
            "Deterministic validation of 01-spec.md failed. Fix ALL errors below (and revert any edit outside 01-spec.md):\n"
            + "\n".join(f"- {e}" for e in errors)
        )

    del analyst

    if analyst_res["status"] == "NEEDS_CLARIFICATION":
        state["status"] = "NEEDS_CLARIFICATION"
        state["stages"]["spec"] = "needs_clarification"
        save_state(state)
        log("Pipeline halted cleanly: NEEDS_CLARIFICATION")
        return {
            "status": "NEEDS_CLARIFICATION",
            "spec_id": spec_id,
            "blocking_questions": analyst_res["blocking_questions"],
            "tokens": tokens_used(scope),
        }

    state["stages"]["spec"] = "ready"
    save_state(state)
    log("Phase 1 passed:", analyst_res["summary"])

    # ------------------------------------------------------------------
    # PHASE 2: Software Architect
    # ------------------------------------------------------------------
    phase("2. Software Architect")
    state["current_stage"] = "plan"
    save_state(state)

    architect = agent(
        f"Spec Pack directory: {SPEC_DIR}\n"
        f"Worktree root: {WORKTREE_ROOT}\n"
        "Design 02-plan.md strictly following Clean Architecture (AGENTS.md) and 100% REQ/INV traceability.",
        schema=ARCHITECT_SCHEMA,
        role=f"Architect ({spec_id})",
        type_name="architect",
        model="pro",
    )

    arch_res = None
    arch_prompt = (
        f"Read {SPEC_DIR / '01-spec.md'}, AGENTS.md, docs/architecture/FEATURE_MAP.md, and relevant source files. "
        f"Write {SPEC_DIR / '02-plan.md'} and verify with `node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage plan`."
    )

    for attempt in range(1, MAX_STAGE_RETRIES + 2):
        before = git_dirty_paths()
        state["counters"]["architect_attempts"] += 1
        save_state(state)

        arch_res = await architect(arch_prompt, ARCHITECT_SCHEMA)
        bad_writes = check_disallowed_writes(before, f"{rel_spec_dir}/02-plan.md")
        ok, errors = validate_stage("plan")
        if bad_writes:
            ok = False
            errors.append(f"Architect wrote outside 02-plan.md: {', '.join(bad_writes)}")

        append_history(
            "plan",
            "architect",
            "READY" if ok else "CONTRACT_ERROR",
            arch_res["summary"] if ok else "; ".join(errors),
        )
        if ok:
            break
        if attempt > MAX_STAGE_RETRIES:
            state["status"] = "FAILED"
            state["stages"]["plan"] = "failed"
            save_state(state)
            raise RuntimeError(f"Architect contract failed after retries: {errors}")
        arch_prompt = (
            "Deterministic validation of 02-plan.md failed. Fix ALL errors below:\n"
            + "\n".join(f"- {e}" for e in errors)
        )

    del architect
    state["stages"]["plan"] = "ready"
    save_state(state)
    log("Phase 2 passed:", arch_res["summary"])

    # ------------------------------------------------------------------
    # Helper: Implementer + Deterministic Validation Gate
    # ------------------------------------------------------------------
    implementer = agent(
        f"Spec Pack directory: {SPEC_DIR}\n"
        f"Worktree root: {WORKTREE_ROOT}\n"
        f"Base branch: {BASE_BRANCH}\n"
        "Implement 02-plan.md with tests, pass `npm run validate`, and keep 03-impl.md accurate.",
        schema=IMPL_SCHEMA,
        role=f"Implementer ({spec_id})",
        type_name="implementer",
    )

    async def run_implementer_turn(prompt_text: str) -> dict:
        current_prompt = prompt_text
        for attempt in range(1, MAX_STAGE_RETRIES + 2):
            state["current_stage"] = "impl"
            state["counters"]["impl_attempts"] += 1
            save_state(state)

            impl_res = await implementer(current_prompt, IMPL_SCHEMA)
            spec_ok, spec_errors = validate_stage("impl")
            val_ok, val_tail = run_monorepo_validate()

            if spec_ok and val_ok:
                state["stages"]["impl"] = "ready"
                save_state(state)
                append_history("impl", "implementer+validate", "PASS", impl_res["summary"])
                return impl_res

            reasons = []
            if not spec_ok:
                reasons.append("03-impl.md contract errors:\n" + "\n".join(f"- {e}" for e in spec_errors))
            if not val_ok:
                reasons.append("`npm run validate` failed (tail):\n" + val_tail)

            append_history("impl", "implementer+validate", "FAIL", " | ".join(spec_errors or ["npm run validate failed"]))
            if attempt > MAX_STAGE_RETRIES:
                state["status"] = "FAILED"
                state["stages"]["impl"] = "failed"
                save_state(state)
                raise RuntimeError("Implementer failed deterministic validate gate after max retries.")

            current_prompt = (
                "Deterministic verification failed after your implementation. Fix ALL failures below and re-run `npm run validate`:\n\n"
                + "\n\n".join(reasons)
            )
        raise RuntimeError("Unreachable implementer retry exit")

    # ------------------------------------------------------------------
    # PHASE 3: Initial Implementation
    # ------------------------------------------------------------------
    phase("3. Implementation")
    impl_res = await run_implementer_turn(
        f"Read {SPEC_DIR / '01-spec.md'} and {SPEC_DIR / '02-plan.md'}. "
        f"Implement all tasks cleanly, run `npm run format && npm run validate`, "
        f"and write {SPEC_DIR / '03-impl.md'}."
    )
    log("Phase 3 passed:", impl_res["summary"])

    # ------------------------------------------------------------------
    # PHASE 4: Parallel Dual-Axis Code Review (Bounded Loop)
    # ------------------------------------------------------------------
    review_approved = False
    for review_cycle in range(1, MAX_REVIEW_CYCLES + 1):
        phase(f"4. Dual-Axis Code Review (Cycle {review_cycle})")
        state["current_stage"] = "review"
        state["counters"]["review_cycles"] = review_cycle
        save_state(state)

        review_axes = [
            (
                "reviewer-standards",
                f"Standards Reviewer ({spec_id} #{review_cycle})",
                f"Audit `git diff {BASE_BRANCH}...HEAD` in {WORKTREE_ROOT} strictly on the Standards axis "
                f"(AGENTS.md, Clean Architecture, SOLID, accounting rules, Fowler smells, UX/copy). "
                f"Do not modify any files.",
            ),
            (
                "reviewer-spec",
                f"Spec Reviewer ({spec_id} #{review_cycle})",
                f"Audit `git diff {BASE_BRANCH}...HEAD` in {WORKTREE_ROOT} strictly against "
                f"{SPEC_DIR / '01-spec.md'}, {SPEC_DIR / '02-plan.md'}, and {SPEC_DIR / '03-impl.md'}. "
                f"Verify every REQ/INV/AC and detect scope creep. Do not modify any files.",
            ),
        ]

        standards_res, spec_res = await parallel(
            review_axes,
            lambda item: agent(
                item[2],
                schema=REVIEW_AXIS_SCHEMA,
                role=item[1],
                type_name=item[0],
                model="pro",
            ),
        )

        verdict = write_review_artifact(spec_id, title, review_cycle, standards_res, spec_res)
        ok_rev, rev_errors = validate_stage("review")
        if not ok_rev:
            raise RuntimeError(f"Generated 04-review.md failed validation: {rev_errors}")

        append_history(
            "review",
            "dual-axis-review",
            verdict,
            f"Standards={standards_res['verdict']}, Spec={spec_res['verdict']}",
        )
        log(f"Review cycle {review_cycle} verdict:", verdict)

        if verdict == "APPROVE":
            review_approved = True
            state["stages"]["review"] = "approved"
            save_state(state)
            break

        if review_cycle == MAX_REVIEW_CYCLES:
            state["status"] = "FAILED"
            state["stages"]["review"] = "changes_requested"
            save_state(state)
            raise RuntimeError(
                f"Code review still REQUEST_CHANGES after {MAX_REVIEW_CYCLES} cycles. See {SPEC_DIR / '04-review.md'}."
            )

        phase(f"3b. Implementer Fix (Review Cycle {review_cycle})")
        await run_implementer_turn(
            f"Dual-Axis Code Review requested changes. Read {SPEC_DIR / '04-review.md'}, "
            f"fix every blocker and major finding cleanly, update {SPEC_DIR / '03-impl.md'}, "
            f"and ensure `npm run validate` passes."
        )

    if not review_approved:
        raise RuntimeError("Review stage did not reach APPROVE.")

    # ------------------------------------------------------------------
    # PHASE 5: Adversarial Hybrid QA (Bounded Loop)
    # ------------------------------------------------------------------
    qa_passed = False
    for qa_cycle in range(1, MAX_QA_CYCLES + 1):
        phase(f"5. Adversarial QA (Cycle {qa_cycle})")
        state["current_stage"] = "qa"
        state["counters"]["qa_cycles"] = qa_cycle
        save_state(state)

        qa_agent = agent(
            f"Spec Pack directory: {SPEC_DIR}\n"
            f"Worktree root: {WORKTREE_ROOT}\n"
            f"UI verification needed: {arch_res['requires_ui_qa']}\n"
            "Verify every AC-XX and INV-XX from 01-spec.md adversarially using Jest, Playwright (`e2e/`), "
            "and Antigravity's `browser` subagent when UI is impacted. Never edit production source code.",
            schema=QA_SCHEMA,
            role=f"Adversarial QA ({spec_id} #{qa_cycle})",
            type_name="qa",
        )

        qa_res = None
        qa_prompt = (
            f"Read {SPEC_DIR / '01-spec.md'} and the changed-surface summary in {SPEC_DIR / '03-impl.md'}. "
            f"Execute adversarial tests (Jest + Playwright + browser subagent if UI changed), save evidence in {SPEC_DIR / 'evidence/'}, "
            f"write {SPEC_DIR / '05-qa.md'} covering 100% of AC-XX and INV-XX, and validate with "
            f"`node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage qa`."
        )

        for attempt in range(1, MAX_STAGE_RETRIES + 2):
            qa_res = await qa_agent(qa_prompt, QA_SCHEMA)
            ok_qa, qa_errors = validate_stage("qa")
            if ok_qa:
                break
            if attempt > MAX_STAGE_RETRIES:
                state["status"] = "FAILED"
                state["stages"]["qa"] = "failed"
                save_state(state)
                raise RuntimeError(f"QA contract validation failed: {qa_errors}")
            qa_prompt = (
                "Deterministic validation of 05-qa.md failed. Fix ALL errors below:\n"
                + "\n".join(f"- {e}" for e in qa_errors)
            )

        del qa_agent

        # Re-verify monorepo validate if QA added or modified test files
        val_ok, val_tail = run_monorepo_validate()
        if not val_ok:
            qa_res["verdict"] = "FAIL"
            qa_res["defects"].append(f"Post-QA `npm run validate` failed:\n{val_tail}")

        append_history(
            "qa",
            "qa",
            qa_res["verdict"],
            f"{qa_res['summary']} (tests_added={len(qa_res['tests_added'])}, browser={qa_res['browser_checked']})",
        )
        log(f"QA cycle {qa_cycle} verdict:", qa_res["verdict"])

        if qa_res["verdict"] == "PASS":
            qa_passed = True
            state["stages"]["qa"] = "pass"
            save_state(state)
            break

        if qa_cycle == MAX_QA_CYCLES:
            state["status"] = "FAILED"
            state["stages"]["qa"] = "fail"
            save_state(state)
            raise RuntimeError(f"QA still FAIL after {MAX_QA_CYCLES} cycles. See {SPEC_DIR / '05-qa.md'}.")

        phase(f"3c. Implementer Fix (QA Cycle {qa_cycle})")
        await run_implementer_turn(
            f"Adversarial QA reported defects in {SPEC_DIR / '05-qa.md'}:\n"
            + "\n".join(f"- {d}" for d in qa_res["defects"])
            + f"\nFix all root causes, keep regression tests green, update {SPEC_DIR / '03-impl.md'}, and verify `npm run validate`."
        )

    del implementer
    if not qa_passed:
        raise RuntimeError("QA stage did not reach PASS.")

    # ------------------------------------------------------------------
    # PHASE 6: Compounding Learner (Strictly Proposal-Only)
    # ------------------------------------------------------------------
    phase("6. Compounding Learner (Proposal-Only)")
    state["current_stage"] = "learnings"
    save_state(state)

    learner_before = git_dirty_paths()
    learner = agent(
        f"Spec Pack directory: {SPEC_DIR}\n"
        f"Worktree root: {WORKTREE_ROOT}\n"
        "PROPOSAL-ONLY: Write ONLY to 06-learnings.md. Never edit code, guardrails, skills, or living docs.",
        schema=LEARNER_SCHEMA,
        role=f"Learner ({spec_id})",
        type_name="learner",
        model="pro",
    )

    learner_prompt = (
        f"Review all artifacts in {SPEC_DIR} (state.json, history.log.md, 01-spec.md through 05-qa.md). "
        f"Write concrete, prioritized proposals into {SPEC_DIR / '06-learnings.md'} following docs/specs/_templates/06-learnings.md "
        f"and validate with `node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage learnings`."
    )

    learner_res = None
    for attempt in range(1, MAX_STAGE_RETRIES + 2):
        learner_res = await learner(learner_prompt, LEARNER_SCHEMA)
        bad_writes = check_disallowed_writes(learner_before, f"{rel_spec_dir}/06-learnings.md")
        ok_lrn, lrn_errors = validate_stage("learnings")
        if bad_writes:
            ok_lrn = False
            lrn_errors.append(
                f"Learner violated proposal-only policy by editing: {', '.join(bad_writes)}. Revert those files immediately."
            )
        if ok_lrn:
            break
        if attempt > MAX_STAGE_RETRIES:
            state["status"] = "FAILED"
            state["stages"]["learnings"] = "failed"
            save_state(state)
            raise RuntimeError(f"Learner stage failed validation/isolation: {lrn_errors}")
        learner_prompt = "Fix ALL learner contract/isolation errors below:\n" + "\n".join(
            f"- {e}" for e in lrn_errors
        )

    del learner
    state["stages"]["learnings"] = "ready"
    state["status"] = "READY_FOR_REVIEW"
    state["current_stage"] = "done"
    save_state(state)
    append_history("learnings", "learner", "READY", learner_res["summary"])

    # ------------------------------------------------------------------
    # PHASE 7: Deterministic PR Overview Generation
    # ------------------------------------------------------------------
    phase("7. Generate PR Overview")
    pr_code, pr_out, pr_err = run_cmd(
        ["node", str(WORKTREE_ROOT / "scripts" / "factory-pr-summary.mjs"), str(SPEC_DIR)],
        timeout=60,
    )
    if pr_code != 0:
        raise RuntimeError(f"Failed to generate PR_BODY.md: {pr_err or pr_out}")

    append_history("pr", "factory-pr-summary", "READY", "Generated PR_BODY.md for human review")
    usage = tokens_used(scope)
    log("Ticket Factory complete! Status: READY_FOR_REVIEW. Total tokens:", usage.get("total_tokens"))

    return {
        "status": "READY_FOR_REVIEW",
        "spec_id": spec_id,
        "spec_dir": str(SPEC_DIR),
        "pr_body_path": str(SPEC_DIR / "PR_BODY.md"),
        "feature_branch": state["feature_branch"],
        "base_branch": BASE_BRANCH,
        "tokens": usage,
    }


try:
    result = await with_budget(
        run_factory,
        max_tokens=MAX_TOKENS,
        max_agents=MAX_AGENTS,
        max_seconds=MAX_SECONDS,
    )
except BudgetExceeded as exc:
    st = read_state()
    st["status"] = "PAUSED_BUDGET"
    save_state(st)
    append_history(st.get("current_stage", "unknown"), "budget-guard", "PAUSED_BUDGET", str(exc))
    log("Stopped cleanly by budget guard:", exc)
    result = {
        "status": "PAUSED_BUDGET",
        "spec_id": st["spec_id"],
        "spec_dir": str(SPEC_DIR),
        "reason": str(exc),
    }

print(json.dumps(result, indent=2))
