import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGit } from './lib/git.mjs';
import { extractSections, parseFrontmatter } from './validate-spec-pack.mjs';

const DEFAULT_DAYS = 5;
const MAX_DIGEST_LINES = 220;
const FIX_COMMIT_RE = /^[a-f0-9]+\s+(?:fix|revert|hotfix)[(:!]/i;
const REVIEW_FINDING_PREFIX_RE = /^-\s+`\[(BLOCKER|MAJOR|NIT)\]`\s+/i;
const HISTORY_FRICTION_RE =
  /\|\s*`(FAIL|PAUSED_BUDGET|CONTRACT_ERROR|REQUEST_CHANGES|NEEDS_HUMAN_REVIEW)`\s*\|/i;

function parseDateMs(isoOrNull) {
  if (!isoOrNull) return null;
  const ms = Date.parse(isoOrNull);
  return Number.isNaN(ms) ? null : ms;
}

function resolveTicketTimestampMs(specDir, state) {
  const candidates = [state?.archived_at, state?.updated_at, state?.created_at];
  for (const candidate of candidates) {
    const ms = parseDateMs(candidate);
    if (ms !== null) return ms;
  }
  try {
    return fs.statSync(path.join(specDir, 'state.json')).mtimeMs;
  } catch {
    return 0;
  }
}

function listDirectSubdirs(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);
}

function listCandidateSpecDirs(repoRoot) {
  const specsRoot = path.join(repoRoot, 'docs', 'specs');
  const activeDir = path.join(specsRoot, 'active');
  const activeEntries = listDirectSubdirs(activeDir).map((folderName) => ({
    bucket: 'active',
    folderName,
    dir: path.join(activeDir, folderName),
  }));

  const archiveDir = path.join(specsRoot, 'archive');
  const archiveEntries = listDirectSubdirs(archiveDir)
    .filter((yearName) => !yearName.startsWith('legacy-'))
    .flatMap((yearName) => {
      const yearPath = path.join(archiveDir, yearName);
      return listDirectSubdirs(yearPath).map((folderName) => ({
        bucket: `archive/${yearName}`,
        folderName,
        dir: path.join(yearPath, folderName),
      }));
    });

  return [...activeEntries, ...archiveEntries];
}

function extractReviewFindings(specDir) {
  const reviewPath = path.join(specDir, '04-review.md');
  if (!fs.existsSync(reviewPath)) return [];
  const raw = fs.readFileSync(reviewPath, 'utf8');
  const findings = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = REVIEW_FINDING_PREFIX_RE.exec(trimmed);
    if (match) {
      const text = trimmed.slice(match[0].length).trim();
      if (text) {
        findings.push({
          severity: match[1].toLowerCase(),
          text: text.slice(0, 220),
        });
      }
    }
  }
  return findings;
}

function extractQaDefects(specDir) {
  const qaPath = path.join(specDir, '05-qa.md');
  if (!fs.existsSync(qaPath)) return [];
  const raw = fs.readFileSync(qaPath, 'utf8');
  const { body } = parseFrontmatter(raw);
  const sections = extractSections(body);
  for (const [heading, content] of sections.entries()) {
    if (!heading.startsWith('Defectos Encontrados')) continue;
    return content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2).trim())
      .filter((line) => !/^ninguno\b/i.test(line))
      .map((line) => line.slice(0, 220));
  }
  return [];
}

function extractHistoryFrictions(specDir) {
  const historyPath = path.join(specDir, 'history.log.md');
  if (!fs.existsSync(historyPath)) return [];
  const lines = fs.readFileSync(historyPath, 'utf8').split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    if (HISTORY_FRICTION_RE.test(line)) {
      rows.push(line.trim().slice(0, 240));
    }
  }
  return rows;
}

function summarizeTicket(entry, cutoffMs) {
  const statePath = path.join(entry.dir, 'state.json');
  if (!fs.existsSync(statePath)) return null;

  let state;
  try {
    state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }

  const tsMs = resolveTicketTimestampMs(entry.dir, state);
  if (tsMs < cutoffMs) return null;

  const totalTelemetry = state.telemetry?.total ?? null;
  const totalTokens = Number(totalTelemetry?.total_tokens ?? 0);
  const uncachedTokens =
    Number(totalTelemetry?.input_tokens ?? 0) + Number(totalTelemetry?.output_tokens ?? 0);

  return {
    spec_id: state.spec_id || entry.folderName,
    folder_name: entry.folderName,
    bucket: entry.bucket,
    title: state.title || entry.folderName,
    status: state.status || 'UNKNOWN',
    updated_at: state.updated_at || new Date(tsMs).toISOString(),
    counters: {
      planner_attempts: Number(state.counters?.planner_attempts ?? 0),
      impl_attempts: Number(state.counters?.impl_attempts ?? 0),
      review_cycles: Number(state.counters?.review_cycles ?? 0),
      qa_cycles: Number(state.counters?.qa_cycles ?? 0),
    },
    tokens: {
      total_tokens: totalTokens,
      uncached_tokens: uncachedTokens,
      stages: state.telemetry?.stages ?? {},
    },
    frictions: Array.isArray(state.frictions) ? state.frictions : [],
    review_findings: extractReviewFindings(entry.dir),
    qa_defects: extractQaDefects(entry.dir),
    history_frictions: extractHistoryFrictions(entry.dir),
  };
}

function collectRecentFixCommits(repoRoot, days) {
  try {
    const out = runGit(['log', `--since=${days} days ago`, '--oneline', '-n', '60'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => FIX_COMMIT_RE.test(line));
  } catch {
    return [];
  }
}

function formatTicketTelemetryRow(t) {
  const tok =
    t.tokens.total_tokens > 0 ? `${t.tokens.total_tokens.toLocaleString('en-US')}` : 'N/A';
  const uncached =
    t.tokens.uncached_tokens > 0 ? `${t.tokens.uncached_tokens.toLocaleString('en-US')}` : 'N/A';
  return `| \`${t.spec_id}\` | \`${t.status}\` | R:${t.counters.review_cycles} / QA:${t.counters.qa_cycles} / Impl:${t.counters.impl_attempts} | ${tok} | ${uncached} | ${t.frictions.length + t.qa_defects.length} |`;
}

function appendTicketFrictionDetails(lines, ticket) {
  const hasDetail =
    ticket.frictions.length > 0 ||
    ticket.review_findings.length > 0 ||
    ticket.qa_defects.length > 0 ||
    ticket.history_frictions.length > 0;
  if (!hasDetail) return;

  lines.push(`### ${ticket.spec_id}: ${ticket.title} (\`${ticket.bucket}\`)`);
  for (const fr of ticket.frictions) {
    lines.push(`- [friction/${fr.stage}/${fr.kind}] ${fr.summary}`);
  }
  for (const f of ticket.review_findings) {
    lines.push(`- [review/${f.severity}] ${f.text}`);
  }
  for (const d of ticket.qa_defects) {
    lines.push(`- [qa/defect] ${d}`);
  }
  if (ticket.frictions.length === 0) {
    for (const row of ticket.history_frictions) {
      lines.push(`- [history] ${row}`);
    }
  }
  lines.push('');
}

function buildDigestMarkdown(payload) {
  const lines = [
    `# Batch Learnings Digest (últimos ${payload.window_days} días)`,
    '',
    `- **Generado:** ${payload.generated_at}`,
    `- **Tickets analizados:** ${payload.ticket_count}`,
    `- **Commits \`fix:\` / \`revert:\` recientes:** ${payload.fix_commit_count}`,
    '',
  ];

  if (payload.tickets.length > 0) {
    lines.push(
      '## Telemetría por Ticket',
      '',
      '| Ticket | Estado | Ciclos | Total Tokens | Uncached | Fricciones |',
      '| :--- | :--- | :--- | ---: | ---: | ---: |',
      ...payload.tickets.map(formatTicketTelemetryRow),
      '',
      '## Fricciones, Hallazgos de Review y Defectos QA',
      '',
    );
    for (const ticket of payload.tickets) {
      appendTicketFrictionDetails(lines, ticket);
    }
  } else {
    lines.push('## Tickets', '', '_Sin Spec Packs actualizados en la ventana._', '');
  }

  if (payload.fix_commits.length > 0) {
    lines.push(
      '## Commits `fix:` / `revert:` en la Ventana',
      '',
      ...payload.fix_commits.map((c) => `- \`${c}\``),
      '',
    );
  }

  if (lines.length > MAX_DIGEST_LINES) {
    return [
      ...lines.slice(0, MAX_DIGEST_LINES - 2),
      '',
      `_(Digest truncado a ${MAX_DIGEST_LINES} líneas para acotar contexto.)_`,
    ].join('\n');
  }
  return lines.join('\n');
}

export function collectBatchLearnings(options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const days = Math.max(1, Number(options.days ?? DEFAULT_DAYS));
  const now = options.now instanceof Date ? options.now : new Date();
  const cutoffMs = now.getTime() - days * 24 * 60 * 60 * 1000;

  const tickets = listCandidateSpecDirs(repoRoot)
    .map((entry) => summarizeTicket(entry, cutoffMs))
    .filter(Boolean)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const fixCommits = options.skipGit ? [] : collectRecentFixCommits(repoRoot, days);
  const hasSignal = tickets.length > 0 || fixCommits.length > 0;

  const payload = {
    window_days: days,
    generated_at: now.toISOString(),
    has_signal: hasSignal,
    ticket_count: tickets.length,
    fix_commit_count: fixCommits.length,
    tickets,
    fix_commits: fixCommits,
  };
  payload.digest_markdown = buildDigestMarkdown(payload);
  return payload;
}

function parseCliArgs(argv) {
  const parsed = { days: DEFAULT_DAYS, json: false, out: null, repoRoot: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--days') {
      parsed.days = Number(argv[i + 1] ?? DEFAULT_DAYS);
      i += 1;
    } else if (arg === '--out') {
      parsed.out = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--repo-root') {
      parsed.repoRoot = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--json') {
      parsed.json = true;
    }
  }
  return parsed;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = collectBatchLearnings({
    repoRoot: opts.repoRoot ?? process.cwd(),
    days: opts.days,
  });

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${result.digest_markdown}\n`, 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.digest_markdown);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
