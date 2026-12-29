import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { STAGE_CONFIG, validateSpecPack } from '../validate-spec-pack.mjs';

const FILE_TO_STAGE = new Map(
  Object.entries(STAGE_CONFIG).map(([stage, cfg]) => [cfg.file, stage]),
);
const ACTIVE_SPEC_RE = /(?:^|[/\\])docs[/\\]specs[/\\]active[/\\][^/\\]+[/\\](0[0-6]-[^/\\]+\.md)$/;

export function evaluatePostToolUse(payload) {
  if (payload?.error) return {};
  const toolName = payload?.toolCall?.name ?? '';
  if (toolName !== 'write_file' && toolName !== 'edit_file') return {};

  const targetPath = String(payload?.toolCall?.args?.Path ?? payload?.toolCall?.args?.path ?? '');
  const match = ACTIVE_SPEC_RE.exec(targetPath);
  if (!match) return {};

  const fileName = match[1];
  const stage = FILE_TO_STAGE.get(fileName);
  if (!stage) return {};

  const specDir = path.dirname(targetPath);
  const result = validateSpecPack(specDir, { stage });
  if (result.ok) return {};

  const bulletErrors = result.errors.map((err) => `  - ${err}`).join('\n');
  return {
    overwriteResult: `File saved (${fileName}), BUT deterministic spec-pack contract validation FAILED for stage "${stage}". Fix all issues below before finishing:\n${bulletErrors}`,
  };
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
    const result = evaluatePostToolUse(payload);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stdout.write('{}');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
