import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const DESTRUCTIVE_DB_RE = /\b(db:reset|db:drop|drop\s+database|truncate\s+table)\b/i;
const FORCE_PUSH_PROTECTED_RE = /\bgit\s+push\b.*(--force|-f)\b.*\b(main|master|develop)\b/i;
const ARCHIVE_PATH_RE = /(?:^|[/\\])docs[/\\]specs[/\\]archive[/\\]/;
const ARCHIVE_INDEX_RE = /(?:^|[/\\])docs[/\\]specs[/\\]archive[/\\]INDEX\.md$/;

export function evaluatePreToolUse(payload) {
  const toolName = payload?.toolCall?.name ?? '';
  const args = payload?.toolCall?.args ?? {};

  if (toolName === 'write_file' || toolName === 'edit_file') {
    const targetPath = String(args.Path ?? args.path ?? '');
    if (ARCHIVE_PATH_RE.test(targetPath) && !ARCHIVE_INDEX_RE.test(targetPath)) {
      return {
        decision: 'deny',
        reason:
          'docs/specs/archive/ is a frozen historical archive. Do not edit archived specs; write active work under docs/specs/active/ or update living docs under docs/architecture/.',
      };
    }
  }

  if (toolName === 'run_command') {
    const cmd = String(args.CommandLine ?? args.command ?? '');
    if (DESTRUCTIVE_DB_RE.test(cmd)) {
      return {
        decision: 'force_ask',
        reason:
          'Destructive database command detected (db:reset / db:drop / TRUNCATE / DROP DATABASE). AGENTS.md §4 requires explicit user confirmation.',
      };
    }
    if (FORCE_PUSH_PROTECTED_RE.test(cmd)) {
      return {
        decision: 'deny',
        reason: 'Force-pushing to protected branches (main/master/develop) is forbidden.',
      };
    }
  }

  return { decision: 'allow' };
}

function readStdinText() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function runCli() {
  const raw = readStdinText();
  if (!raw.trim()) {
    process.stdout.write('{}');
    return;
  }

  try {
    const payload = JSON.parse(raw);
    const result = evaluatePreToolUse(payload);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stdout.write('{}');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
