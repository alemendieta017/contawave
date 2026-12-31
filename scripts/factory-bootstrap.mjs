import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGit } from './lib/git.mjs';

function trimDashes(input) {
  let start = 0;
  let end = input.length;
  while (start < end && input[start] === '-') start += 1;
  while (end > start && input[end - 1] === '-') end -= 1;
  return input.slice(start, end);
}

function slugify(value) {
  const normalized = value
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-');
  return trimDashes(normalized).slice(0, 48);
}

function formatSpecId(rawId) {
  const cleaned = rawId
    .trim()
    .toUpperCase()
    .replaceAll(/[^A-Z0-9-]/g, '');
  if (!cleaned) {
    throw new Error('Invalid --id: expected non-empty alphanumeric/hyphen ID (e.g. CW-042).');
  }
  return cleaned;
}

function buildIntakeMarkdown(opts, nowIso) {
  const description = opts.intakeBody?.trim()
    ? opts.intakeBody.trim()
    : `Ticket ${opts.specId}: ${opts.title}`;

  return [
    '---',
    `spec_id: ${opts.specId}`,
    'stage: intake',
    'schema_version: 1',
    'status: ready',
    'author_agent: orchestrator',
    `updated_at: "${nowIso}"`,
    `notion_page_id: "${opts.notionPageId}"`,
    `notion_url: "${opts.notionUrl}"`,
    `priority: ${opts.priority}`,
    '---',
    '',
    `# Intake: ${opts.title}`,
    '',
    '## Descripción Original',
    '',
    description,
    '',
    '## Metadatos del Origen',
    '',
    '- **Fuente:** Notion',
    `- **Ticket ID:** ${opts.specId}`,
    `- **Prioridad:** ${opts.priority}`,
    `- **Notion URL:** ${opts.notionUrl || 'N/A'}`,
    `- **Rama base:** ${opts.baseBranch}`,
    `- **Rama feature:** ${opts.featureBranch}`,
    '',
  ].join('\n');
}

function buildStateJson(opts, nowIso) {
  return {
    schema_version: 1,
    spec_id: opts.specId,
    slug: opts.slug,
    title: opts.title,
    status: 'INTAKE',
    current_stage: 'intake',
    base_branch: opts.baseBranch,
    feature_branch: opts.featureBranch,
    worktree_path: opts.worktreePath,
    notion: {
      page_id: opts.notionPageId,
      url: opts.notionUrl,
      priority: opts.priority,
    },
    pr: {
      number: null,
      url: '',
    },
    counters: {
      planner_attempts: 0,
      impl_attempts: 0,
      review_cycles: 0,
      qa_cycles: 0,
    },
    stages: {
      intake: 'ready',
      spec: 'pending',
      plan: 'pending',
      impl: 'pending',
      review: 'pending',
      qa: 'pending',
    },
    plan_meta: {
      bounded_contexts: [],
      requires_migration: false,
      requires_ui_qa: false,
    },
    telemetry: {
      runs: 0,
      total: {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        total_tokens: 0,
      },
      stages: {},
    },
    frictions: [],
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function buildHistoryLog(opts, nowIso) {
  return [
    `# History Log — ${opts.specId} (${opts.slug})`,
    '',
    '| Timestamp (UTC) | Stage | Agent / Gate | Result | Notes |',
    '| :--- | :--- | :--- | :--- | :--- |',
    `| \`${nowIso}\` | \`intake\` | \`factory-bootstrap\` | \`READY\` | Branch \`${opts.featureBranch}\` initialized from \`${opts.baseBranch}\` |`,
    '',
  ].join('\n');
}

function createWorktree(repoRoot, worktreePath, featureBranch, baseBranch) {
  if (fs.existsSync(worktreePath)) {
    return;
  }
  const branchExists = (() => {
    try {
      runGit(['rev-parse', '--verify', featureBranch], {
        cwd: repoRoot,
        stdio: 'ignore',
      });
      return true;
    } catch {
      return false;
    }
  })();

  const args = branchExists
    ? ['worktree', 'add', worktreePath, featureBranch]
    : ['worktree', 'add', '-b', featureBranch, worktreePath, baseBranch];

  runGit(args, { cwd: repoRoot, stdio: 'pipe' });
}

export function bootstrapSpecPack(rawOptions) {
  const repoRoot = path.resolve(rawOptions.repoRoot ?? process.cwd());
  const specId = formatSpecId(rawOptions.id);
  const slug = slugify(rawOptions.slug || rawOptions.title || specId);
  const title = (rawOptions.title || slug).trim();
  const baseBranch = rawOptions.baseBranch || 'develop';
  const folderName = `${specId}-${slug}`;
  const featureBranch = `feature/${specId}/${slug}`;
  const createWt = rawOptions.noWorktree !== true;

  const worktreePath = createWt
    ? path.resolve(
        rawOptions.worktreeDir ??
          path.join(repoRoot, '..', `contawave-wt-${folderName.toLowerCase()}`),
      )
    : repoRoot;

  if (createWt) {
    createWorktree(repoRoot, worktreePath, featureBranch, baseBranch);
  }

  const specDir = path.join(worktreePath, 'docs', 'specs', 'active', folderName);
  const evidenceDir = path.join(specDir, 'evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });

  const nowIso = new Date().toISOString();
  const intakeBody = rawOptions.intakeFile
    ? fs.readFileSync(path.resolve(rawOptions.intakeFile), 'utf8')
    : (rawOptions.intakeBody ?? '');

  const opts = {
    specId,
    slug,
    title,
    baseBranch,
    featureBranch,
    worktreePath,
    notionPageId: rawOptions.notionPageId ?? '',
    notionUrl: rawOptions.notionUrl ?? '',
    priority: rawOptions.priority ?? 'P2',
    intakeBody,
  };

  fs.writeFileSync(
    path.join(specDir, 'state.json'),
    `${JSON.stringify(buildStateJson(opts, nowIso), null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(path.join(specDir, '00-intake.md'), buildIntakeMarkdown(opts, nowIso), 'utf8');
  fs.writeFileSync(path.join(specDir, 'history.log.md'), buildHistoryLog(opts, nowIso), 'utf8');
  fs.writeFileSync(path.join(evidenceDir, '.gitkeep'), '', 'utf8');

  return {
    spec_id: specId,
    folder_name: folderName,
    spec_dir: specDir,
    worktree_path: worktreePath,
    feature_branch: featureBranch,
    base_branch: baseBranch,
  };
}

function parseCliArgs(argv) {
  const opts = { noWorktree: false };
  const valueFlags = new Map([
    ['--id', 'id'],
    ['--slug', 'slug'],
    ['--title', 'title'],
    ['--base', 'baseBranch'],
    ['--worktree-dir', 'worktreeDir'],
    ['--notion-page-id', 'notionPageId'],
    ['--notion-url', 'notionUrl'],
    ['--priority', 'priority'],
    ['--intake-file', 'intakeFile'],
    ['--repo-root', 'repoRoot'],
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-worktree') {
      opts.noWorktree = true;
    } else if (valueFlags.has(arg)) {
      opts[valueFlags.get(arg)] = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.id || !opts.title) {
    console.error(
      'Usage: node scripts/factory-bootstrap.mjs --id CW-042 --title "Título" [--slug slug] [--base develop] [--notion-page-id ID] [--notion-url URL] [--priority P1] [--intake-file path] [--no-worktree]',
    );
    process.exit(2);
  }
  const result = bootstrapSpecPack(opts);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
