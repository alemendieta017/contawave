"""ContaWave Batch Compounding Learner — Periodic Orchestrator.

Runs outside individual tickets (e.g. every 5 days or on demand).
1. Deterministically collects friction & telemetry digest across recent tickets + git fixes (0 tokens).
2. Exits cleanly at 0 tokens if there are no signals in the window.
3. Invokes a single proposal-only `learner` agent over the compact digest.
4. Enforces strict write isolation (only the target batch report) and formats with Prettier.
"""

import datetime
import json
import os
import subprocess
from pathlib import Path

REPO_ROOT = Path(os.getcwd()).resolve()
WINDOW_DAYS = int(args.get("days", 5))
MAX_TOKENS = int(args.get("max_tokens", 2_500_000))
MAX_SECONDS = int(args.get("max_seconds", 900))
TODAY = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")

RAW_OUT = args.get("out_path") or f"docs/specs/learnings/{TODAY}-batch-learnings.md"
REPORT_PATH = Path(RAW_OUT)
if not REPORT_PATH.is_absolute():
    REPORT_PATH = (REPO_ROOT / REPORT_PATH).resolve()

REL_REPORT_PATH = os.path.relpath(REPORT_PATH, REPO_ROOT).replace("\\", "/")

BATCH_LEARNER_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["READY"]},
        "proposal_count": {"type": "integer", "minimum": 0},
        "recurring_patterns": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": ["status", "proposal_count", "recurring_patterns", "summary"],
}


def run_cmd(cmd: list, timeout: int = 120) -> tuple:
    proc = subprocess.run(
        cmd,
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    return proc.returncode, proc.stdout, proc.stderr


def git_dirty_paths() -> set:
    code, stdout, _ = run_cmd(["git", "status", "--porcelain"], timeout=60)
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


phase("1. Collect Friction & Telemetry Digest")
code, stdout, stderr = run_cmd(
    [
        "node",
        str(REPO_ROOT / "scripts" / "collect-batch-learnings.mjs"),
        "--days",
        str(WINDOW_DAYS),
        "--json",
    ],
    timeout=60,
)
if code != 0:
    raise RuntimeError(f"collect-batch-learnings.mjs failed: {stderr or stdout}")

collected = json.loads(stdout)
log(
    f"Collected {collected['ticket_count']} ticket(s) and "
    f"{collected['fix_commit_count']} fix commit(s) over the last {WINDOW_DAYS} day(s)."
)

if not collected.get("has_signal"):
    log("No signals in window — skipping LLM call (0 tokens).")
    result = {
        "status": "NO_SIGNAL",
        "window_days": WINDOW_DAYS,
        "ticket_count": 0,
        "fix_commit_count": 0,
        "tokens": {"input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0},
    }
    print(json.dumps(result, indent=2))
else:
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    digest_md = collected["digest_markdown"]

    async def run_batch_learner(scope) -> dict:
        phase("2. Batch Learner Analysis (Proposal-Only)")
        before = git_dirty_paths()
        learner = agent(
            f"Repo root: {REPO_ROOT}\n"
            f"Target report path: {REPORT_PATH}\n"
            "PROPOSAL-ONLY: Write ONLY to the target report path. Never edit application code, "
            "ESLint configs, scripts, AGENTS.md, skills, or active/archived specs.",
            schema=BATCH_LEARNER_SCHEMA,
            role=f"Batch Learner ({WINDOW_DAYS}d)",
            type_name="learner",
            model="pro",
        )

        prompt = (
            f"Analyze the pre-collected {WINDOW_DAYS}-day friction & telemetry digest below and write "
            f"a high-signal, proposal-only compounding report to `{REPORT_PATH}`.\n"
            "Rules:\n"
            "- Prioritize recurring issues (seen 2+ times) or single high-severity failures.\n"
            "- Prefer deterministic guardrails (ESLint, check-guardrails.mjs, run.py, tests) over Markdown rules.\n"
            "- Also check whether any stale instructions in AGENTS.md / skills can be pruned.\n"
            "- Do NOT crawl the whole repository; read only minimal target file slices needed to verify a proposal.\n\n"
            "--- PRE-COLLECTED DIGEST ---\n"
            f"{digest_md}\n"
            "--- END DIGEST ---"
        )

        res = None
        for attempt in range(1, 3):
            res = await learner(prompt, BATCH_LEARNER_SCHEMA)
            after = git_dirty_paths()
            bad_writes = [p for p in sorted(after - before) if p != REL_REPORT_PATH]
            exists = REPORT_PATH.exists()
            if exists and not bad_writes:
                break
            if attempt == 2:
                raise RuntimeError(
                    f"Batch learner isolation/output failed (exists={exists}, bad_writes={bad_writes})"
                )
            prompt = (
                f"Fix immediately: report exists={exists}, disallowed edits={bad_writes}. "
                f"Revert any edit outside `{REL_REPORT_PATH}` and ensure `{REPORT_PATH}` is written."
            )

        del learner
        run_cmd(["npx", "prettier", "--write", str(REPORT_PATH)], timeout=60)
        usage = tokens_used(scope)
        log("Batch Learner complete:", res["summary"], "tokens:", usage.get("total_tokens"))
        return {
            "status": "READY",
            "window_days": WINDOW_DAYS,
            "ticket_count": collected["ticket_count"],
            "fix_commit_count": collected["fix_commit_count"],
            "report_path": str(REPORT_PATH),
            "proposal_count": res["proposal_count"],
            "recurring_patterns": res["recurring_patterns"],
            "summary": res["summary"],
            "tokens": usage,
        }

    try:
        result = await with_budget(
            run_batch_learner,
            max_tokens=MAX_TOKENS,
            max_agents=2,
            max_seconds=MAX_SECONDS,
        )
    except BudgetExceeded as exc:
        result = {
            "status": "PAUSED_BUDGET",
            "window_days": WINDOW_DAYS,
            "report_path": str(REPORT_PATH),
            "reason": str(exc),
            "tokens": tokens_used(),
        }

    print(json.dumps(result, indent=2))
