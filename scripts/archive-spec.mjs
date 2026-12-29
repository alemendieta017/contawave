import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGit } from './lib/git.mjs';

const ARCHIVABLE_STATUSES = new Set(['READY_FOR_REVIEW', 'DONE', 'MERGED']);

function extractTitleFromMarkdown(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const heading = lines.find((line) => line.startsWith('# '));
  return heading ? heading.slice(2).trim() : null;
}

function describeArchiveEntry(absPath, name) {
  const isDir = fs.statSync(absPath).isDirectory();
  if (!isDir) {
    const title = extractTitleFromMarkdown(absPath) ?? name;
    return { name, title, entryPath: name };
  }

  const statePath = path.join(absPath, 'state.json');
  if (fs.existsSync(statePath)) {
    try {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      return {
        name,
        title: state.title || name,
        entryPath: `${name}/01-spec.md`,
      };
    } catch {
      // Fallback to markdown scanning below
    }
  }

  const candidates = ['01-spec.md', 'spec.md', '00-spec-padre.md'];
  for (const candidate of candidates) {
    const candidatePath = path.join(absPath, candidate);
    if (fs.existsSync(candidatePath)) {
      return {
        name,
        title: extractTitleFromMarkdown(candidatePath) ?? name,
        entryPath: `${name}/${candidate}`,
      };
    }
  }

  return { name, title: name, entryPath: `${name}/` };
}

function collectBucketEntries(archiveRoot, bucketName) {
  const bucketDir = path.join(archiveRoot, bucketName);
  if (!fs.existsSync(bucketDir)) return [];
  return fs
    .readdirSync(bucketDir)
    .filter((name) => !name.startsWith('.'))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => describeArchiveEntry(path.join(bucketDir, name), name));
}

function formatBucketTable(bucketName, entries) {
  if (entries.length === 0) {
    return ['_Sin especificaciones archivadas en esta categoría aún._', ''];
  }
  const rows = [
    '| Carpeta / Archivo | Título | Enlace |',
    '| :--- | :--- | :--- |',
    ...entries.map(
      (item) =>
        `| \`${item.name}\` | ${item.title.replaceAll('|', '\\|')} | [Ver](./${bucketName}/${encodeURI(item.entryPath)}) |`,
    ),
    '',
  ];
  return rows;
}

export function regenerateArchiveIndex(repoRoot = process.cwd()) {
  const archiveRoot = path.join(path.resolve(repoRoot), 'docs', 'specs', 'archive');
  fs.mkdirSync(archiveRoot, { recursive: true });

  const buckets = fs
    .readdirSync(archiveRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const aLegacy = a.startsWith('legacy-');
      const bLegacy = b.startsWith('legacy-');
      if (aLegacy !== bLegacy) return aLegacy ? 1 : -1;
      return b.localeCompare(a);
    });

  const sections = [
    '# Índice de Especificaciones Archivadas',
    '',
    '> Archivo histórico de solo lectura. Generado automáticamente por `scripts/archive-spec.mjs`.',
    '> La verdad vigente del sistema reside en [`docs/architecture/FEATURE_MAP.md`](../../architecture/FEATURE_MAP.md) y [`AGENTS.md`](../../../AGENTS.md).',
    '',
  ];

  let total = 0;
  for (const bucket of buckets) {
    const entries = collectBucketEntries(archiveRoot, bucket);
    total += entries.length;
    sections.push(`## ${bucket} (${entries.length})`, '', ...formatBucketTable(bucket, entries));
  }

  const indexPath = path.join(archiveRoot, 'INDEX.md');
  fs.writeFileSync(indexPath, sections.join('\n'), 'utf8');
  return { indexPath, total, buckets };
}

function moveDirectory(repoRoot, sourceDir, targetDir) {
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  try {
    runGit(['mv', sourceDir, targetDir], { cwd: repoRoot, stdio: 'pipe' });
  } catch {
    fs.renameSync(sourceDir, targetDir);
  }
}

export function archiveSpec(folderName, options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const year = String(options.year ?? new Date().getUTCFullYear());
  const sourceDir = path.join(repoRoot, 'docs', 'specs', 'active', folderName);
  const targetDir = path.join(repoRoot, 'docs', 'specs', 'archive', year, folderName);

  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Active spec pack not found: ${sourceDir}`);
  }
  if (fs.existsSync(targetDir)) {
    throw new Error(`Archive target already exists: ${targetDir}`);
  }

  const statePath = path.join(sourceDir, 'state.json');
  if (fs.existsSync(statePath) && !options.force) {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (!ARCHIVABLE_STATUSES.has(state.status)) {
      throw new Error(
        `Spec status is "${state.status}" (expected one of: ${[...ARCHIVABLE_STATUSES].join(', ')}). Pass --force to archive anyway.`,
      );
    }
    state.status = 'ARCHIVED';
    state.archived_at = new Date().toISOString();
    fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }

  moveDirectory(repoRoot, sourceDir, targetDir);
  const indexInfo = regenerateArchiveIndex(repoRoot);
  return { sourceDir, targetDir, ...indexInfo };
}

function parseCliArgs(argv) {
  const parsed = { folderName: null, year: null, force: false, reindexOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--reindex-only') {
      parsed.reindexOnly = true;
    } else if (arg === '--force') {
      parsed.force = true;
    } else if (arg === '--year') {
      parsed.year = argv[i + 1];
      i += 1;
    } else if (!arg.startsWith('--') && !parsed.folderName) {
      parsed.folderName = arg;
    }
  }
  return parsed;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.reindexOnly) {
    const info = regenerateArchiveIndex(process.cwd());
    console.log(`Reindexed ${info.total} archived spec(s) -> ${info.indexPath}`);
    return;
  }
  if (!opts.folderName) {
    console.error(
      'Usage: node scripts/archive-spec.mjs <id-slug> [--year YYYY] [--force] | --reindex-only',
    );
    process.exit(2);
  }
  const result = archiveSpec(opts.folderName, opts);
  console.log(`Archived ${opts.folderName} -> ${result.targetDir} (indexed ${result.total} total)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
