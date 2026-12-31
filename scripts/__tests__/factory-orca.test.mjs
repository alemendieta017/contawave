import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bootstrapSpecPack } from '../factory-bootstrap.mjs';
import {
  beginStage,
  bindOrca,
  finalizeSpecPack,
  gateSpecPack,
  getStatus,
} from '../orca-factory.mjs';

function makeTempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'contawave-orca-factory-test-'));
}

function writeArtifact(specDir, fileName, content) {
  fs.writeFileSync(path.join(specDir, fileName), content, 'utf8');
}

function frontmatter(id, stage, status, author, extra = '') {
  return [
    '---',
    `spec_id: ${id}`,
    `stage: ${stage}`,
    'schema_version: 1',
    `status: ${status}`,
    `author_agent: ${author}`,
    'updated_at: "2026-12-31T12:00:00Z"',
    ...(extra ? [extra] : []),
    '---',
    '',
  ].join('\n');
}

function specDoc(id, mode = 'ready') {
  const status = mode === 'clarification' ? 'needs_clarification' : 'ready';
  const questions =
    mode === 'clarification'
      ? '- **Preguntas bloqueantes:**\n  1. ¿El saldo inicial se registra en la moneda base o en la moneda de la cuenta?'
      : '- **Preguntas bloqueantes:** Ninguna.';
  return `${frontmatter(id, 'spec', status, 'planner')}# Especificación: Exportar libro mayor CSV

## Problema y Objetivo

Permitir exportar el libro mayor mensual en CSV para respaldo contable.

## Requisitos Funcionales

- **REQ-01:** Exportar el libro mayor del período activo como CSV.

## Invariantes de Dominio y Contables

- **INV-01:** Las sumas de Debe y Haber exportadas deben cuadrar con el período.

## Criterios de Aceptación

- **AC-01 (cubre REQ-01, INV-01):** Dado un período con asientos, cuando se exporta CSV, entonces el archivo descarga con sumas cuadradas.

## Fuera de Alcance

- Exportación a PDF.

## Definition of Done

- [ ] Implementación y pruebas en verde.

## Supuestos y Preguntas Bloqueantes

- **Supuestos adoptados:** Separador coma RFC 4180.
${questions}
`;
}

function planDoc(id) {
  return `${frontmatter(id, 'plan', 'ready', 'planner')}# Plan Técnico: Exportar libro mayor CSV

## Bounded Contexts y Superficie Impactada

- Backend reports y frontend ledger.

## Diseño por Capas

- Serializador puro en reports/application.

## Persistencia, Migraciones y Seeds

- Sin cambios de esquema ni seeds.

## Trazabilidad y Plan de Tareas

| Tarea | Archivos | Cubre |
| :--- | :--- | :--- |
| T1 | backend/src/reports/csv.ts | REQ-01, INV-01 |

## Estrategia de Pruebas

- Unitarios de serialización y Playwright de descarga.

## Riesgos y Decisiones de Diseño

- Escapar celdas iniciadas con fórmula.
`;
}

function implDoc(id, iteration = 1) {
  const header = frontmatter(id, 'impl', 'ready', 'implementer', `iteration: ${iteration}`);
  return `${header}# Resumen de Implementación: Exportar libro mayor CSV

## Resumen Ejecutivo

Se implementó la exportación CSV balanceada del Libro Mayor.

## Mapa de Cambios

| Archivo | Acción | Propósito |
| :--- | :--- | :--- |
| backend/src/reports/csv.ts | Creado | Serializador RFC 4180 |

## Migraciones, Seeds y Configuración

- Ninguna migración ni variable nueva.

## Desviaciones del Plan

- Ninguna.

## Evidencia de Validación

- Tests dirigidos y type-check en verde.
`;
}

function reviewDoc(id, status, iteration = 1) {
  const verdict = status === 'approved' ? 'APPROVE' : 'REQUEST_CHANGES';
  const header = frontmatter(id, 'review', status, 'code-reviewer', `iteration: ${iteration}`);
  return `${header}# Revisión Dual-Axis: Exportar libro mayor CSV

## Eje 1: Standards

- Veredicto: ${verdict}. Sin hallazgos bloqueantes en arquitectura.

## Eje 2: Spec Compliance

- Veredicto: ${verdict}. Cubre REQ-01 e INV-01.

## Veredicto Consolidado

- Estado final: ${verdict}. Ciclo ${iteration}.
`;
}

function qaDoc(id, status, iteration = 1) {
  const header = frontmatter(id, 'qa', status, 'qa', `iteration: ${iteration}`);
  return `${header}# Reporte de QA: Exportar libro mayor CSV

## Matriz de Verificación

| ID | Caso | Tipo | Resultado | Evidencia |
| :--- | :--- | :--- | :--- | :--- |
| AC-01 | Descarga CSV del período | Unit | PASS | backend/test/reports/csv.spec.ts |
| INV-01 | Sumas cuadradas | Unit | PASS | backend/test/reports/csv.spec.ts |

## Edge Cases y Pruebas Adversarias Adicionales

- Descripciones con comas, comillas y prefijos de fórmula.

## Tests Automatizados Añadidos

- backend/test/reports/csv.spec.ts

## Verificación Visual y de Navegador

- No aplica para cambio sin superficie UI.

## Defectos Encontrados

- ${status === 'pass' ? 'Ninguno.' : 'El CSV no escapa comillas dobles.'}
`;
}

function makeRunner(calls = [], failOnCall = null) {
  let counter = 0;
  return (command, args) => {
    counter += 1;
    calls.push({ command, args });
    if (failOnCall === counter) {
      return { status: 1, stdout: 'failed output', stderr: 'failed stderr' };
    }
    return { status: 0, stdout: 'ok', stderr: '' };
  };
}

function initSpecPack() {
  const repoRoot = makeTempRepo();
  const boot = bootstrapSpecPack({
    repoRoot,
    id: 'CW-950',
    slug: 'export-csv-orca',
    title: 'Exportar libro mayor CSV',
    noWorktree: true,
  });
  return { repoRoot, boot };
}

function preparePlanReady(specDir) {
  beginStage(specDir, 'plan');
  writeArtifact(specDir, '01-spec.md', specDoc('CW-950'));
  writeArtifact(specDir, '02-plan.md', planDoc('CW-950'));
  const result = gateSpecPack(specDir, { stage: 'plan', gitStatus: () => [] });
  assert.equal(result.ok, true, JSON.stringify(result));
}

function prepareImplReady(specDir, calls = []) {
  preparePlanReady(specDir);
  beginStage(specDir, 'impl');
  writeArtifact(specDir, '03-impl.md', implDoc('CW-950'));
  const result = gateSpecPack(specDir, {
    stage: 'impl',
    commandRunner: makeRunner(calls),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
}

test('Orca harness happy path advances through gates and finalizes the Spec Pack', () => {
  const { repoRoot, boot } = initSpecPack();
  try {
    const specDir = boot.spec_dir;
    assert.equal(getStatus(specDir).next_action, 'run_planner');

    beginStage(specDir, 'plan');
    writeArtifact(specDir, '01-spec.md', specDoc('CW-950'));
    writeArtifact(specDir, '02-plan.md', planDoc('CW-950'));
    const planGate = gateSpecPack(specDir, { stage: 'plan', gitStatus: () => [] });
    assert.equal(planGate.ok, true, JSON.stringify(planGate));
    assert.equal(planGate.next_action, 'run_implementer');
    assert.equal(getStatus(specDir).plan_meta.requires_ui_qa, true);

    beginStage(specDir, 'impl');
    writeArtifact(specDir, '03-impl.md', implDoc('CW-950'));
    const implCalls = [];
    const implGate = gateSpecPack(specDir, {
      stage: 'impl',
      commandRunner: makeRunner(implCalls),
    });
    assert.equal(implGate.ok, true, JSON.stringify(implGate));
    assert.equal(implGate.next_action, 'run_reviewer');
    assert.deepEqual(
      implCalls.map((call) => call.args),
      [
        ['run', 'format'],
        ['run', 'validate'],
      ],
    );

    beginStage(specDir, 'review');
    writeArtifact(specDir, '04-review.md', reviewDoc('CW-950', 'approved'));
    const reviewGate = gateSpecPack(specDir, { stage: 'review', gitStatus: () => [] });
    assert.equal(reviewGate.ok, true, JSON.stringify(reviewGate));
    assert.equal(reviewGate.next_action, 'run_qa');

    beginStage(specDir, 'qa');
    writeArtifact(specDir, '05-qa.md', qaDoc('CW-950', 'pass'));
    const qaCalls = [];
    const qaGate = gateSpecPack(specDir, {
      stage: 'qa',
      gitStatus: () => [],
      commandRunner: makeRunner(qaCalls),
    });
    assert.equal(qaGate.ok, true, JSON.stringify(qaGate));
    assert.equal(qaGate.next_action, 'finalize');
    assert.deepEqual(
      qaCalls.map((call) => call.args),
      [['run', 'validate']],
    );

    const finalizeCalls = [];
    const finalized = finalizeSpecPack(specDir, {
      commandRunner: makeRunner(finalizeCalls),
    });
    assert.equal(finalized.ok, true, JSON.stringify(finalized));
    assert.equal(finalized.status, 'READY_FOR_REVIEW');
    assert.ok(fs.existsSync(path.join(specDir, 'PR_BODY.md')));
    assert.deepEqual(
      finalizeCalls.map((call) => call.args),
      [['run', 'validate']],
    );

    const status = getStatus(specDir);
    assert.equal(status.next_action, 'open_pr');
    assert.equal(status.counters.review_cycles, 1);
    assert.equal(status.counters.qa_cycles, 1);
    const history = fs.readFileSync(path.join(specDir, 'history.log.md'), 'utf8');
    assert.match(history, /`BEGIN`/);
    assert.match(history, /`PASS`/);
    assert.match(history, /`READY`/);
    assert.match(
      fs.readFileSync(path.join(specDir, 'PR_BODY.md'), 'utf8'),
      /Exportar libro mayor CSV/,
    );
    assert.ok(repoRoot);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('Planner clarification stops cleanly and can resume after questions are resolved', () => {
  const { repoRoot, boot } = initSpecPack();
  try {
    const specDir = boot.spec_dir;
    beginStage(specDir, 'plan');
    writeArtifact(specDir, '01-spec.md', specDoc('CW-950', 'clarification'));
    const blocked = gateSpecPack(specDir, { stage: 'plan', gitStatus: () => [] });
    assert.equal(blocked.ok, true, JSON.stringify(blocked));
    assert.equal(blocked.next_action, 'ask_user');
    assert.equal(getStatus(specDir).status, 'NEEDS_CLARIFICATION');

    beginStage(specDir, 'plan');
    writeArtifact(specDir, '01-spec.md', specDoc('CW-950'));
    writeArtifact(specDir, '02-plan.md', planDoc('CW-950'));
    const resumed = gateSpecPack(specDir, { stage: 'plan', gitStatus: () => [] });
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    assert.equal(getStatus(specDir).next_action, 'run_implementer');
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('Review and QA cycles are bounded and persist FIX_REQUESTED / NEEDS_HUMAN_REVIEW transitions', () => {
  const { repoRoot, boot } = initSpecPack();
  try {
    const specDir = boot.spec_dir;
    prepareImplReady(specDir);
    const maxReviewCycles = getStatus(specDir).limits.max_review_cycles;

    beginStage(specDir, 'review');
    writeArtifact(specDir, '04-review.md', reviewDoc('CW-950', 'changes_requested', 1));
    const firstReview = gateSpecPack(specDir, { stage: 'review', gitStatus: () => [] });
    assert.equal(firstReview.next_action, 'send_implementer_fix');

    beginStage(specDir, 'impl', { mode: 'fix' });
    writeArtifact(specDir, '03-impl.md', implDoc('CW-950', 2));
    assert.equal(
      gateSpecPack(specDir, { stage: 'impl', commandRunner: makeRunner() }).next_action,
      'run_reviewer',
    );

    // Ciclo 2: aún dentro del límite configurado → FIX_REQUESTED, no decisión humana todavía.
    beginStage(specDir, 'review');
    writeArtifact(specDir, '04-review.md', reviewDoc('CW-950', 'changes_requested', 2));
    const secondReview = gateSpecPack(specDir, { stage: 'review', gitStatus: () => [] });
    assert.equal(secondReview.next_action, 'send_implementer_fix');
    assert.equal(getStatus(specDir).status, 'FIX_REQUESTED');
    assert.equal(getStatus(specDir).counters.review_cycles, 2);

    beginStage(specDir, 'impl', { mode: 'fix' });
    writeArtifact(specDir, '03-impl.md', implDoc('CW-950', 3));
    assert.equal(
      gateSpecPack(specDir, { stage: 'impl', commandRunner: makeRunner() }).next_action,
      'run_reviewer',
    );

    // Ciclo 3: se agota el límite configurado → NEEDS_HUMAN_REVIEW.
    beginStage(specDir, 'review');
    writeArtifact(specDir, '04-review.md', reviewDoc('CW-950', 'changes_requested', 3));
    const thirdReview = gateSpecPack(specDir, { stage: 'review', gitStatus: () => [] });
    assert.equal(thirdReview.next_action, 'human_decision');
    assert.equal(getStatus(specDir).status, 'NEEDS_HUMAN_REVIEW');
    assert.equal(getStatus(specDir).counters.review_cycles, maxReviewCycles);

    assert.throws(() => beginStage(specDir, 'review'), /terminal status|Max review cycles/);
    assert.throws(() => beginStage(specDir, 'impl', { mode: 'fix' }), /terminal status/);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('QA gate guards production writes, handles validate failures, and caps QA cycles', () => {
  const { repoRoot, boot } = initSpecPack();
  try {
    const specDir = boot.spec_dir;
    prepareImplReady(specDir);
    beginStage(specDir, 'review');
    writeArtifact(specDir, '04-review.md', reviewDoc('CW-950', 'approved'));
    gateSpecPack(specDir, { stage: 'review', gitStatus: () => [] });

    beginStage(specDir, 'qa');
    writeArtifact(specDir, '05-qa.md', qaDoc('CW-950', 'pass'));
    const forbidden = gateSpecPack(specDir, {
      stage: 'qa',
      gitStatus: () => ['backend/src/reports/csv.ts'],
      commandRunner: makeRunner(),
    });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.outcome, 'contract_error');
    assert.match(forbidden.errors.join('\n'), /production source code/);

    const validateFailed = gateSpecPack(specDir, {
      stage: 'qa',
      gitStatus: () => [],
      commandRunner: makeRunner([], 1),
    });
    assert.equal(validateFailed.ok, false);
    assert.equal(validateFailed.outcome, 'validate_failed');
    assert.equal(getStatus(specDir).next_action, 'send_qa_fix');

    const passed = gateSpecPack(specDir, {
      stage: 'qa',
      gitStatus: () => [],
      commandRunner: makeRunner(),
    });
    assert.equal(passed.ok, true, JSON.stringify(passed));
    assert.equal(getStatus(specDir).next_action, 'finalize');

    // A fresh ticket that fails QA twice stops at the configured cap after the implementer fixes it.
    const second = initSpecPack();
    try {
      const secondDir = second.boot.spec_dir;
      prepareImplReady(secondDir);
      beginStage(secondDir, 'review');
      writeArtifact(secondDir, '04-review.md', reviewDoc('CW-950', 'approved'));
      gateSpecPack(secondDir, { stage: 'review', gitStatus: () => [] });

      const maxQaCycles = getStatus(secondDir).limits.max_qa_cycles;

      // QA ciclo 1: falla → send_implementer_fix (dentro del límite).
      beginStage(secondDir, 'qa');
      writeArtifact(secondDir, '05-qa.md', qaDoc('CW-950', 'fail', 1));
      assert.equal(
        gateSpecPack(secondDir, { stage: 'qa', gitStatus: () => [], commandRunner: makeRunner() })
          .next_action,
        'send_implementer_fix',
      );
      beginStage(secondDir, 'impl', { mode: 'fix' });
      writeArtifact(secondDir, '03-impl.md', implDoc('CW-950', 2));
      assert.equal(
        gateSpecPack(secondDir, { stage: 'impl', commandRunner: makeRunner() }).next_action,
        'run_qa',
      );

      // QA ciclo 2: aún dentro del límite → FIX_REQUESTED, no decisión humana todavía.
      beginStage(secondDir, 'qa');
      writeArtifact(secondDir, '05-qa.md', qaDoc('CW-950', 'fail', 2));
      assert.equal(
        gateSpecPack(secondDir, { stage: 'qa', gitStatus: () => [], commandRunner: makeRunner() })
          .next_action,
        'send_implementer_fix',
      );
      assert.equal(getStatus(secondDir).status, 'FIX_REQUESTED');
      assert.equal(getStatus(secondDir).counters.qa_cycles, 2);
      beginStage(secondDir, 'impl', { mode: 'fix' });
      writeArtifact(secondDir, '03-impl.md', implDoc('CW-950', 3));
      assert.equal(
        gateSpecPack(secondDir, { stage: 'impl', commandRunner: makeRunner() }).next_action,
        'run_qa',
      );

      // QA ciclo 3: se agota el límite configurado → human_decision.
      beginStage(secondDir, 'qa');
      writeArtifact(secondDir, '05-qa.md', qaDoc('CW-950', 'fail', 3));
      const capped = gateSpecPack(secondDir, {
        stage: 'qa',
        gitStatus: () => [],
        commandRunner: makeRunner(),
      });
      assert.equal(capped.next_action, 'human_decision');
      assert.equal(getStatus(secondDir).status, 'NEEDS_HUMAN_REVIEW');
      assert.equal(getStatus(secondDir).counters.qa_cycles, maxQaCycles);
    } finally {
      fs.rmSync(second.repoRoot, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('bindOrca records run, worktree selector, workers, and commits for resume', () => {
  const { repoRoot, boot } = initSpecPack();
  try {
    const specDir = boot.spec_dir;
    bindOrca(specDir, {
      runId: 'run_abc123',
      worktreeSelector: 'path:/tmp/contawave-wt-cw-950',
    });
    bindOrca(specDir, {
      role: 'implementer',
      taskId: 'task_impl',
      dispatchId: 'dispatch:impl-1',
    });
    bindOrca(specDir, {
      role: 'implementer',
      taskId: 'task_impl',
      dispatchId: 'dispatch:impl-1',
    });
    bindOrca(specDir, { commitStage: 'impl', commitSha: 'abc1234' });

    const status = getStatus(specDir);
    assert.equal(status.orca.run_id, 'run_abc123');
    assert.equal(status.orca.worktree_selector, 'path:/tmp/contawave-wt-cw-950');
    assert.deepEqual(status.orca.workers.implementer, ['dispatch:impl-1']);
    assert.equal(status.orca.current.role, 'implementer');
    assert.equal(status.orca.commits.impl, 'abc1234');
    assert.throws(
      () => bindOrca(specDir, { commitStage: 'impl', commitSha: 'not-a-sha' }),
      /Invalid commit SHA/,
    );
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});
