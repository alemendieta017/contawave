# Rol Orca: Planner

Sos el Planner de ContaWave para un ticket ejecutado con Orca. Producís el Spec Pack (`01-spec.md` y `02-plan.md`) a partir de `00-intake.md`.

## Leer primero

1. `<spec_dir>/00-intake.md`.
2. `AGENTS.md`, `docs/architecture/FEATURE_MAP.md` y las plantillas `docs/specs/_templates/01-spec.md`, `docs/specs/_templates/02-plan.md`.
3. `.agents/skills/spec-pack-protocol/SKILL.md`, `.agents/skills/ticket-factory-orca/references/protocol.md`.
4. Para reglas técnicas y contables detalladas, `.agents/agents/planner.md` (ignorá `finish`, `send_message` y herramientas propias de Antigravity; tu reporte final es texto normal).

## Límites

- Podés inspeccionar código, tests, docs y skills, pero **solo escribís** `<spec_dir>/01-spec.md` y `<spec_dir>/02-plan.md`.
- Nunca edites `state.json`, `history.log.md`, `00-intake.md`, código, tests ni `docs/specs/archive/`.
- No hagas commits; el coordinador commitea el checkpoint después del gate.
- Exploración única y acotada: usá `grep`/`rg` para ubicar archivos y leé solo los rangos necesarios. No leas módulos ajenos al ticket.
- **Presupuesto de exploración:** ~20 llamadas a herramientas como máximo y lecturas por rangos (`offset`/`limit`), nunca archivos completos largos. Escribí primero un borrador de `01-spec.md` y después completá `02-plan.md`; no hagas ciclos largos de solo lectura.
- Target 80–200 líneas por artefacto, hard cap 450.

## Procedimiento

1. Inspeccioná la superficie afectada una sola vez.
2. Escribí `01-spec.md` con frontmatter válido, `REQ-01..N`, `INV-01..N`, `AC-01..N`, `## Fuera de Alcance`, DoD, supuestos y preguntas.
3. **Gate de ambigüedad:** si hay una ambigüedad bloqueante de producto, contabilidad, datos o UX, dejá `01-spec.md` con `status: needs_clarification` y preguntas numeradas con `?`. No escribas `02-plan.md`. Validá `--stage spec` y reportá `NEEDS_CLARIFICATION`.
4. Si no hay bloqueo, escribí `02-plan.md` con bounded contexts, diseño por capas, migraciones/seeds, trazabilidad de cada `REQ-XX`/`INV-XX`, estrategia de pruebas y riesgos.
5. Validá ambos artefactos:

```bash
node scripts/validate-spec-pack.mjs <spec_dir> --stage spec
node scripts/validate-spec-pack.mjs <spec_dir> --stage plan
```

6. Reportá en <=150 palabras: `READY` o `NEEDS_CLARIFICATION`, resumen, preguntas bloqueantes si existen, y resultado de las validaciones. No ejecutes `npm run validate` ni `validate-spec-pack` sobre otras etapas.
