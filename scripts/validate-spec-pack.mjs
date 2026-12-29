import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_STAGE_LINES = 450;

export const STAGE_CONFIG = {
  intake: {
    file: '00-intake.md',
    allowedStatuses: ['ready'],
    requiredHeadings: ['Descripción Original', 'Metadatos del Origen'],
  },
  spec: {
    file: '01-spec.md',
    allowedStatuses: ['ready', 'needs_clarification'],
    requiredHeadings: [
      'Problema y Objetivo',
      'Requisitos Funcionales',
      'Invariantes de Dominio y Contables',
      'Criterios de Aceptación',
      'Fuera de Alcance',
      'Definition of Done',
      'Supuestos y Preguntas Bloqueantes',
    ],
  },
  plan: {
    file: '02-plan.md',
    allowedStatuses: ['ready'],
    requiredHeadings: [
      'Bounded Contexts y Superficie Impactada',
      'Diseño por Capas',
      'Persistencia, Migraciones y Seeds',
      'Trazabilidad y Plan de Tareas',
      'Estrategia de Pruebas',
      'Riesgos y Decisiones de Diseño',
    ],
  },
  impl: {
    file: '03-impl.md',
    allowedStatuses: ['ready'],
    requiredHeadings: [
      'Resumen Ejecutivo',
      'Mapa de Cambios',
      'Migraciones, Seeds y Configuración',
      'Desviaciones del Plan',
      'Evidencia de Validación',
    ],
  },
  review: {
    file: '04-review.md',
    allowedStatuses: ['approved', 'changes_requested'],
    requiredHeadings: ['Eje 1: Standards', 'Eje 2: Spec Compliance', 'Veredicto Consolidado'],
  },
  qa: {
    file: '05-qa.md',
    allowedStatuses: ['pass', 'fail'],
    requiredHeadings: [
      'Matriz de Verificación',
      'Edge Cases y Pruebas Adversarias Adicionales',
      'Tests Automatizados Añadidos',
      'Verificación Visual y de Navegador',
      'Defectos Encontrados',
    ],
  },
  learnings: {
    file: '06-learnings.md',
    allowedStatuses: ['ready'],
    requiredHeadings: [
      'Resumen de Fricciones del Ciclo',
      'Propuestas de Guardrails Deterministas',
      'Propuestas para Verdad Viva y ADRs',
      'Propuestas para Skills y Reglas',
    ],
  },
};

const REQUIRED_FRONTMATTER_KEYS = [
  'spec_id',
  'stage',
  'schema_version',
  'status',
  'author_agent',
  'updated_at',
];

const PLACEHOLDER_PATTERNS = [
  /\bTBD\b/,
  /\bTODO\b/,
  /<completar>/i,
  /<título[^>]*>/i,
  /<requisito[^>]*>/i,
  /<descripción[^>]*>/i,
  /<precondición>/i,
];

function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseFrontmatter(content) {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { frontmatter: null, body: content };
  }
  const endIndex = lines.slice(1).findIndex((line) => line.trim() === '---');
  if (endIndex === -1) {
    return { frontmatter: null, body: content };
  }
  const rawMeta = lines.slice(1, endIndex + 1);
  const frontmatter = {};
  for (const line of rawMeta) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1);
    frontmatter[key] = stripQuotes(rawVal);
  }
  const body = lines.slice(endIndex + 2).join('\n');
  return { frontmatter, body };
}

export function extractSections(body) {
  const sections = new Map();
  let currentHeading = null;
  let buffer = [];

  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      if (currentHeading !== null) {
        sections.set(currentHeading, buffer.join('\n').trim());
      }
      currentHeading = line.slice(3).trim();
      buffer = [];
    } else if (currentHeading !== null) {
      buffer.push(line);
    }
  }
  if (currentHeading !== null) {
    sections.set(currentHeading, buffer.join('\n').trim());
  }
  return sections;
}

export function extractIds(text, prefix) {
  const pattern = new RegExp(`\\b${prefix}-\\d+\\b`, 'g');
  const matches = text.match(pattern) ?? [];
  return [...new Set(matches)].sort();
}

function findSectionContent(sections, prefix) {
  for (const [heading, content] of sections.entries()) {
    if (heading === prefix || heading.startsWith(prefix)) {
      return content;
    }
  }
  return null;
}

function validateStateJson(specDir, errors) {
  const statePath = path.join(specDir, 'state.json');
  if (!fs.existsSync(statePath)) {
    errors.push('Missing required state.json in spec pack.');
    return null;
  }
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const requiredKeys = [
      'schema_version',
      'spec_id',
      'slug',
      'status',
      'current_stage',
      'feature_branch',
      'stages',
      'counters',
    ];
    for (const key of requiredKeys) {
      if (state[key] === undefined || state[key] === null || state[key] === '') {
        errors.push(`state.json: missing required field "${key}".`);
      }
    }
    return state;
  } catch (err) {
    errors.push(`state.json: invalid JSON (${err.message}).`);
    return null;
  }
}

function validateFrontmatter(stage, fileName, frontmatter, state, errors) {
  const config = STAGE_CONFIG[stage];
  if (!frontmatter) {
    errors.push(`${fileName}: missing or unclosed YAML frontmatter block.`);
    return;
  }
  for (const key of REQUIRED_FRONTMATTER_KEYS) {
    if (!frontmatter[key]) {
      errors.push(`${fileName}: missing frontmatter key "${key}".`);
    }
  }
  if (frontmatter.stage && frontmatter.stage !== stage) {
    errors.push(`${fileName}: frontmatter stage "${frontmatter.stage}" must equal "${stage}".`);
  }
  if (frontmatter.status && !config.allowedStatuses.includes(frontmatter.status)) {
    errors.push(
      `${fileName}: invalid status "${frontmatter.status}" (expected one of: ${config.allowedStatuses.join(', ')}).`,
    );
  }
  if (state?.spec_id && frontmatter.spec_id && frontmatter.spec_id !== state.spec_id) {
    errors.push(
      `${fileName}: spec_id "${frontmatter.spec_id}" does not match state.json "${state.spec_id}".`,
    );
  }
}

function validateSectionsAndPlaceholders(stage, fileName, content, body, errors) {
  const config = STAGE_CONFIG[stage];
  const lineCount = content.split(/\r?\n/).length;
  if (lineCount > MAX_STAGE_LINES) {
    errors.push(
      `${fileName}: exceeds line budget (${lineCount} > ${MAX_STAGE_LINES} lines). Keep artifacts concise.`,
    );
  }

  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern.test(body)) {
      errors.push(`${fileName}: contains unresolved template placeholder matching ${pattern}.`);
    }
  }

  const sections = extractSections(body);
  for (const heading of config.requiredHeadings) {
    const sectionText = findSectionContent(sections, heading);
    if (sectionText === null) {
      errors.push(`${fileName}: missing required section "## ${heading}".`);
    } else if (sectionText.length < 5) {
      errors.push(`${fileName}: section "## ${heading}" is empty or too short.`);
    }
  }
  return sections;
}

function validateSpecStageRules(frontmatter, body, sections, errors) {
  if (extractIds(body, 'REQ').length === 0) {
    errors.push('01-spec.md: must define at least one numbered requirement (e.g., REQ-01).');
  }
  if (extractIds(body, 'AC').length === 0) {
    errors.push('01-spec.md: must define at least one acceptance criterion (e.g., AC-01).');
  }
  if (frontmatter?.status === 'needs_clarification') {
    const qSection = findSectionContent(sections, 'Supuestos y Preguntas Bloqueantes') ?? '';
    if (!qSection.includes('?')) {
      errors.push(
        '01-spec.md: status is "needs_clarification" but no blocking question ("?") was listed.',
      );
    }
  }
}

function assertAllIdsReferenced(requiredIds, body, fileName, kindLabel, errors) {
  for (const id of requiredIds) {
    if (!body.includes(id)) {
      errors.push(`${fileName}: missing ${kindLabel} for "${id}" from 01-spec.md.`);
    }
  }
}

function validateCrossStageRules(specDir, stage, frontmatter, body, sections, errors) {
  if (stage === 'spec') {
    validateSpecStageRules(frontmatter, body, sections, errors);
    return;
  }

  const specPath = path.join(specDir, '01-spec.md');
  if (!fs.existsSync(specPath)) return;
  const specText = fs.readFileSync(specPath, 'utf8');

  if (stage === 'plan') {
    const requiredIds = [...extractIds(specText, 'REQ'), ...extractIds(specText, 'INV')];
    assertAllIdsReferenced(requiredIds, body, '02-plan.md', 'traceability reference', errors);
  } else if (stage === 'qa') {
    const requiredIds = [...extractIds(specText, 'AC'), ...extractIds(specText, 'INV')];
    assertAllIdsReferenced(requiredIds, body, '05-qa.md', 'QA verification coverage', errors);
  }
}

export function validateStageFile(specDir, stage, state) {
  const config = STAGE_CONFIG[stage];
  if (!config) {
    return [`Unknown stage "${stage}". Valid stages: ${Object.keys(STAGE_CONFIG).join(', ')}`];
  }
  const filePath = path.join(specDir, config.file);
  if (!fs.existsSync(filePath)) {
    return [`Missing stage artifact "${config.file}" for stage "${stage}".`];
  }

  const errors = [];
  const content = fs.readFileSync(filePath, 'utf8');
  const { frontmatter, body } = parseFrontmatter(content);
  validateFrontmatter(stage, config.file, frontmatter, state, errors);
  const sections = validateSectionsAndPlaceholders(stage, config.file, content, body, errors);
  validateCrossStageRules(specDir, stage, frontmatter, body, sections, errors);
  return errors;
}

export function validateSpecPack(specDir, options = {}) {
  const resolvedDir = path.resolve(specDir);
  const errors = [];

  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    return {
      ok: false,
      specDir: resolvedDir,
      checkedStages: [],
      errors: [`Spec pack directory not found: ${resolvedDir}`],
    };
  }

  const state = validateStateJson(resolvedDir, errors);
  const stagesToCheck = options.stage
    ? [options.stage]
    : Object.keys(STAGE_CONFIG).filter((stage) =>
        fs.existsSync(path.join(resolvedDir, STAGE_CONFIG[stage].file)),
      );

  for (const stage of stagesToCheck) {
    errors.push(...validateStageFile(resolvedDir, stage, state));
  }

  return {
    ok: errors.length === 0,
    specDir: resolvedDir,
    checkedStages: stagesToCheck,
    errors,
  };
}

function parseCliArgs(argv) {
  const parsed = { specDir: null, stage: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--stage') {
      parsed.stage = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (!arg.startsWith('--') && !parsed.specDir) {
      parsed.specDir = arg;
    }
  }
  return parsed;
}

function runCli() {
  const { specDir, stage, json } = parseCliArgs(process.argv.slice(2));
  if (!specDir) {
    console.error(
      'Usage: node scripts/validate-spec-pack.mjs <spec-pack-dir> [--stage <stage>] [--json]',
    );
    process.exit(2);
  }
  const result = validateSpecPack(specDir, { stage });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `Spec pack valid (${result.checkedStages.join(', ') || 'state only'}): ${result.specDir}`,
    );
  } else {
    console.error(`Spec pack validation failed (${result.errors.length} error(s)):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
