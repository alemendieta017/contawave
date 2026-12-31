import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { archiveSpec, regenerateArchiveIndex } from '../archive-spec.mjs';
import { collectBatchLearnings } from '../collect-batch-learnings.mjs';
import { bootstrapSpecPack } from '../factory-bootstrap.mjs';
import { buildPrBody } from '../factory-pr-summary.mjs';
import { evaluatePostToolUse } from '../hooks/post-spec-validate.mjs';
import { evaluatePreToolUse } from '../hooks/pre-tool-guard.mjs';
import { validateSpecPack } from '../validate-spec-pack.mjs';

function makeTempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'contawave-factory-test-'));
}

function writeStage(specDir, fileName, content) {
  fs.writeFileSync(path.join(specDir, fileName), content, 'utf8');
}

function seedFullValidSpecPack(specDir) {
  writeStage(
    specDir,
    '01-spec.md',
    `---
spec_id: CW-901
stage: spec
schema_version: 1
status: ready
author_agent: analyst
updated_at: "2026-12-29T10:00:00Z"
---

# Especificación: Exportar libro mayor CSV

## Problema y Objetivo

Permitir exportar el libro mayor mensual en formato CSV para respaldo contable.

## Requisitos Funcionales

- **REQ-01:** Botón de exportación CSV en Libro Mayor respetando el período activo.

## Invariantes de Dominio y Contables

- **INV-01:** Las sumas de Debe y Haber exportadas deben cuadrar exactamente con el período.

## Criterios de Aceptación

- **AC-01 (cubre REQ-01, INV-01):** Dado un período con asientos, cuando se exporta CSV, entonces el archivo descarga con UTF-8 BOM y sumas cuadradas.

## Fuera de Alcance

- Exportación a PDF o Excel nativo.

## Definition of Done

- [ ] Implementación y pruebas en verde.

## Supuestos y Preguntas Bloqueantes

- **Supuestos adoptados:** Separador coma estándar RFC 4180.
- **Preguntas bloqueantes:** Ninguna.
`,
  );

  writeStage(
    specDir,
    '02-plan.md',
    `---
spec_id: CW-901
stage: plan
schema_version: 1
status: ready
author_agent: architect
updated_at: "2026-12-29T10:10:00Z"
---

# Plan Técnico: Exportar libro mayor CSV

## Bounded Contexts y Superficie Impactada

- Reports y Frontend ledger.

## Diseño por Capas

- Servicio puro de serialización CSV en reports/domain/utils/.

## Persistencia, Migraciones y Seeds

- Sin cambios de esquema DB ni seeds.

## Trazabilidad y Plan de Tareas

| Tarea | Archivos | Cubre |
| :--- | :--- | :--- |
| T1 | reports/domain/utils/csv.ts | REQ-01, INV-01 |

## Estrategia de Pruebas

- Unitarios de serialización + Playwright descarga.

## Riesgos y Decisiones de Diseño

- Escape de celdas iniciadas con =/+/-/@ contra CSV injection.
`,
  );

  writeStage(
    specDir,
    '03-impl.md',
    `---
spec_id: CW-901
stage: impl
schema_version: 1
status: ready
author_agent: implementer
updated_at: "2026-12-29T10:30:00Z"
---

# Resumen de Implementación: Exportar libro mayor CSV

## Resumen Ejecutivo

Se implementó la exportación CSV balanceada del Libro Mayor para el período seleccionado.

## Mapa de Cambios

| Archivo | Acción | Propósito |
| :--- | :--- | :--- |
| backend/src/reports/domain/utils/csv.ts | Creado | Serializador seguro RFC 4180 |

## Migraciones, Seeds y Configuración

- Ninguna migración ni variable nueva.

## Desviaciones del Plan

- Ninguna desviación respecto al plan.

## Evidencia de Validación

- npm run validate ejecutado en verde (0 errores, 0 warnings).
`,
  );

  writeStage(
    specDir,
    '04-review.md',
    `---
spec_id: CW-901
stage: review
schema_version: 1
status: approved
author_agent: orchestrator
updated_at: "2026-12-29T10:45:00Z"
---

# Revisión Dual-Axis: Exportar libro mayor CSV

## Eje 1: Standards

- Veredicto: APPROVE. Sin hallazgos bloqueantes.

## Eje 2: Spec Compliance

- Veredicto: APPROVE. Cubre REQ-01 e INV-01 sin scope creep.

## Veredicto Consolidado

- Estado final: APPROVE. Listo para QA.
`,
  );

  writeStage(
    specDir,
    '05-qa.md',
    `---
spec_id: CW-901
stage: qa
schema_version: 1
status: pass
author_agent: qa
updated_at: "2026-12-29T11:00:00Z"
---

# Reporte de QA: Exportar libro mayor CSV

## Matriz de Verificación

| ID | Caso | Tipo | Resultado | Evidencia |
| :--- | :--- | :--- | :--- | :--- |
| AC-01 | Descarga CSV período activo | Playwright | PASS | e2e/ledger-csv.spec.ts |
| INV-01 | Sumas cuadradas en archivo | Unit | PASS | backend/test/reports/csv.spec.ts |

## Edge Cases y Pruebas Adversarias Adicionales

- Probado con descripciones con comas, comillas y prefijo de fórmula.

## Tests Automatizados Añadidos

- e2e/ledger-csv.spec.ts

## Verificación Visual y de Navegador

- Probado en desktop y móvil 375px sin errores de consola.

## Defectos Encontrados

- Ninguno.
`,
  );

  writeStage(
    specDir,
    '06-learnings.md',
    `---
spec_id: CW-901
stage: learnings
schema_version: 1
status: ready
author_agent: learner
updated_at: "2026-12-29T11:10:00Z"
---

# Propuestas de Aprendizaje Compuesto

## Resumen de Fricciones del Ciclo

- Ciclo limpio sin bloqueos de review ni QA.

## Propuestas de Guardrails Deterministas

- Añadir utilidad compartida de saneamiento contra CSV injection si aparecen más exportadores.

## Propuestas para Verdad Viva y ADRs

- Documentar el nuevo endpoint de exportación en docs/architecture/FEATURE_MAP.md.

## Propuestas para Skills y Reglas

- Ninguna modificación necesaria en AGENTS.md.
`,
  );
}

test('bootstrapSpecPack + full validateSpecPack + buildPrBody + archiveSpec lifecycle', () => {
  const tmpRepo = makeTempRepo();
  try {
    const boot = bootstrapSpecPack({
      repoRoot: tmpRepo,
      id: 'CW-901',
      slug: 'export-csv',
      title: 'Exportar libro mayor CSV',
      notionUrl: 'https://notion.so/cw-901',
      noWorktree: true,
    });

    assert.equal(boot.spec_id, 'CW-901');
    assert.equal(boot.feature_branch, 'feature/CW-901/export-csv');
    assert.ok(fs.existsSync(path.join(boot.spec_dir, 'state.json')));
    assert.ok(fs.existsSync(path.join(boot.spec_dir, '00-intake.md')));

    seedFullValidSpecPack(boot.spec_dir);

    const validation = validateSpecPack(boot.spec_dir);
    assert.equal(validation.ok, true, validation.errors.join('\n'));
    assert.equal(validation.checkedStages.length, 7);

    const statePath = path.join(boot.spec_dir, 'state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    state.status = 'READY_FOR_REVIEW';
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');

    const pr = buildPrBody(boot.spec_dir, { repoRoot: tmpRepo });
    assert.ok(fs.existsSync(pr.outputPath));
    assert.match(pr.markdown, /\[CW-901\] Exportar libro mayor CSV/);
    assert.match(pr.markdown, /Propuestas de Aprendizaje Compuesto/);
    assert.match(pr.markdown, /npm run spec:archive -- CW-901-export-csv/);

    const archived = archiveSpec('CW-901-export-csv', { repoRoot: tmpRepo, year: '2026' });
    assert.ok(fs.existsSync(archived.targetDir));
    assert.ok(!fs.existsSync(boot.spec_dir));
    assert.equal(archived.total, 1);

    const indexText = fs.readFileSync(archived.indexPath, 'utf8');
    assert.match(indexText, /CW-901-export-csv/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('validateSpecPack catches missing traceability, placeholders, and invalid status', () => {
  const tmpRepo = makeTempRepo();
  try {
    const boot = bootstrapSpecPack({
      repoRoot: tmpRepo,
      id: 'CW-902',
      slug: 'bad-spec',
      title: 'Spec inválida',
      noWorktree: true,
    });

    seedFullValidSpecPack(boot.spec_dir);
    // Replace spec_id mismatch + drop REQ-01 from plan + inject placeholder token
    const badPlan = fs
      .readFileSync(path.join(boot.spec_dir, '02-plan.md'), 'utf8')
      .replace('CW-901', 'CW-902')
      .replace('REQ-01', 'TODO');
    fs.writeFileSync(path.join(boot.spec_dir, '02-plan.md'), badPlan, 'utf8');

    const specFixedId = fs
      .readFileSync(path.join(boot.spec_dir, '01-spec.md'), 'utf8')
      .replace('CW-901', 'CW-902');
    fs.writeFileSync(path.join(boot.spec_dir, '01-spec.md'), specFixedId, 'utf8');

    const result = validateSpecPack(boot.spec_dir, { stage: 'plan' });
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('placeholder')));
    assert.ok(result.errors.some((e) => e.includes('REQ-01')));

    const idx = regenerateArchiveIndex(tmpRepo);
    assert.equal(idx.total, 0);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('pre-tool-guard blocks archive writes and requires confirmation on destructive DB commands', () => {
  assert.equal(
    evaluatePreToolUse({
      toolCall: {
        name: 'edit_file',
        args: { Path: '/repo/docs/specs/archive/legacy-speckit/001/spec.md' },
      },
    }).decision,
    'deny',
  );

  assert.equal(
    evaluatePreToolUse({
      toolCall: {
        name: 'write_file',
        args: { Path: '/repo/docs/specs/active/CW-042/01-spec.md' },
      },
    }).decision,
    'allow',
  );

  assert.equal(
    evaluatePreToolUse({
      toolCall: {
        name: 'run_command',
        args: { CommandLine: 'npm run db:reset --workspace=backend' },
      },
    }).decision,
    'force_ask',
  );

  assert.equal(
    evaluatePreToolUse({
      toolCall: {
        name: 'run_command',
        args: { CommandLine: 'git push --force origin develop' },
      },
    }).decision,
    'deny',
  );
});

test('post-spec-validate flags malformed active spec writes immediately', () => {
  const tmpRepo = makeTempRepo();
  try {
    const boot = bootstrapSpecPack({
      repoRoot: tmpRepo,
      id: 'CW-903',
      slug: 'hook-check',
      title: 'Hook check',
      noWorktree: true,
    });
    const badSpecPath = path.join(boot.spec_dir, '01-spec.md');
    fs.writeFileSync(badSpecPath, '# Missing frontmatter\n', 'utf8');

    const hookResult = evaluatePostToolUse({
      toolCall: { name: 'write_file', args: { Path: badSpecPath } },
    });
    assert.ok(hookResult.overwriteResult);
    assert.match(hookResult.overwriteResult, /FAILED/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('Factory v2 lifecycle works without 06-learnings.md and renders telemetry & frictions in PR_BODY', () => {
  const tmpRepo = makeTempRepo();
  try {
    const boot = bootstrapSpecPack({
      repoRoot: tmpRepo,
      id: 'CW-904',
      slug: 'v2-telemetry',
      title: 'Factory v2 telemetry flow',
      noWorktree: true,
    });

    seedFullValidSpecPack(boot.spec_dir);
    fs.unlinkSync(path.join(boot.spec_dir, '06-learnings.md'));

    // Fix spec_id in seeded files to CW-904
    for (const f of ['01-spec.md', '02-plan.md', '03-impl.md', '04-review.md', '05-qa.md']) {
      const p = path.join(boot.spec_dir, f);
      fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replaceAll('CW-901', 'CW-904'), 'utf8');
    }

    const statePath = path.join(boot.spec_dir, 'state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(state.counters.planner_attempts, 0);
    assert.equal('learnings' in state.stages, false);

    state.status = 'READY_FOR_REVIEW';
    state.telemetry = {
      runs: 1,
      total: {
        input_tokens: 120000,
        output_tokens: 25000,
        cache_read_tokens: 1800000,
        total_tokens: 1945000,
      },
      stages: {
        plan: {
          input_tokens: 50000,
          output_tokens: 10000,
          cache_read_tokens: 600000,
          total_tokens: 660000,
        },
        impl: {
          input_tokens: 70000,
          output_tokens: 15000,
          cache_read_tokens: 1200000,
          total_tokens: 1285000,
        },
      },
    };
    state.frictions = [
      {
        timestamp: '2026-12-31T10:00:00Z',
        stage: 'review',
        kind: 'request_changes',
        summary: '[Standards/major] missing toFixed(4) rounding',
      },
    ];
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');

    const validation = validateSpecPack(boot.spec_dir);
    assert.equal(validation.ok, true, validation.errors.join('\n'));
    assert.equal(validation.checkedStages.length, 6);

    const pr = buildPrBody(boot.spec_dir, { repoRoot: tmpRepo });
    assert.match(pr.markdown, /Telemetría y Fricciones \(Batch Learner\)/);
    assert.match(pr.markdown, /1,945,000 total · 145,000 uncached/);
    assert.match(pr.markdown, /missing toFixed\(4\) rounding/);
    assert.doesNotMatch(pr.markdown, /06-learnings\.md/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('collectBatchLearnings aggregates active & recent archive specs, ignores legacy & old specs, and detects empty signal', () => {
  const tmpRepo = makeTempRepo();
  try {
    const now = new Date('2026-12-31T18:00:00Z');

    // Empty repo -> has_signal false
    const empty = collectBatchLearnings({ repoRoot: tmpRepo, days: 5, now, skipGit: true });
    assert.equal(empty.has_signal, false);
    assert.equal(empty.ticket_count, 0);

    // 1. Recent active ticket with telemetry, friction, review finding, and QA defect
    const activeBoot = bootstrapSpecPack({
      repoRoot: tmpRepo,
      id: 'SCO-70',
      slug: 'recent-active',
      title: 'Ticket activo reciente',
      noWorktree: true,
    });
    const activeState = JSON.parse(
      fs.readFileSync(path.join(activeBoot.spec_dir, 'state.json'), 'utf8'),
    );
    activeState.updated_at = '2026-12-30T12:00:00Z';
    activeState.telemetry.total = {
      input_tokens: 100000,
      output_tokens: 20000,
      cache_read_tokens: 1000000,
      total_tokens: 1120000,
    };
    activeState.frictions = [
      {
        timestamp: '2026-12-30T11:00:00Z',
        stage: 'qa',
        kind: 'qa_fail',
        summary: 'Playwright race condition on period switch',
      },
    ];
    fs.writeFileSync(
      path.join(activeBoot.spec_dir, 'state.json'),
      JSON.stringify(activeState, null, 2),
      'utf8',
    );
    writeStage(
      activeBoot.spec_dir,
      '04-review.md',
      `---
spec_id: SCO-70
stage: review
schema_version: 1
status: approved
author_agent: code-reviewer
updated_at: "2026-12-30T12:00:00Z"
---
# Review
## Eje 1: Standards
- \`[MAJOR]\` \`backend/src/x.ts:10\` (AGENTS §2): Unrounded sum
`,
    );

    // 2. Recent archived ticket under archive/2026/
    const recentArchDir = path.join(tmpRepo, 'docs', 'specs', 'archive', '2026', 'SCO-69-archived');
    fs.mkdirSync(recentArchDir, { recursive: true });
    fs.writeFileSync(
      path.join(recentArchDir, 'state.json'),
      JSON.stringify({
        spec_id: 'SCO-69',
        title: 'Ticket archivado reciente',
        status: 'ARCHIVED',
        updated_at: '2026-12-28T10:00:00Z',
        archived_at: '2026-12-29T10:00:00Z',
        counters: { review_cycles: 1, qa_cycles: 1, impl_attempts: 1, planner_attempts: 1 },
        frictions: [],
      }),
      'utf8',
    );

    // 3. Old archived ticket outside 5-day window (must be excluded)
    const oldArchDir = path.join(tmpRepo, 'docs', 'specs', 'archive', '2026', 'SCO-10-old');
    fs.mkdirSync(oldArchDir, { recursive: true });
    fs.writeFileSync(
      path.join(oldArchDir, 'state.json'),
      JSON.stringify({
        spec_id: 'SCO-10',
        title: 'Ticket viejo',
        status: 'ARCHIVED',
        updated_at: '2026-12-01T10:00:00Z',
        archived_at: '2026-12-02T10:00:00Z',
      }),
      'utf8',
    );

    // 4. Legacy archive folder (must be ignored)
    const legacyDir = path.join(tmpRepo, 'docs', 'specs', 'archive', 'legacy-manual', 'spec-01');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(
      path.join(legacyDir, 'state.json'),
      JSON.stringify({ spec_id: 'LEGACY-1', updated_at: '2026-12-30T10:00:00Z' }),
      'utf8',
    );

    const collected = collectBatchLearnings({ repoRoot: tmpRepo, days: 5, now, skipGit: true });
    assert.equal(collected.has_signal, true);
    assert.equal(collected.ticket_count, 2);
    assert.deepEqual(
      collected.tickets.map((t) => t.spec_id),
      ['SCO-70', 'SCO-69'],
    );
    assert.equal(collected.tickets[0].tokens.total_tokens, 1120000);
    assert.equal(collected.tickets[0].tokens.uncached_tokens, 120000);
    assert.equal(collected.tickets[0].review_findings.length, 1);
    assert.match(collected.digest_markdown, /SCO-70/);
    assert.match(collected.digest_markdown, /Playwright race condition/);
    assert.match(collected.digest_markdown, /Unrounded sum/);
    assert.doesNotMatch(collected.digest_markdown, /SCO-10/);
    assert.doesNotMatch(collected.digest_markdown, /LEGACY-1/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
