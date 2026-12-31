"""ContaWave Agentic Software Factory v2 — Deterministic Python Orchestrator.

Unified 4-agent pipeline (Planner -> Implementer -> Dual-Axis Code Reviewer ->
Adversarial QA) with:
- Native idempotent checkpoint/resume from state.json
- Accumulated per-stage token telemetry (total + uncached) and cumulative budget
- Pre-computed diff snapshot for Code Reviewer (tracked + untracked files)
- Deterministic Prettier formatting & volatile `next dev` cleanup around QA
- Structured friction capture in state.json for out-of-band Batch Learner
- Graceful NEEDS_HUMAN_REVIEW / PAUSED_BUDGET exit with PR_BODY.md generation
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
REVIEW_DIFF_PATH = SPEC_DIR / ".review.diff"
BASE_BRANCH = str(args.get("base_branch", "develop"))
MAX_STAGE_RETRIES = int(args.get("max_stage_retries", 2))
MAX_REVIEW_CYCLES = int(args.get("max_review_cycles", 2))
MAX_QA_CYCLES = int(args.get("max_qa_cycles", 2))
MAX_TOKENS = int(args.get("max_tokens", 12_000_000))
MAX_AGENTS = int(args.get("max_agents", 12))
MAX_SECONDS = int(args.get("max_seconds", 3600))

EMPTY_USAGE = {
    "input_tokens": 0,
    "output_tokens": 0,
    "cache_read_tokens": 0,
    "total_tokens": 0,
}

# ---------------------------------------------------------------------------
# JSON Schemas for Agent `finish` Contracts
# ---------------------------------------------------------------------------

PLANNER_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY", "NEEDS_CLARIFICATION"]},
        "ambiguity_score": {"type": "integer", "minimum": 0, "maximum": 5},
        "blocking_questions": {"type": "array", "items": {"type": "string"}},
        "bounded_contexts": {"type": "array", "items": {"type": "string"}},
        "requires_migration": {"type": "boolean"},
        "requires_ui_qa": {"type": "boolean"},
        "summary": {"type": "string"},
    },
    "required": [
        "status",
        "ambiguity_score",
        "blocking_questions",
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

DUAL_AXIS_REVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "standards": REVIEW_AXIS_SCHEMA,
        "spec": REVIEW_AXIS_SCHEMA,
    },
    "required": ["standards", "spec"],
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

# ---------------------------------------------------------------------------
# Deterministic Helpers (State, Telemetry, Frictions, Git Hygiene, Validators)
# ---------------------------------------------------------------------------


def utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ensure_state_defaults(state: dict) -> dict:
    counters = state.setdefault("counters", {})
    counters.setdefault("planner_attempts", 0)
    counters.setdefault("impl_attempts", 0)
    counters.setdefault("review_cycles", 0)
    counters.setdefault("qa_cycles", 0)

    stages = state.setdefault("stages", {})
    for key in ("intake", "spec", "plan", "impl", "review", "qa"):
        stages.setdefault(key, "pending")

    plan_meta = state.setdefault("plan_meta", {})
    plan_meta.setdefault("bounded_contexts", [])
    plan_meta.setdefault("requires_migration", False)
    plan_meta.setdefault("requires_ui_qa", False)

    telemetry = state.setdefault("telemetry", {})
    telemetry.setdefault("runs", 0)
    total = telemetry.setdefault("total", {})
    for k in EMPTY_USAGE:
        total.setdefault(k, 0)
    telemetry.setdefault("stages", {})

    state.setdefault("frictions", [])
    return state


def read_state() -> dict:
    return ensure_state_defaults(json.loads(STATE_PATH.read_text(encoding="utf-8")))


def save_state(state: dict) -> None:
    state["updated_at"] = utc_now()
    STATE_PATH.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")


def append_history(stage: str, actor: str, result: str, notes: str) -> None:
    safe_notes = notes.replace("\n", " ").replace("|", "\\|")[:320]
    row = f"| `{utc_now()}` | `{stage}` | `{actor}` | `{result}` | {safe_notes} |\n"
    with HISTORY_PATH.open("a", encoding="utf-8") as fh:
        fh.write(row)


def record_friction(state: dict, stage: str, kind: str, summary: str) -> None:
    state["frictions"].append(
        {
            "timestamp": utc_now(),
            "stage": stage,
            "kind": kind,
            "summary": summary.replace("\n", " ")[:400],
        }
    )
    save_state(state)


def format_tokens_short(usage: dict) -> str:
    total = int(usage.get("total_tokens", 0))
    uncached = int(usage.get("input_tokens", 0)) + int(usage.get("output_tokens", 0))
    return f"tokens={total:,} (uncached={uncached:,})"


_last_wf_usage = dict(EMPTY_USAGE)


def record_stage_tokens(state: dict, stage: str, raw_usage=None) -> dict:
    global _last_wf_usage
    current = raw_usage if raw_usage is not None else tokens_used()
    delta = {}
    for k in EMPTY_USAGE:
        cur_val = int(current.get(k, 0))
        prev_val = int(_last_wf_usage.get(k, 0))
        delta[k] = max(0, cur_val - prev_val)
        _last_wf_usage[k] = max(prev_val, cur_val)

    stage_bucket = state["telemetry"]["stages"].setdefault(stage, dict(EMPTY_USAGE))
    for k in EMPTY_USAGE:
        stage_bucket[k] = int(stage_bucket.get(k, 0)) + delta[k]
        state["telemetry"]["total"][k] = int(state["telemetry"]["total"].get(k, 0)) + delta[k]

    save_state(state)
    return delta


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


def check_disallowed_writes(before: set, allowed_rel_paths: set) -> list:
    after = git_dirty_paths()
    new_or_changed = sorted(after - before)
    return [p for p in new_or_changed if p not in allowed_rel_paths]


def is_production_source_path(rel_path: str) -> bool:
    norm = rel_path.replace("\\", "/")
    if norm.startswith("shared/src/") or norm.startswith("backend/src/"):
        return True
    if norm.startswith("frontend/src/") and not norm.startswith("frontend/src/tests/"):
        return True
    return False


def format_paths_prettier(paths: list) -> None:
    existing = [str(p) for p in paths if Path(p).exists()]
    if not existing:
        return
    run_cmd(["npx", "prettier", "--write", *existing], timeout=120)


def snapshot_volatile_dev_files() -> dict:
    dirty = git_dirty_paths()
    targets = ("frontend/next-env.d.ts", "frontend/AGENTS.md")
    snap = {}
    for rel in targets:
        abs_path = WORKTREE_ROOT / rel
        existed = abs_path.exists()
        tracked = run_cmd(["git", "ls-files", "--error-unmatch", rel], timeout=30)[0] == 0
        snap[rel] = {
            "existed": existed,
            "tracked": tracked,
            "was_dirty": rel in dirty,
            "content": abs_path.read_text(encoding="utf-8") if existed else None,
        }
    return snap


def cleanup_volatile_dev_files(before_snap: dict) -> list:
    cleaned = []
    for rel, info in before_snap.items():
        if info["was_dirty"]:
            continue
        abs_path = WORKTREE_ROOT / rel
        if not info["existed"] and abs_path.exists():
            abs_path.unlink()
            cleaned.append(f"removed untracked {rel}")
            continue
        if info["existed"] and abs_path.exists():
            current = abs_path.read_text(encoding="utf-8")
            if current != info["content"]:
                if info["tracked"]:
                    run_cmd(["git", "checkout", "--", rel], timeout=30)
                else:
                    abs_path.write_text(info["content"], encoding="utf-8")
                cleaned.append(f"restored {rel}")
    return cleaned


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


def run_fast_hygiene_checks() -> tuple:
    code, stdout, stderr = run_cmd(
        ["sh", "-c", "npm run format:check && npm run check:guardrails"],
        timeout=180,
    )
    tail = "\n".join((stdout + "\n" + stderr).splitlines()[-40:])
    return code == 0, tail


def build_review_diff_snapshot() -> dict:
    _, status_out, _ = run_cmd(["git", "status", "--short"], timeout=60)
    _, stat_out, _ = run_cmd(
        ["git", "diff", "--stat", BASE_BRANCH, "--", ".", ":(exclude)docs/specs/active/**"],
        timeout=60,
    )
    _, diff_out, _ = run_cmd(
        ["git", "diff", BASE_BRANCH, "--", ".", ":(exclude)docs/specs/active/**"],
        timeout=120,
    )
    _, untracked_out, _ = run_cmd(["git", "ls-files", "--others", "--exclude-standard"], timeout=60)
    untracked_files = [
        p.strip()
        for p in untracked_out.splitlines()
        if p.strip() and not p.strip().startswith("docs/specs/active/")
    ]

    sections = [
        f"# Review Diff Snapshot (base: {BASE_BRANCH})",
        "",
        "## git status --short",
        status_out.strip() or "(clean)",
        "",
        f"## git diff --stat {BASE_BRANCH}",
        stat_out.strip() or "(no tracked diff)",
        "",
        f"## git diff {BASE_BRANCH} (excluding docs/specs/active/)",
        diff_out.strip() or "(no tracked diff)",
    ]

    if untracked_files:
        sections.extend(["", "## Untracked New Files (non-spec)"])
        for rel in untracked_files:
            abs_p = WORKTREE_ROOT / rel
            if not abs_p.is_file():
                continue
            try:
                content = abs_p.read_text(encoding="utf-8")
            except Exception:
                content = "<binary or non-UTF-8 file>"
            if len(content) > 25_000:
                content = content[:25_000] + "\n... [truncated; read file by line range if needed]"
            sections.extend(["", f"### NEW FILE: {rel}", content])

    REVIEW_DIFF_PATH.write_text("\n".join(sections) + "\n", encoding="utf-8")
    return {
        "path": str(REVIEW_DIFF_PATH),
        "untracked_count": len(untracked_files),
        "bytes": REVIEW_DIFF_PATH.stat().st_size,
    }


def remove_review_diff_snapshot() -> None:
    if REVIEW_DIFF_PATH.exists():
        REVIEW_DIFF_PATH.unlink()


def format_findings_md(axis_result: dict) -> str:
    findings = axis_result.get("findings", [])
    lines = [
        f"- **Veredicto:** `{axis_result['verdict']}`",
        f"- **Resumen:** {axis_result['summary']}",
    ]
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
                    f"- [{axis_name} / {f['severity']}] `{f['location']}`: "
                    f"{f['description']} ({f['remediation']})"
                )

    actions_md = "\n".join(required_actions) if required_actions else "Ninguna."

    md = "\n".join(
        [
            "---",
            f"spec_id: {spec_id}",
            "stage: review",
            "schema_version: 1",
            f"status: {status}",
            "author_agent: code-reviewer",
            f'updated_at: "{utc_now()}"',
            f"iteration: {iteration}",
            "---",
            "",
            f"# Revisión de Código Dual-Axis: {title}",
            "",
            "## Eje 1: Standards (`code-reviewer`)",
            "",
            format_findings_md(standards_res),
            "",
            "## Eje 2: Spec Compliance (`code-reviewer`)",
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
    review_path = SPEC_DIR / "04-review.md"
    review_path.write_text(md, encoding="utf-8")
    format_paths_prettier([review_path])
    return verdict


def read_frontmatter_status(md_path: Path) -> str:
    if not md_path.exists():
        return ""
    lines = md_path.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0].strip() != "---":
        return ""
    for line in lines[1:]:
        if line.strip() == "---":
            break
        if line.strip().startswith("status:"):
            return line.split(":", 1)[1].strip().strip('"').strip("'")
    return ""


def infer_requires_ui_qa_from_plan() -> bool:
    plan_path = SPEC_DIR / "02-plan.md"
    if not plan_path.exists():
        return False
    text = plan_path.read_text(encoding="utf-8").lower()
    return "frontend/src/" in text or "playwright" in text


def generate_pr_body() -> str:
    pr_code, pr_out, pr_err = run_cmd(
        ["node", str(WORKTREE_ROOT / "scripts" / "factory-pr-summary.mjs"), str(SPEC_DIR)],
        timeout=60,
    )
    if pr_code != 0:
        raise RuntimeError(f"Failed to generate PR_BODY.md: {pr_err or pr_out}")
    return str(SPEC_DIR / "PR_BODY.md")


# ---------------------------------------------------------------------------
# Main Bounded Factory Pipeline (4 Unified Stages, Idempotent & Resumable)
# ---------------------------------------------------------------------------


async def run_factory(scope) -> dict:
    state = read_state()
    state["telemetry"]["runs"] = int(state["telemetry"].get("runs", 0)) + 1
    state["status"] = "RUNNING"
    save_state(state)

    spec_id = state["spec_id"]
    title = state["title"]
    rel_spec_dir = os.path.relpath(SPEC_DIR, WORKTREE_ROOT).replace("\\", "/")

    # ------------------------------------------------------------------
    # PHASE 1: Unified Planner (01-spec.md + 02-plan.md)
    # ------------------------------------------------------------------
    plan_files_valid = (
        read_frontmatter_status(SPEC_DIR / "01-spec.md") == "ready"
        and read_frontmatter_status(SPEC_DIR / "02-plan.md") == "ready"
        and validate_stage("spec")[0]
        and validate_stage("plan")[0]
    )

    if plan_files_valid:
        if state["stages"].get("spec") != "ready" or state["stages"].get("plan") != "ready":
            format_paths_prettier([SPEC_DIR / "01-spec.md", SPEC_DIR / "02-plan.md"])
            state["stages"]["spec"] = "ready"
            state["stages"]["plan"] = "ready"
            if not state["plan_meta"].get("bounded_contexts"):
                state["plan_meta"]["requires_ui_qa"] = infer_requires_ui_qa_from_plan()
            save_state(state)
            append_history("plan", "checkpoint-recovery", "READY", "Recovered valid 01-spec.md & 02-plan.md from prior run")
        log("Checkpoint: skipping Phase 1 (01-spec.md and 02-plan.md already valid).")
    else:
        phase("1. Unified Planner (Spec + Plan)")
        state["current_stage"] = "plan"
        save_state(state)

        planner = agent(
            f"Spec Pack directory: {SPEC_DIR}\n"
            f"Worktree root: {WORKTREE_ROOT}\n"
            "Explore affected files ONCE and produce 01-spec.md and 02-plan.md "
            "strictly following AGENTS.md and spec-pack-protocol.",
            schema=PLANNER_SCHEMA,
            role=f"Planner ({spec_id})",
            type_name="planner",
            model="pro",
        )

        planner_res = None
        planner_prompt = (
            f"Read {SPEC_DIR / '00-intake.md'}, docs/architecture/FEATURE_MAP.md, AGENTS.md, "
            "and templates docs/specs/_templates/01-spec.md + docs/specs/_templates/02-plan.md. "
            f"Write {SPEC_DIR / '01-spec.md'} (stop early if NEEDS_CLARIFICATION) and "
            f"{SPEC_DIR / '02-plan.md'} with 100% REQ/INV traceability. "
            f"Validate with `node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage spec` "
            f"and `--stage plan`."
        )

        allowed_plan_writes = {f"{rel_spec_dir}/01-spec.md", f"{rel_spec_dir}/02-plan.md"}
        for attempt in range(1, MAX_STAGE_RETRIES + 2):
            before = git_dirty_paths()
            state["counters"]["planner_attempts"] += 1
            save_state(state)

            planner_res = await planner(planner_prompt, PLANNER_SCHEMA)
            delta = record_stage_tokens(state, "plan")

            bad_writes = check_disallowed_writes(before, allowed_plan_writes)
            spec_ok, spec_errors = validate_stage("spec")
            errors = list(spec_errors)

            if planner_res["status"] == "READY":
                plan_ok, plan_errors = validate_stage("plan")
                errors.extend(plan_errors)
            else:
                plan_ok = True

            if bad_writes:
                errors.append(
                    f"Planner wrote outside 01-spec.md / 02-plan.md: {', '.join(bad_writes)}"
                )

            ok = spec_ok and plan_ok and not bad_writes
            append_history(
                "plan",
                "planner",
                planner_res["status"] if ok else "CONTRACT_ERROR",
                f"{planner_res['summary'] if ok else '; '.join(errors)} [{format_tokens_short(delta)}]",
            )
            if ok:
                break
            record_friction(state, "plan", "contract_error", "; ".join(errors))
            if attempt > MAX_STAGE_RETRIES:
                state["status"] = "FAILED"
                state["stages"]["plan"] = "failed"
                save_state(state)
                raise RuntimeError(f"Planner contract failed after retries: {errors}")
            planner_prompt = (
                "Deterministic validation failed. Fix ALL errors below (and revert any edit outside 01-spec.md / 02-plan.md):\n"
                + "\n".join(f"- {e}" for e in errors)
            )

        del planner

        format_paths_prettier([SPEC_DIR / "01-spec.md", SPEC_DIR / "02-plan.md"])

        if planner_res["status"] == "NEEDS_CLARIFICATION":
            state["status"] = "NEEDS_CLARIFICATION"
            state["stages"]["spec"] = "needs_clarification"
            save_state(state)
            log("Pipeline halted cleanly: NEEDS_CLARIFICATION")
            return {
                "status": "NEEDS_CLARIFICATION",
                "spec_id": spec_id,
                "blocking_questions": planner_res["blocking_questions"],
                "tokens": state["telemetry"]["total"],
            }

        state["plan_meta"] = {
            "bounded_contexts": planner_res["bounded_contexts"],
            "requires_migration": bool(planner_res["requires_migration"]),
            "requires_ui_qa": bool(planner_res["requires_ui_qa"]),
        }
        state["stages"]["spec"] = "ready"
        state["stages"]["plan"] = "ready"
        save_state(state)
        log("Phase 1 passed:", planner_res["summary"])

    requires_ui_qa = bool(state["plan_meta"].get("requires_ui_qa", False))

    # ------------------------------------------------------------------
    # Lazy Reusable Implementer + Deterministic Format & Validate Gate
    # ------------------------------------------------------------------
    implementer_handle = None

    def get_implementer():
        nonlocal implementer_handle
        if implementer_handle is None:
            implementer_handle = agent(
                f"Spec Pack directory: {SPEC_DIR}\n"
                f"Worktree root: {WORKTREE_ROOT}\n"
                f"Base branch: {BASE_BRANCH}\n"
                "Implement 02-plan.md with targeted tests while iterating, batch edits, "
                "and keep 03-impl.md accurate. Do NOT spam full `npm run validate` — "
                "the orchestrator runs `npm run format` and `npm run validate` once after you finish.",
                schema=IMPL_SCHEMA,
                role=f"Implementer ({spec_id})",
                type_name="implementer",
            )
        return implementer_handle

    async def run_implementer_turn(prompt_text: str, telemetry_bucket: str = "impl") -> dict:
        current_prompt = prompt_text
        impl_agent = get_implementer()
        for attempt in range(1, MAX_STAGE_RETRIES + 2):
            state["current_stage"] = "impl"
            state["counters"]["impl_attempts"] += 1
            save_state(state)

            impl_res = await impl_agent(current_prompt, IMPL_SCHEMA)
            delta = record_stage_tokens(state, telemetry_bucket)

            # Deterministic formatting before full validation (0 LLM tokens)
            run_cmd(["npm", "run", "format"], timeout=180)
            spec_ok, spec_errors = validate_stage("impl")
            val_ok, val_tail = run_monorepo_validate()

            if spec_ok and val_ok:
                state["stages"]["impl"] = "ready"
                save_state(state)
                append_history(
                    "impl",
                    "implementer+validate",
                    "PASS",
                    f"{impl_res['summary']} [{format_tokens_short(delta)}]",
                )
                return impl_res

            reasons = []
            if not spec_ok:
                reasons.append(
                    "03-impl.md contract errors:\n" + "\n".join(f"- {e}" for e in spec_errors)
                )
            if not val_ok:
                reasons.append("`npm run validate` failed (tail):\n" + val_tail)

            err_note = " | ".join(spec_errors or ["npm run validate failed"])
            record_friction(state, "impl", "validate_fail", err_note)
            append_history(
                "impl",
                "implementer+validate",
                "FAIL",
                f"{err_note} [{format_tokens_short(delta)}]",
            )
            if attempt > MAX_STAGE_RETRIES:
                state["status"] = "FAILED"
                state["stages"]["impl"] = "failed"
                save_state(state)
                raise RuntimeError("Implementer failed deterministic validate gate after max retries.")

            current_prompt = (
                "Deterministic verification failed after your implementation. "
                "Fix ALL failures below using targeted checks, update 03-impl.md if needed, then call finish:\n\n"
                + "\n\n".join(reasons)
            )
        raise RuntimeError("Unreachable implementer retry exit")

    # ------------------------------------------------------------------
    # PHASE 2: Initial Implementation
    # ------------------------------------------------------------------
    impl_already_valid = (
        state["stages"].get("impl") == "ready"
        and validate_stage("impl")[0]
        and state["stages"].get("review") != "changes_requested"
    )

    # Recover cleanly if a previous run paused by budget right after Implementer finished
    if (
        not impl_already_valid
        and read_frontmatter_status(SPEC_DIR / "03-impl.md") == "ready"
        and validate_stage("impl")[0]
        and state["stages"].get("review") != "changes_requested"
    ):
        log("Checkpoint recovery: found valid 03-impl.md from prior run; verifying with format + validate...")
        run_cmd(["npm", "run", "format"], timeout=180)
        rec_ok, _ = run_monorepo_validate()
        if rec_ok:
            state["stages"]["impl"] = "ready"
            save_state(state)
            append_history("impl", "checkpoint-recovery", "PASS", "Recovered 03-impl.md and verified npm run validate")
            impl_already_valid = True

    if impl_already_valid:
        log("Checkpoint: skipping Phase 2 (03-impl.md already valid).")
    else:
        phase("2. Implementation")
        impl_res = await run_implementer_turn(
            f"Read {SPEC_DIR / '01-spec.md'} and {SPEC_DIR / '02-plan.md'}. "
            "Implement all tasks cleanly in vertical slices with tests, verify with fast targeted "
            f"tests + type-check + eslint on changed files, write {SPEC_DIR / '03-impl.md'}, "
            f"validate `--stage impl`, and finish (the orchestrator runs `npm run format && npm run validate`).",
            telemetry_bucket="impl",
        )
        log("Phase 2 passed:", impl_res["summary"])

    # ------------------------------------------------------------------
    # PHASE 3: Unified Dual-Axis Code Review (Bounded Loop)
    # ------------------------------------------------------------------
    review_already_approved = (
        state["stages"].get("review") == "approved" and validate_stage("review")[0]
    )

    if review_already_approved:
        log("Checkpoint: skipping Phase 3 (04-review.md already approved).")
    else:
        review_approved = False
        start_cycle = max(1, int(state["counters"].get("review_cycles", 0)) + 1)
        if state["stages"].get("review") == "pending":
            start_cycle = 1
        elif start_cycle > MAX_REVIEW_CYCLES:
            start_cycle = MAX_REVIEW_CYCLES

        for review_cycle in range(start_cycle, MAX_REVIEW_CYCLES + 1):
            phase(f"3. Dual-Axis Code Review (Cycle {review_cycle})")
            state["current_stage"] = "review"
            state["counters"]["review_cycles"] = review_cycle
            save_state(state)

            diff_info = build_review_diff_snapshot()
            before_review = git_dirty_paths()
            try:
                reviewer = agent(
                    f"Spec Pack directory: {SPEC_DIR}\n"
                    f"Worktree root: {WORKTREE_ROOT}\n"
                    f"Base branch: {BASE_BRANCH}\n"
                    f"Pre-computed diff snapshot: {diff_info['path']}\n"
                    "Audit strictly on TWO separate axes (Standards + Spec Compliance). "
                    "Read-only: never modify any file.",
                    schema=DUAL_AXIS_REVIEW_SCHEMA,
                    role=f"Code Reviewer ({spec_id} #{review_cycle})",
                    type_name="code-reviewer",
                    model="pro",
                )
                review_res = await reviewer(
                    f"Read {diff_info['path']}, {SPEC_DIR / '01-spec.md'}, "
                    f"{SPEC_DIR / '02-plan.md'}, and {SPEC_DIR / '03-impl.md'}. "
                    "Audit both axes independently (Standards: AGENTS.md + Fowler smells; "
                    "Spec: every REQ/INV/AC + Fuera de Alcance + handoff honesty) and return both via finish.",
                    DUAL_AXIS_REVIEW_SCHEMA,
                )
                delta = record_stage_tokens(state, "review")
                del reviewer
            finally:
                remove_review_diff_snapshot()

            bad_writes = check_disallowed_writes(before_review, set())
            if bad_writes:
                record_friction(state, "review", "read_only_violation", ", ".join(bad_writes))
                raise RuntimeError(f"Code reviewer modified files: {', '.join(bad_writes)}")

            standards_res = review_res["standards"]
            spec_res = review_res["spec"]
            verdict = write_review_artifact(spec_id, title, review_cycle, standards_res, spec_res)
            ok_rev, rev_errors = validate_stage("review")
            if not ok_rev:
                raise RuntimeError(f"Generated 04-review.md failed validation: {rev_errors}")

            append_history(
                "review",
                "code-reviewer",
                verdict,
                f"Standards={standards_res['verdict']}, Spec={spec_res['verdict']} [{format_tokens_short(delta)}]",
            )
            log(f"Review cycle {review_cycle} verdict:", verdict)

            if verdict == "APPROVE":
                review_approved = True
                state["stages"]["review"] = "approved"
                save_state(state)
                break

            major_summaries = [
                f"[{axis}/{f['severity']}] {f['location']} ({f['rule_or_req']}): {f['description']}"
                for axis, ax_res in (("Standards", standards_res), ("Spec", spec_res))
                for f in ax_res.get("findings", [])
                if f["severity"] in ("blocker", "major")
            ]
            record_friction(
                state,
                "review",
                "request_changes",
                " | ".join(major_summaries) or "REQUEST_CHANGES",
            )

            if review_cycle == MAX_REVIEW_CYCLES:
                state["status"] = "NEEDS_HUMAN_REVIEW"
                state["stages"]["review"] = "changes_requested"
                save_state(state)
                pr_body_path = generate_pr_body()
                append_history(
                    "review",
                    "orchestrator",
                    "NEEDS_HUMAN_REVIEW",
                    f"Max review cycles ({MAX_REVIEW_CYCLES}) reached; generated Draft PR_BODY.md",
                )
                return {
                    "status": "NEEDS_HUMAN_REVIEW",
                    "blocking_stage": "review",
                    "spec_id": spec_id,
                    "spec_dir": str(SPEC_DIR),
                    "pr_body_path": pr_body_path,
                    "feature_branch": state["feature_branch"],
                    "base_branch": BASE_BRANCH,
                    "reason": f"Code review still REQUEST_CHANGES after {MAX_REVIEW_CYCLES} cycles.",
                    "tokens": state["telemetry"]["total"],
                }

            phase(f"2b. Implementer Fix (Review Cycle {review_cycle})")
            await run_implementer_turn(
                f"Dual-Axis Code Review requested changes. Read {SPEC_DIR / '04-review.md'}, "
                f"fix every blocker and major finding cleanly, update {SPEC_DIR / '03-impl.md'}, "
                "verify with targeted checks, and finish.",
                telemetry_bucket="impl_review_fix",
            )

        if not review_approved:
            raise RuntimeError("Review stage did not reach APPROVE.")

    # ------------------------------------------------------------------
    # PHASE 4: Adversarial QA (Bounded Loop + Deterministic Hygiene)
    # ------------------------------------------------------------------
    qa_already_passed = state["stages"].get("qa") == "pass" and validate_stage("qa")[0]

    if qa_already_passed:
        log("Checkpoint: skipping Phase 4 (05-qa.md already PASS).")
    else:
        qa_passed = False
        start_qa_cycle = max(1, int(state["counters"].get("qa_cycles", 0)) + 1)
        if state["stages"].get("qa") == "pending":
            start_qa_cycle = 1
        elif start_qa_cycle > MAX_QA_CYCLES:
            start_qa_cycle = MAX_QA_CYCLES

        for qa_cycle in range(start_qa_cycle, MAX_QA_CYCLES + 1):
            phase(f"4. Adversarial QA (Cycle {qa_cycle})")
            state["current_stage"] = "qa"
            state["counters"]["qa_cycles"] = qa_cycle
            save_state(state)

            qa_before_dirty = git_dirty_paths()
            qa_before_volatile = snapshot_volatile_dev_files()

            qa_agent = agent(
                f"Spec Pack directory: {SPEC_DIR}\n"
                f"Worktree root: {WORKTREE_ROOT}\n"
                f"requires_ui_qa: {requires_ui_qa}\n"
                "Verify every AC-XX and INV-XX from 01-spec.md adversarially. "
                "Use Playwright Chromium directly when requires_ui_qa is True (never invoke a browser subagent). "
                "Never edit production source code. Do NOT run full `npm run validate` — "
                "the orchestrator formats 05-qa.md/tests, cleans `next dev` artifacts, and runs validate.",
                schema=QA_SCHEMA,
                role=f"Adversarial QA ({spec_id} #{qa_cycle})",
                type_name="qa",
            )

            qa_res = None
            qa_prompt = (
                f"Read {SPEC_DIR / '01-spec.md'} and {SPEC_DIR / '03-impl.md'}. "
                f"requires_ui_qa={requires_ui_qa}. "
                "Run adversarial verification (targeted Jest + Playwright Chromium directly if requires_ui_qa=True), "
                f"save screenshots in {SPEC_DIR / 'evidence/'} if UI applies, write {SPEC_DIR / '05-qa.md'} "
                f"covering 100% of AC-XX and INV-XX, validate with `node scripts/validate-spec-pack.mjs {SPEC_DIR} --stage qa`, "
                "and finish."
            )

            qa_delta_total = dict(EMPTY_USAGE)
            for attempt in range(1, MAX_STAGE_RETRIES + 2):
                qa_res = await qa_agent(qa_prompt, QA_SCHEMA)
                step_delta = record_stage_tokens(state, "qa")
                for k in EMPTY_USAGE:
                    qa_delta_total[k] += step_delta[k]

                # Deterministic hygiene immediately after QA finishes (0 LLM tokens)
                cleaned_volatile = cleanup_volatile_dev_files(qa_before_volatile)
                if cleaned_volatile:
                    log("QA hygiene cleaned volatile dev artifacts:", ", ".join(cleaned_volatile))

                after_qa_dirty = git_dirty_paths()
                qa_new_paths = sorted(after_qa_dirty - qa_before_dirty)
                prod_edits = [p for p in qa_new_paths if is_production_source_path(p)]

                format_targets = [SPEC_DIR / "05-qa.md"] + [
                    WORKTREE_ROOT / p
                    for p in qa_new_paths
                    if p.endswith((".ts", ".tsx", ".js", ".mjs", ".md", ".json"))
                ]
                format_paths_prettier(format_targets)

                ok_qa, qa_errors = validate_stage("qa")
                if prod_edits:
                    ok_qa = False
                    qa_errors.append(
                        f"QA edited production source code (forbidden): {', '.join(prod_edits)}. Revert them and report FAIL."
                    )

                if ok_qa:
                    break

                record_friction(state, "qa", "contract_error", "; ".join(qa_errors))
                if attempt > MAX_STAGE_RETRIES:
                    state["status"] = "FAILED"
                    state["stages"]["qa"] = "failed"
                    save_state(state)
                    raise RuntimeError(f"QA contract validation failed: {qa_errors}")
                qa_prompt = (
                    "Deterministic validation of QA output failed. Fix ALL errors below:\n"
                    + "\n".join(f"- {e}" for e in qa_errors)
                )

            del qa_agent

            # Determine whether QA touched code/test files outside docs/specs/active/
            qa_code_or_test_changes = [
                p
                for p in sorted(git_dirty_paths() - qa_before_dirty)
                if not p.startswith(rel_spec_dir)
            ]

            if qa_res["verdict"] == "PASS":
                if qa_code_or_test_changes:
                    val_ok, val_tail = run_monorepo_validate()
                else:
                    val_ok, val_tail = run_fast_hygiene_checks()

                if not val_ok:
                    qa_res["verdict"] = "FAIL"
                    qa_res["defects"].append(f"Post-QA deterministic validation failed:\n{val_tail}")

            append_history(
                "qa",
                "qa",
                qa_res["verdict"],
                f"{qa_res['summary']} (tests_added={len(qa_res['tests_added'])}, "
                f"browser={qa_res['browser_checked']}) [{format_tokens_short(qa_delta_total)}]",
            )
            log(f"QA cycle {qa_cycle} verdict:", qa_res["verdict"])

            if qa_res["verdict"] == "PASS":
                qa_passed = True
                state["stages"]["qa"] = "pass"
                save_state(state)
                break

            record_friction(
                state,
                "qa",
                "qa_fail",
                " | ".join(qa_res.get("defects", [])) or "QA FAIL",
            )

            if qa_cycle == MAX_QA_CYCLES:
                state["status"] = "NEEDS_HUMAN_REVIEW"
                state["stages"]["qa"] = "fail"
                save_state(state)
                pr_body_path = generate_pr_body()
                append_history(
                    "qa",
                    "orchestrator",
                    "NEEDS_HUMAN_REVIEW",
                    f"Max QA cycles ({MAX_QA_CYCLES}) reached; generated Draft PR_BODY.md",
                )
                return {
                    "status": "NEEDS_HUMAN_REVIEW",
                    "blocking_stage": "qa",
                    "spec_id": spec_id,
                    "spec_dir": str(SPEC_DIR),
                    "pr_body_path": pr_body_path,
                    "feature_branch": state["feature_branch"],
                    "base_branch": BASE_BRANCH,
                    "defects": qa_res.get("defects", []),
                    "reason": f"QA still FAIL after {MAX_QA_CYCLES} cycles.",
                    "tokens": state["telemetry"]["total"],
                }

            phase(f"2c. Implementer Fix (QA Cycle {qa_cycle})")
            await run_implementer_turn(
                f"Adversarial QA reported defects in {SPEC_DIR / '05-qa.md'}:\n"
                + "\n".join(f"- {d}" for d in qa_res["defects"])
                + f"\nFix all root causes, keep regression tests green, update {SPEC_DIR / '03-impl.md'}, "
                "verify with targeted checks, and finish.",
                telemetry_bucket="impl_qa_fix",
            )

        if not qa_passed:
            raise RuntimeError("QA stage did not reach PASS.")

    if implementer_handle is not None:
        del implementer_handle

    # ------------------------------------------------------------------
    # PHASE 5: Deterministic PR Overview (0 LLM tokens)
    # ------------------------------------------------------------------
    phase("5. Generate PR Overview")
    remove_review_diff_snapshot()
    format_paths_prettier(
        [
            SPEC_DIR / "01-spec.md",
            SPEC_DIR / "02-plan.md",
            SPEC_DIR / "03-impl.md",
            SPEC_DIR / "04-review.md",
            SPEC_DIR / "05-qa.md",
        ]
    )

    state["status"] = "READY_FOR_REVIEW"
    state["current_stage"] = "done"
    save_state(state)

    pr_body_path = generate_pr_body()
    total_usage = state["telemetry"]["total"]
    append_history(
        "pr",
        "factory-pr-summary",
        "READY",
        f"Generated PR_BODY.md for human review [{format_tokens_short(total_usage)}]",
    )
    log(
        "Ticket Factory v2 complete! Status: READY_FOR_REVIEW.",
        format_tokens_short(total_usage),
    )

    return {
        "status": "READY_FOR_REVIEW",
        "spec_id": spec_id,
        "spec_dir": str(SPEC_DIR),
        "pr_body_path": pr_body_path,
        "feature_branch": state["feature_branch"],
        "base_branch": BASE_BRANCH,
        "tokens": total_usage,
        "tokens_by_stage": state["telemetry"]["stages"],
    }


# ---------------------------------------------------------------------------
# Cumulative Budget Wrapper (Never Resets Spend Across Resumes)
# ---------------------------------------------------------------------------

initial_state = read_state()
already_spent = int(initial_state["telemetry"]["total"].get("total_tokens", 0))
remaining_budget = MAX_TOKENS - already_spent

if remaining_budget <= 0:
    msg = (
        f"Cumulative budget already exhausted ({already_spent:,} / {MAX_TOKENS:,} total tokens). "
        f"Resume with max_tokens > {already_spent}."
    )
    initial_state["status"] = "PAUSED_BUDGET"
    save_state(initial_state)
    append_history(initial_state.get("current_stage", "unknown"), "budget-guard", "PAUSED_BUDGET", msg)
    result = {
        "status": "PAUSED_BUDGET",
        "spec_id": initial_state["spec_id"],
        "spec_dir": str(SPEC_DIR),
        "reason": msg,
        "tokens": initial_state["telemetry"]["total"],
    }
else:
    try:
        result = await with_budget(
            run_factory,
            max_tokens=remaining_budget,
            max_agents=MAX_AGENTS,
            max_seconds=MAX_SECONDS,
        )
    except BudgetExceeded as exc:
        remove_review_diff_snapshot()
        st = read_state()
        current_stage = st.get("current_stage", "unknown")
        final_delta = record_stage_tokens(st, current_stage, tokens_used())
        st["status"] = "PAUSED_BUDGET"
        record_friction(
            st,
            current_stage,
            "paused_budget",
            f"{exc} (cumulative={st['telemetry']['total']['total_tokens']:,})",
        )
        append_history(
            current_stage,
            "budget-guard",
            "PAUSED_BUDGET",
            f"{exc} | last_turn {format_tokens_short(final_delta)} | cumulative {format_tokens_short(st['telemetry']['total'])}",
        )
        pr_path = ""
        if st["stages"].get("impl") == "ready":
            try:
                pr_path = generate_pr_body()
            except Exception:
                pr_path = ""
        log("Stopped cleanly by cumulative budget guard:", exc, format_tokens_short(st["telemetry"]["total"]))
        result = {
            "status": "PAUSED_BUDGET",
            "spec_id": st["spec_id"],
            "spec_dir": str(SPEC_DIR),
            "pr_body_path": pr_path,
            "reason": str(exc),
            "tokens": st["telemetry"]["total"],
            "tokens_by_stage": st["telemetry"]["stages"],
        }

print(json.dumps(result, indent=2))
