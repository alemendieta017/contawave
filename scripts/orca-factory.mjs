import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPrBody } from './factory-pr-summary.mjs';
import { runGit } from './lib/git.mjs';
import { parseFrontmatter, validateSpecPack } from './validate-spec-pack.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(SCRIPT_DIR, '..');
const CONFIG_RELATIVE_PATH = path.join(
  '.agents',
  'skills',
  'ticket-factory-orca',
  'references',
  'config.json',
);
const DEFAULT_LIMITS = {
  max_review_cycles: 2,
  max_qa_cycles: 2,
};
const ORCA_ROLES = ['planner', 'implementer', 'reviewer', 'qa'];
const COMMIT_STAGES = ['plan', 'impl', 'review', 'qa'];
const ACTIVE_STATUSES = new Set(['PLANNING', 'IMPLEMENTING', 'FIXING', 'REVIEWING', 'QA']);
const TERMINAL_STATUSES = new Set(['READY_FOR_REVIEW', 'NEEDS_HUMAN_REVIEW']);
const EMPTY_USAGE = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_tokens: 0,
  total_tokens: 0,
};

function utcNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed > 0) return parsed;
  return fallback;
}

function loadHarnessLimits(repoRoot = REPOSITORY_ROOT) {
  const configPath = path.join(repoRoot, CONFIG_RELATIVE_PATH);
  if (!fs.existsSync(configPath)) return { ...DEFAULT_LIMITS };
  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      max_review_cycles: positiveInteger(
        config.max_review_cycles,
        DEFAULT_LIMITS.max_review_cycles,
      ),
      max_qa_cycles: positiveInteger(config.max_qa_cycles, DEFAULT_LIMITS.max_qa_cycles),
    };
  } catch {
    return { ...DEFAULT_LIMITS };
  }
}

function defaultOrcaState() {
  return {
    run_id: '',
    worktree_selector: '',
    workers: {
      planner: [],
      implementer: [],
      reviewer: [],
      qa: [],
    },
    current: {
      role: '',
      task_id: '',
      dispatch_id: '',
    },
    commits: {
      plan: '',
      impl: '',
      review: '',
      qa: '',
    },
  };
}

function uniqueStrings(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((value) => typeof value === 'string' && value.trim()))];
}

function normalizeCounters(state) {
  if (!state.counters || typeof state.counters !== 'object') state.counters = {};
  for (const key of ['planner_attempts', 'impl_attempts', 'review_cycles', 'qa_cycles']) {
    state.counters[key] = Number(state.counters[key] ?? 0);
  }
}

function normalizeStages(state) {
  if (!state.stages || typeof state.stages !== 'object') state.stages = {};
  for (const key of ['intake', 'spec', 'plan', 'impl', 'review', 'qa']) {
    if (!state.stages[key]) state.stages[key] = key === 'intake' ? 'ready' : 'pending';
  }
}

function normalizePlanMeta(state) {
  if (!state.plan_meta || typeof state.plan_meta !== 'object') state.plan_meta = {};
  if (!Array.isArray(state.plan_meta.bounded_contexts)) state.plan_meta.bounded_contexts = [];
  state.plan_meta.requires_migration = Boolean(state.plan_meta.requires_migration);
  state.plan_meta.requires_ui_qa = Boolean(state.plan_meta.requires_ui_qa);
}

function normalizeTelemetry(state) {
  if (!state.telemetry || typeof state.telemetry !== 'object') state.telemetry = {};
  state.telemetry.runs = Number(state.telemetry.runs ?? 0);
  if (!state.telemetry.total || typeof state.telemetry.total !== 'object') {
    state.telemetry.total = { ...EMPTY_USAGE };
  }
  for (const key of Object.keys(EMPTY_USAGE)) {
    state.telemetry.total[key] = Number(state.telemetry.total[key] ?? 0);
  }
  if (!state.telemetry.stages || typeof state.telemetry.stages !== 'object') {
    state.telemetry.stages = {};
  }
}

function optionalString(value) {
  return typeof value === 'string' ? value : '';
}

function normalizeOrca(state) {
  const orca = state.orca && typeof state.orca === 'object' ? state.orca : defaultOrcaState();
  const workers = orca.workers && typeof orca.workers === 'object' ? orca.workers : {};
  const defaults = defaultOrcaState();
  state.orca = {
    run_id: optionalString(orca.run_id),
    worktree_selector: optionalString(orca.worktree_selector),
    workers: {
      planner: uniqueStrings(workers.planner),
      implementer: uniqueStrings(workers.implementer),
      reviewer: uniqueStrings(workers.reviewer),
      qa: uniqueStrings(workers.qa),
    },
    current: {
      role: optionalString(orca.current?.role),
      task_id: optionalString(orca.current?.task_id),
      dispatch_id: optionalString(orca.current?.dispatch_id),
    },
    commits: {
      plan: optionalString(orca.commits?.plan ?? defaults.commits.plan),
      impl: optionalString(orca.commits?.impl ?? defaults.commits.impl),
      review: optionalString(orca.commits?.review ?? defaults.commits.review),
      qa: optionalString(orca.commits?.qa ?? defaults.commits.qa),
    },
  };
}

export function ensureStateDefaults(state, limits = DEFAULT_LIMITS) {
  normalizeCounters(state);
  normalizeStages(state);
  normalizePlanMeta(state);
  normalizeTelemetry(state);
  if (!Array.isArray(state.frictions)) state.frictions = [];
  state.limits = {
    max_review_cycles: positiveInteger(
      state.limits?.max_review_cycles,
      positiveInteger(limits.max_review_cycles, DEFAULT_LIMITS.max_review_cycles),
    ),
    max_qa_cycles: positiveInteger(
      state.limits?.max_qa_cycles,
      positiveInteger(limits.max_qa_cycles, DEFAULT_LIMITS.max_qa_cycles),
    ),
  };
  normalizeOrca(state);
  return state;
}

function resolveSpecDir(specDir) {
  return path.resolve(specDir);
}

function readState(specDir, limits = loadHarnessLimits()) {
  const statePath = path.join(resolveSpecDir(specDir), 'state.json');
  if (!fs.existsSync(statePath)) {
    throw new Error(`Missing state.json in ${resolveSpecDir(specDir)}`);
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  return ensureStateDefaults(state, limits);
}

function saveState(specDir, state) {
  state.updated_at = utcNow();
  fs.writeFileSync(
    path.join(resolveSpecDir(specDir), 'state.json'),
    `${JSON.stringify(state, null, 2)}\n`,
    'utf8',
  );
}

function safeHistoryNote(value) {
  return String(value ?? '')
    .replaceAll('\n', ' ')
    .replaceAll('|', '\\|')
    .slice(0, 320);
}

function appendHistory(specDir, stage, actor, result, notes) {
  const historyPath = path.join(resolveSpecDir(specDir), 'history.log.md');
  if (!fs.existsSync(historyPath)) {
    fs.writeFileSync(
      historyPath,
      '# History Log\n\n| Timestamp (UTC) | Stage | Agent / Gate | Result | Notes |\n| :--- | :--- | :--- | :--- | :--- |\n',
      'utf8',
    );
  }
  const row = `| \`${utcNow()}\` | \`${stage}\` | \`${actor}\` | \`${result}\` | ${safeHistoryNote(notes)} |\n`;
  fs.appendFileSync(historyPath, row, 'utf8');
}

function recordFriction(state, stage, kind, summary) {
  state.frictions.push({
    timestamp: utcNow(),
    stage,
    kind,
    summary: String(summary ?? '')
      .replaceAll('\n', ' ')
      .slice(0, 400),
  });
}

function readArtifactStatus(specDir, fileName) {
  const artifactPath = path.join(resolveSpecDir(specDir), fileName);
  if (!fs.existsSync(artifactPath)) return '';
  const { frontmatter } = parseFrontmatter(fs.readFileSync(artifactPath, 'utf8'));
  return frontmatter?.status ?? '';
}

function inferRequiresUiQa(specDir) {
  const planPath = path.join(resolveSpecDir(specDir), '02-plan.md');
  if (!fs.existsSync(planPath)) return false;
  const plan = fs.readFileSync(planPath, 'utf8').toLowerCase();
  return plan.includes('frontend/src/') || plan.includes('playwright');
}

function parseGitStatus(stdout) {
  const paths = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (line.length < 4) continue;
    let rawPath = line.slice(3).trim();
    if (rawPath.includes(' -> ')) {
      rawPath = rawPath.split(' -> ').at(-1).trim();
    }
    while (rawPath.startsWith('"')) rawPath = rawPath.slice(1);
    while (rawPath.endsWith('"')) rawPath = rawPath.slice(0, -1);
    paths.push(rawPath);
  }
  return paths;
}

function readDirtyPaths(worktreeRoot) {
  try {
    const stdout = runGit(['status', '--porcelain', '--untracked-files=all'], {
      cwd: worktreeRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return parseGitStatus(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to inspect git status in ${worktreeRoot}: ${message}`, {
      cause: error,
    });
  }
}

function resolveDirtyPaths(state, options) {
  if (typeof options.gitStatus === 'function') {
    return { paths: options.gitStatus(state.worktree_path), error: '' };
  }
  try {
    return { paths: readDirtyPaths(state.worktree_path), error: '' };
  } catch (error) {
    return { paths: [], error: error instanceof Error ? error.message : String(error) };
  }
}

function pathsOutsideSpecPack(dirtyPaths, specDir, worktreeRoot) {
  const specRel = toPosix(path.relative(worktreeRoot, resolveSpecDir(specDir)));
  return dirtyPaths
    .map(toPosix)
    .filter((dirtyPath) => dirtyPath !== specRel && !dirtyPath.startsWith(`${specRel}/`));
}

function isProductionSourcePath(relativePath) {
  const normalized = toPosix(relativePath);
  if (normalized.startsWith('shared/src/') || normalized.startsWith('backend/src/')) return true;
  return normalized.startsWith('frontend/src/') && !normalized.startsWith('frontend/src/tests/');
}

function tailOutput(stdout = '', stderr = '') {
  return `${stdout}\n${stderr}`.trim().split(/\r?\n/).slice(-60).join('\n');
}

function defaultCommandRunner(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    timeout: options.timeout,
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.error) {
    return {
      status: 1,
      stdout: result.stdout ?? '',
      stderr: `${result.stderr ?? ''}\n${result.error.message}`.trim(),
    };
  }
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runNpmScript(commandRunner, script, cwd, timeout) {
  return commandRunner('npm', ['run', script], { cwd, timeout });
}

function deriveNextAction(state) {
  const status = state.status;
  if (status === 'INTAKE') {
    return { action: 'run_planner', reason: 'Spec Pack initialized; planning has not started.' };
  }
  if (status === 'NEEDS_CLARIFICATION') {
    return {
      action: 'ask_user',
      reason: 'Planner blocked on clarification questions in 01-spec.md.',
    };
  }
  if (ACTIVE_STATUSES.has(status)) {
    return {
      action: 'wait_or_reconcile',
      reason: 'A worker is active or its report has not been gated yet.',
    };
  }
  if (status === 'PLAN_READY') {
    return { action: 'run_implementer', reason: 'Spec and plan passed deterministic gates.' };
  }
  if (status === 'IMPL_READY') {
    if (state.stages.review === 'approved') {
      return { action: 'run_qa', reason: 'Implementation validated after QA fix; ready for QA.' };
    }
    return { action: 'run_reviewer', reason: 'Implementation passed validate; ready for review.' };
  }
  if (status === 'REVIEW_APPROVED') {
    return { action: 'run_qa', reason: 'Code review approved both axes.' };
  }
  if (status === 'FIX_REQUESTED') {
    return {
      action: 'send_implementer_fix',
      reason: 'Review or QA requested changes; send findings to the implementer.',
    };
  }
  if (status === 'QA_PASSED') {
    return { action: 'finalize', reason: 'Review and QA passed; generate PR overview.' };
  }
  if (status === 'QA_VALIDATE_FAILED') {
    return {
      action: 'send_qa_fix',
      reason: 'QA artifact passed, but deterministic npm run validate failed.',
    };
  }
  if (status === 'NEEDS_HUMAN_REVIEW') {
    return {
      action: 'human_decision',
      reason: 'Bounded review/QA cycles exhausted; open Draft PR or request guidance.',
    };
  }
  if (status === 'READY_FOR_REVIEW') {
    return { action: 'open_pr', reason: 'Spec Pack finalized; commit, push, and open PR.' };
  }
  if (status === 'FAILED') {
    return { action: 'failed', reason: 'Pipeline marked FAILED; inspect state and history.' };
  }
  return { action: 'inspect', reason: `Unknown status "${status}".` };
}

function failContractGate(specDir, state, stage, errors, options = {}) {
  const actor = options.actor ?? 'orca-factory';
  recordFriction(state, stage, options.kind ?? 'contract_error', errors.join('; '));
  appendHistory(specDir, stage, actor, 'CONTRACT_ERROR', errors.join('; '));
  saveState(specDir, state);
  return {
    ok: false,
    stage,
    outcome: 'contract_error',
    errors,
    next_action: deriveNextAction(state).action,
  };
}

function gatePlan(specDir, state, options) {
  const errors = [...validateSpecPack(specDir, { stage: 'spec' }).errors];
  const dirty = resolveDirtyPaths(state, options);
  if (dirty.error) errors.push(dirty.error);
  if (!dirty.error) {
    const outside = pathsOutsideSpecPack(dirty.paths, specDir, state.worktree_path);
    if (outside.length > 0) {
      errors.push(`Planner modified files outside Spec Pack: ${outside.join(', ')}`);
    }
  }
  if (errors.length > 0)
    return failContractGate(specDir, state, 'plan', errors, { actor: 'planner' });

  if (readArtifactStatus(specDir, '01-spec.md') === 'needs_clarification') {
    state.stages.spec = 'needs_clarification';
    state.stages.plan = 'pending';
    state.status = 'NEEDS_CLARIFICATION';
    state.current_stage = 'plan';
    appendHistory(
      specDir,
      'plan',
      'orca-factory',
      'NEEDS_CLARIFICATION',
      'Planner blocked on questions listed in 01-spec.md',
    );
    saveState(specDir, state);
    return {
      ok: true,
      stage: 'plan',
      outcome: 'needs_clarification',
      errors: [],
      next_action: 'ask_user',
    };
  }

  const planErrors = validateSpecPack(specDir, { stage: 'plan' }).errors;
  if (planErrors.length > 0) {
    return failContractGate(specDir, state, 'plan', planErrors, { actor: 'planner' });
  }

  state.stages.spec = 'ready';
  state.stages.plan = 'ready';
  state.plan_meta.requires_ui_qa = inferRequiresUiQa(specDir);
  state.status = 'PLAN_READY';
  state.current_stage = 'plan';
  appendHistory(
    specDir,
    'plan',
    'orca-factory',
    'READY',
    `Spec + plan valid (requires_ui_qa=${state.plan_meta.requires_ui_qa})`,
  );
  saveState(specDir, state);
  return {
    ok: true,
    stage: 'plan',
    outcome: 'ready',
    errors: [],
    next_action: deriveNextAction(state).action,
  };
}

function gateImpl(specDir, state, options) {
  const runner = options.commandRunner ?? defaultCommandRunner;
  const errors = [];
  const commandResults = [];
  const formatResult = runNpmScript(runner, 'format', state.worktree_path, 180_000);
  commandResults.push({ script: 'format', status: formatResult.status });
  if (formatResult.status !== 0) {
    errors.push(
      `npm run format failed (tail):\n${tailOutput(formatResult.stdout, formatResult.stderr)}`,
    );
  }

  const specErrors = validateSpecPack(specDir, { stage: 'impl' }).errors;
  errors.push(...specErrors);

  const validateResult = runNpmScript(runner, 'validate', state.worktree_path, 1_200_000);
  commandResults.push({ script: 'validate', status: validateResult.status });
  if (validateResult.status !== 0) {
    errors.push(
      `npm run validate failed (tail):\n${tailOutput(validateResult.stdout, validateResult.stderr)}`,
    );
  }

  if (errors.length > 0) {
    const result = failContractGate(specDir, state, 'impl', errors, {
      actor: 'implementer+validate',
      kind: 'validate_fail',
    });
    return { ...result, command_results: commandResults };
  }

  state.stages.impl = 'ready';
  state.status = 'IMPL_READY';
  state.current_stage = 'impl';
  appendHistory(
    specDir,
    'impl',
    'implementer+validate',
    'PASS',
    'Deterministic format + validate gate passed',
  );
  saveState(specDir, state);
  return {
    ok: true,
    stage: 'impl',
    outcome: 'ready',
    errors: [],
    command_results: commandResults,
    next_action: deriveNextAction(state).action,
  };
}

function gateReview(specDir, state, options) {
  const errors = [...validateSpecPack(specDir, { stage: 'review' }).errors];
  const dirty = resolveDirtyPaths(state, options);
  if (dirty.error) errors.push(dirty.error);
  if (!dirty.error) {
    const outside = pathsOutsideSpecPack(dirty.paths, specDir, state.worktree_path);
    if (outside.length > 0) {
      errors.push(`Reviewer modified files outside Spec Pack: ${outside.join(', ')}`);
    }
  }
  if (state.stages.impl !== 'ready') {
    errors.push('Review gate requires stages.impl === "ready".');
  }
  if (errors.length > 0) {
    return failContractGate(specDir, state, 'review', errors, { actor: 'orca-factory' });
  }

  const verdict = readArtifactStatus(specDir, '04-review.md');
  const cycle = state.counters.review_cycles;
  if (verdict === 'approved') {
    state.stages.review = 'approved';
    state.status = 'REVIEW_APPROVED';
    state.current_stage = 'qa';
    appendHistory(
      specDir,
      'review',
      'code-reviewer',
      'APPROVE',
      `Review cycle ${cycle} approved both axes`,
    );
    saveState(specDir, state);
    return {
      ok: true,
      stage: 'review',
      outcome: 'approved',
      errors: [],
      next_action: deriveNextAction(state).action,
    };
  }

  state.stages.review = 'changes_requested';
  recordFriction(state, 'review', 'request_changes', `Review cycle ${cycle} requested changes`);
  const maxCycles = state.limits.max_review_cycles;
  if (cycle >= maxCycles) {
    state.status = 'NEEDS_HUMAN_REVIEW';
    state.current_stage = 'review';
    appendHistory(
      specDir,
      'review',
      'orca-factory',
      'NEEDS_HUMAN_REVIEW',
      `Max review cycles (${maxCycles}) reached`,
    );
  } else {
    state.status = 'FIX_REQUESTED';
    state.current_stage = 'review';
    appendHistory(
      specDir,
      'review',
      'code-reviewer',
      'REQUEST_CHANGES',
      `Review cycle ${cycle} requested changes`,
    );
  }
  saveState(specDir, state);
  return {
    ok: true,
    stage: 'review',
    outcome: 'changes_requested',
    errors: [],
    next_action: deriveNextAction(state).action,
  };
}

function gateQa(specDir, state, options) {
  const runner = options.commandRunner ?? defaultCommandRunner;
  const errors = [...validateSpecPack(specDir, { stage: 'qa' }).errors];
  const dirty = resolveDirtyPaths(state, options);
  if (dirty.error) errors.push(dirty.error);
  if (!dirty.error) {
    const productionEdits = dirty.paths.map(toPosix).filter(isProductionSourcePath);
    if (productionEdits.length > 0) {
      errors.push(`QA modified production source code: ${productionEdits.join(', ')}`);
    }
  }
  if (state.stages.review !== 'approved') {
    errors.push('QA gate requires stages.review === "approved".');
  }
  if (errors.length > 0) {
    return failContractGate(specDir, state, 'qa', errors, { actor: 'orca-factory' });
  }

  const cycle = state.counters.qa_cycles;
  const verdict = readArtifactStatus(specDir, '05-qa.md');
  if (verdict === 'fail') {
    state.stages.qa = 'fail';
    recordFriction(state, 'qa', 'qa_fail', `QA cycle ${cycle} failed`);
    const maxCycles = state.limits.max_qa_cycles;
    if (cycle >= maxCycles) {
      state.status = 'NEEDS_HUMAN_REVIEW';
      state.current_stage = 'qa';
      appendHistory(
        specDir,
        'qa',
        'orca-factory',
        'NEEDS_HUMAN_REVIEW',
        `Max QA cycles (${maxCycles}) reached`,
      );
    } else {
      state.status = 'FIX_REQUESTED';
      state.current_stage = 'qa';
      appendHistory(specDir, 'qa', 'qa', 'FAIL', `QA cycle ${cycle} failed`);
    }
    saveState(specDir, state);
    return {
      ok: true,
      stage: 'qa',
      outcome: 'failed',
      errors: [],
      next_action: deriveNextAction(state).action,
    };
  }

  const validateResult = runNpmScript(runner, 'validate', state.worktree_path, 1_200_000);
  if (validateResult.status !== 0) {
    const validationErrors = [
      `npm run validate failed after QA (tail):\n${tailOutput(validateResult.stdout, validateResult.stderr)}`,
    ];
    state.status = 'QA_VALIDATE_FAILED';
    state.current_stage = 'qa';
    recordFriction(state, 'qa', 'validate_fail', validationErrors.join('; '));
    appendHistory(specDir, 'qa', 'qa+validate', 'FAIL', validationErrors.join('; '));
    saveState(specDir, state);
    return {
      ok: false,
      stage: 'qa',
      outcome: 'validate_failed',
      errors: validationErrors,
      next_action: deriveNextAction(state).action,
    };
  }

  state.stages.qa = 'pass';
  state.status = 'QA_PASSED';
  state.current_stage = 'qa';
  appendHistory(
    specDir,
    'qa',
    'qa+validate',
    'PASS',
    `QA cycle ${cycle} passed and validate succeeded`,
  );
  saveState(specDir, state);
  return {
    ok: true,
    stage: 'qa',
    outcome: 'passed',
    errors: [],
    next_action: deriveNextAction(state).action,
  };
}

export function gateSpecPack(specDir, options = {}) {
  const resolvedDir = resolveSpecDir(specDir);
  const state = readState(resolvedDir);
  if (options.stage === 'plan') return gatePlan(resolvedDir, state, options);
  if (options.stage === 'impl') {
    if (state.stages.spec !== 'ready' || state.stages.plan !== 'ready') {
      return failContractGate(resolvedDir, state, 'impl', [
        'Implementation gate requires stages.spec and stages.plan to be "ready".',
      ]);
    }
    return gateImpl(resolvedDir, state, options);
  }
  if (options.stage === 'review') return gateReview(resolvedDir, state, options);
  if (options.stage === 'qa') return gateQa(resolvedDir, state, options);
  throw new Error(`Unknown gate stage "${options.stage ?? ''}". Use plan, impl, review, or qa.`);
}

function startPlanStage(state) {
  if (state.status === 'PLAN_READY') {
    throw new Error('Spec and plan are already valid; use status to continue.');
  }
  state.counters.planner_attempts += 1;
  state.stages.spec = 'in_progress';
  state.stages.plan = 'in_progress';
  state.status = 'PLANNING';
  state.current_stage = 'plan';
  return state.counters.planner_attempts;
}

function startImplStage(state, options) {
  if (state.stages.spec !== 'ready' || state.stages.plan !== 'ready') {
    throw new Error('Cannot begin implementation before spec and plan gates pass.');
  }
  const allowedStatuses =
    options.mode === 'fix' ? ['PLAN_READY', 'FIX_REQUESTED', 'QA_VALIDATE_FAILED'] : ['PLAN_READY'];
  if (!allowedStatuses.includes(state.status)) {
    throw new Error(`Cannot begin implementation from status ${state.status}.`);
  }
  state.counters.impl_attempts += 1;
  state.stages.impl = 'in_progress';
  state.status = options.mode === 'fix' ? 'FIXING' : 'IMPLEMENTING';
  state.current_stage = 'impl';
  return state.counters.impl_attempts;
}

function startReviewStage(state) {
  if (state.stages.impl !== 'ready') {
    throw new Error('Cannot begin review before implementation gate passes.');
  }
  if (state.status !== 'IMPL_READY') {
    throw new Error(`Cannot begin review from status ${state.status}.`);
  }
  if (state.counters.review_cycles >= state.limits.max_review_cycles) {
    throw new Error(`Max review cycles reached (${state.limits.max_review_cycles}).`);
  }
  state.counters.review_cycles += 1;
  state.stages.review = 'in_progress';
  state.status = 'REVIEWING';
  state.current_stage = 'review';
  return state.counters.review_cycles;
}

function startQaStage(state) {
  if (state.stages.review !== 'approved') {
    throw new Error('Cannot begin QA before review approval.');
  }
  if (!['REVIEW_APPROVED', 'IMPL_READY'].includes(state.status)) {
    throw new Error(`Cannot begin QA from status ${state.status}.`);
  }
  if (state.counters.qa_cycles >= state.limits.max_qa_cycles) {
    throw new Error(`Max QA cycles reached (${state.limits.max_qa_cycles}).`);
  }
  state.counters.qa_cycles += 1;
  state.stages.qa = 'in_progress';
  state.status = 'QA';
  state.current_stage = 'qa';
  return state.counters.qa_cycles;
}

const STAGE_STARTERS = {
  plan: startPlanStage,
  impl: startImplStage,
  review: startReviewStage,
  qa: startQaStage,
};

export function beginStage(specDir, stage, options = {}) {
  const resolvedDir = resolveSpecDir(specDir);
  const state = readState(resolvedDir);

  if (TERMINAL_STATUSES.has(state.status)) {
    throw new Error(`Cannot begin "${stage}" from terminal status ${state.status}.`);
  }
  const starter = STAGE_STARTERS[stage];
  if (!starter) {
    throw new Error(`Unknown stage "${stage}". Use plan, impl, review, or qa.`);
  }
  const cycle = starter(state, options);
  appendHistory(resolvedDir, stage, 'orca-factory', 'BEGIN', `Attempt/cycle ${cycle}`);
  saveState(resolvedDir, state);
  return {
    ok: true,
    spec_id: state.spec_id,
    stage,
    cycle,
    status: state.status,
    counters: state.counters,
    limits: state.limits,
    next_action: deriveNextAction(state).action,
  };
}

function bindWorkerRole(orca, options) {
  if (!ORCA_ROLES.includes(options.role)) {
    throw new Error(`Unknown Orca role "${options.role}".`);
  }
  if (!options.dispatchId) {
    throw new Error('Binding a worker role requires a dispatch ID.');
  }
  const dispatchId = String(options.dispatchId).trim();
  const roleDispatches = orca.workers[options.role];
  if (!roleDispatches.includes(dispatchId)) roleDispatches.push(dispatchId);
  orca.current = {
    role: options.role,
    task_id: String(options.taskId ?? '').trim(),
    dispatch_id: dispatchId,
  };
}

function bindCommit(orca, options) {
  if (!COMMIT_STAGES.includes(options.commitStage) || !options.commitSha) {
    throw new Error('Commit binding requires stage (plan|impl|review|qa) and sha.');
  }
  if (!/^[0-9a-f]{7,40}$/i.test(options.commitSha)) {
    throw new Error(`Invalid commit SHA "${options.commitSha}".`);
  }
  orca.commits[options.commitStage] = options.commitSha;
}

export function bindOrca(specDir, options = {}) {
  const resolvedDir = resolveSpecDir(specDir);
  const state = readState(resolvedDir);
  const orca = state.orca;

  if (typeof options.runId === 'string' && options.runId.trim()) {
    orca.run_id = options.runId.trim();
  }
  if (typeof options.worktreeSelector === 'string' && options.worktreeSelector.trim()) {
    orca.worktree_selector = options.worktreeSelector.trim();
  }
  if (options.role) bindWorkerRole(orca, options);
  if (options.commitStage || options.commitSha) bindCommit(orca, options);

  saveState(resolvedDir, state);
  return { ok: true, spec_id: state.spec_id, orca };
}

export function finalizeSpecPack(specDir, options = {}) {
  const resolvedDir = resolveSpecDir(specDir);
  const state = readState(resolvedDir);
  if (state.stages.review !== 'approved' || state.stages.qa !== 'pass') {
    return {
      ok: false,
      outcome: 'precondition_failed',
      errors: ['Finalize requires approved review and passing QA.'],
      next_action: deriveNextAction(state).action,
    };
  }
  if (!['QA_PASSED', 'READY_FOR_REVIEW'].includes(state.status)) {
    return {
      ok: false,
      outcome: 'precondition_failed',
      errors: [`Cannot finalize from status ${state.status}.`],
      next_action: deriveNextAction(state).action,
    };
  }

  const runner = options.commandRunner ?? defaultCommandRunner;
  const errors = [...validateSpecPack(resolvedDir).errors];
  const validateResult = runNpmScript(runner, 'validate', state.worktree_path, 1_200_000);
  if (validateResult.status !== 0) {
    errors.push(
      `npm run validate failed during finalize (tail):\n${tailOutput(validateResult.stdout, validateResult.stderr)}`,
    );
  }
  if (errors.length > 0) {
    recordFriction(state, 'pr', 'finalize_fail', errors.join('; '));
    appendHistory(resolvedDir, 'pr', 'orca-factory', 'FAIL', errors.join('; '));
    saveState(resolvedDir, state);
    return {
      ok: false,
      outcome: 'finalize_failed',
      errors,
      next_action: deriveNextAction(state).action,
    };
  }

  const previousStatus = state.status;
  state.status = 'READY_FOR_REVIEW';
  state.current_stage = 'done';
  saveState(resolvedDir, state);
  try {
    const pr = buildPrBody(resolvedDir, { repoRoot: state.worktree_path });
    appendHistory(
      resolvedDir,
      'pr',
      'factory-pr-summary',
      'READY',
      'Generated PR_BODY.md for human review',
    );
    saveState(resolvedDir, state);
    return {
      ok: true,
      status: 'READY_FOR_REVIEW',
      pr_body_path: pr.outputPath,
      next_action: 'open_pr',
    };
  } catch (error) {
    state.status = previousStatus;
    state.current_stage = 'qa';
    const message = error instanceof Error ? error.message : String(error);
    recordFriction(state, 'pr', 'pr_body_fail', message);
    appendHistory(resolvedDir, 'pr', 'factory-pr-summary', 'FAIL', message);
    saveState(resolvedDir, state);
    return {
      ok: false,
      outcome: 'pr_body_failed',
      errors: [`Failed to generate PR_BODY.md: ${message}`],
      next_action: deriveNextAction(state).action,
    };
  }
}

export function getStatus(specDir) {
  const resolvedDir = resolveSpecDir(specDir);
  const state = readState(resolvedDir);
  const next = deriveNextAction(state);
  return {
    ok: true,
    spec_id: state.spec_id,
    title: state.title,
    status: state.status,
    current_stage: state.current_stage,
    next_action: next.action,
    reason: next.reason,
    stages: state.stages,
    counters: state.counters,
    limits: state.limits,
    plan_meta: state.plan_meta,
    orca: state.orca,
  };
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  let specDir = null;
  const flags = {};
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg.startsWith('--')) {
      const value = rest[index + 1];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      flags[arg.slice(2)] = value;
      index += 1;
    } else if (!specDir) {
      specDir = arg;
    }
  }
  return { command, specDir, flags };
}

function runBindCommand(specDir, flags) {
  const commitParts = flags.commit ? flags.commit.split('=') : [];
  return bindOrca(specDir, {
    runId: flags.run,
    worktreeSelector: flags.worktree,
    role: flags.role,
    taskId: flags.task,
    dispatchId: flags.dispatch,
    commitStage: flags.commit ? commitParts[0] : undefined,
    commitSha: flags.commit ? commitParts[1] : undefined,
  });
}

function executeCliCommand(command, specDir, flags) {
  switch (command) {
    case 'status':
      return getStatus(specDir);
    case 'begin':
      return beginStage(specDir, flags.stage, { mode: flags.mode });
    case 'gate':
      return gateSpecPack(specDir, { stage: flags.stage });
    case 'bind':
      return runBindCommand(specDir, flags);
    case 'finalize':
      return finalizeSpecPack(specDir);
    default:
      throw new Error(`Unknown command "${command}".`);
  }
}

function runCli() {
  try {
    const { command, specDir, flags } = parseCliArgs(process.argv.slice(2));
    if (!command || !specDir) {
      console.error(
        'Usage: node scripts/orca-factory.mjs <status|begin|gate|bind|finalize> <spec-pack-dir> [options]',
      );
      process.exit(2);
    }
    const result = executeCliCommand(command, specDir, flags);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    console.error(
      JSON.stringify(
        { ok: false, error: error instanceof Error ? error.message : String(error) },
        null,
        2,
      ),
    );
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
