import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGit } from './lib/git.mjs';
import { extractSections, parseFrontmatter } from './validate-spec-pack.mjs';

function readStageSections(specDir, fileName) {
  const filePath = path.join(specDir, fileName);
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  const { frontmatter, body } = parseFrontmatter(raw);
  return { frontmatter, body, sections: extractSections(body) };
}

function getSection(parsed, prefix, fallback = '_No disponible._') {
  if (!parsed) return fallback;
  for (const [heading, content] of parsed.sections.entries()) {
    if (heading === prefix || heading.startsWith(prefix)) {
      return content || fallback;
    }
  }
  return fallback;
}

function getGitDiffStat(repoRoot, baseBranch) {
  try {
    const committed = runGit(['diff', '--stat', `${baseBranch}...HEAD`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (committed) return committed;

    return runGit(['diff', '--stat', baseBranch], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function listEvidenceFiles(specDir) {
  const evidenceDir = path.join(specDir, 'evidence');
  if (!fs.existsSync(evidenceDir)) return [];
  return fs
    .readdirSync(evidenceDir)
    .filter((name) => name !== '.gitkeep')
    .sort();
}

function formatTokenPair(usage) {
  const total = Number(usage?.total_tokens ?? 0);
  const uncached = Number(usage?.input_tokens ?? 0) + Number(usage?.output_tokens ?? 0);
  return `${total.toLocaleString('en-US')} total · ${uncached.toLocaleString('en-US')} uncached`;
}

function buildTelemetryAndLearningsSection(state, learnings) {
  if (learnings) {
    return [
      '## 5. Propuestas de Aprendizaje Compuesto (`06-learnings.md`)',
      '',
      '> Solo propuestas (el agente `learner` no modifica guardrails, docs ni skills automáticamente).',
      '',
      '### Guardrails Deterministas Propuestos',
      getSection(learnings, 'Propuestas de Guardrails Deterministas'),
      '',
      '### Verdad Viva / ADRs / Skills Propuestas',
      getSection(learnings, 'Propuestas para Verdad Viva y ADRs'),
      '',
      getSection(learnings, 'Propuestas para Skills y Reglas'),
      '',
    ];
  }

  const lines = [
    '## 5. Telemetría y Fricciones (Batch Learner)',
    '',
    '> Los aprendizajes compuestos se consolidan fuera del flujo por ticket vía `batch-learner` (cada ~5 días).',
    '',
  ];

  const stages = state.telemetry?.stages ?? {};
  const stageEntries = Object.entries(stages);
  if (stageEntries.length > 0) {
    lines.push(
      '| Etapa | Total Tokens | Uncached (`in + out`) | Cache Read |',
      '| :--- | ---: | ---: | ---: |',
      ...stageEntries.map(([stage, u]) => {
        const total = Number(u?.total_tokens ?? 0).toLocaleString('en-US');
        const uncached = (
          Number(u?.input_tokens ?? 0) + Number(u?.output_tokens ?? 0)
        ).toLocaleString('en-US');
        const cached = Number(u?.cache_read_tokens ?? 0).toLocaleString('en-US');
        return `| \`${stage}\` | ${total} | ${uncached} | ${cached} |`;
      }),
      '',
    );
  }

  const frictions = Array.isArray(state.frictions) ? state.frictions : [];
  if (frictions.length > 0) {
    lines.push(
      '### Fricciones Registradas',
      '',
      ...frictions.map((f) => `- \`[${f.stage}/${f.kind}]\` ${f.summary}`),
      '',
    );
  } else {
    lines.push('- **Fricciones:** Ciclo limpio sin fricciones registradas.', '');
  }

  return lines;
}

export function buildPrBody(specDir, options = {}) {
  const resolvedDir = path.resolve(specDir);
  const statePath = path.join(resolvedDir, 'state.json');
  if (!fs.existsSync(statePath)) {
    throw new Error(`Missing state.json in ${resolvedDir}`);
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));

  const spec = readStageSections(resolvedDir, '01-spec.md');
  const impl = readStageSections(resolvedDir, '03-impl.md');
  const review = readStageSections(resolvedDir, '04-review.md');
  const qa = readStageSections(resolvedDir, '05-qa.md');
  const learnings = readStageSections(resolvedDir, '06-learnings.md');

  const historyPath = path.join(resolvedDir, 'history.log.md');
  const history = fs.existsSync(historyPath)
    ? fs.readFileSync(historyPath, 'utf8').trim()
    : '_Sin historial registrado._';

  const repoRoot = options.repoRoot ?? process.cwd();
  const diffStat = getGitDiffStat(repoRoot, state.base_branch || 'develop');
  const evidence = listEvidenceFiles(resolvedDir);
  const evidenceFormatted = evidence.map((file) => `\`${file}\``).join(', ');
  const folderName = path.basename(resolvedDir);
  const totalUsage = state.telemetry?.total;
  const hasTelemetry = Number(totalUsage?.total_tokens ?? 0) > 0;

  const lines = [
    `# [${state.spec_id}] ${state.title}`,
    '',
    '## Resumen del Pipeline',
    '',
    '| Campo | Valor |',
    '| :--- | :--- |',
    `| **Spec ID** | \`${state.spec_id}\` |`,
    `| **Estado Factory** | \`${state.status}\` |`,
    `| **Rama** | \`${state.feature_branch}\` → \`${state.base_branch}\` |`,
    `| **Notion** | ${state.notion?.url || 'N/A'} |`,
    `| **Ciclos Review / QA** | Review: ${state.counters?.review_cycles ?? 0} · QA: ${state.counters?.qa_cycles ?? 0} |`,
    ...(hasTelemetry ? [`| **Tokens acumulados** | ${formatTokenPair(totalUsage)} |`] : []),
    `| **Spec Pack** | \`docs/specs/active/${folderName}/\` |`,
    '',
    '## 1. Problema y Requisitos (`01-spec.md`)',
    '',
    getSection(spec, 'Problema y Objetivo'),
    '',
    '### Requisitos Funcionales',
    '',
    getSection(spec, 'Requisitos Funcionales'),
    '',
    '### Invariantes de Dominio',
    '',
    getSection(spec, 'Invariantes de Dominio y Contables'),
    '',
    '## 2. Qué se Implementó (`03-impl.md`)',
    '',
    getSection(impl, 'Resumen Ejecutivo'),
    '',
    '### Mapa de Cambios',
    '',
    getSection(impl, 'Mapa de Cambios'),
    '',
    '### Migraciones, Seeds y Configuración',
    '',
    getSection(impl, 'Migraciones, Seeds y Configuración'),
    '',
    ...(diffStat
      ? [
          '<details>',
          '<summary>Git diff --stat</summary>',
          '',
          '```text',
          diffStat,
          '```',
          '</details>',
          '',
        ]
      : []),
    '## 3. Revisión de Código Dual-Axis (`04-review.md`)',
    '',
    getSection(review, 'Veredicto Consolidado'),
    '',
    '<details>',
    '<summary>Detalle por eje (Standards + Spec Compliance)</summary>',
    '',
    '### Standards',
    getSection(review, 'Eje 1: Standards'),
    '',
    '### Spec Compliance',
    getSection(review, 'Eje 2: Spec Compliance'),
    '</details>',
    '',
    '## 4. Verificación QA y Evidencia (`05-qa.md`)',
    '',
    getSection(qa, 'Matriz de Verificación'),
    '',
    '### Verificación Visual y de Navegador',
    '',
    getSection(qa, 'Verificación Visual y de Navegador'),
    '',
    ...(evidence.length > 0
      ? [`Evidencia en \`docs/specs/active/${folderName}/evidence/\`: ${evidenceFormatted}`, '']
      : []),
    ...buildTelemetryAndLearningsSection(state, learnings),
    '<details>',
    '<summary>Histórico completo de ejecuciones (history.log.md)</summary>',
    '',
    history,
    '</details>',
    '',
    '## Checklist de Revisión Humana',
    '',
    '- [ ] Revisar diff de código y migraciones (si existen).',
    ...(learnings
      ? [
          '- [ ] Revisar propuestas de `06-learnings.md` y decidir cuáles promover (ej. con `/learn`).',
        ]
      : []),
    `- [ ] Tras el merge, archivar la spec: \`npm run spec:archive -- ${folderName}\`.`,
    '',
  ];

  const markdown = lines.join('\n');
  const outputPath = path.join(resolvedDir, 'PR_BODY.md');
  fs.writeFileSync(outputPath, markdown, 'utf8');
  return { outputPath, markdown };
}

function runCli() {
  const specDir = process.argv[2];
  if (!specDir) {
    console.error('Usage: node scripts/factory-pr-summary.mjs <spec-pack-dir>');
    process.exit(2);
  }
  const { outputPath } = buildPrBody(specDir);
  console.log(`Generated PR body: ${outputPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
