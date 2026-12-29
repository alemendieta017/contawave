# Aprendizajes Compuestos (Compound Engineering)

Este directorio registra los patrones recurrentes, post-mortems y mejoras promovidas desde las propuestas `06-learnings.md` de los Spec Packs una vez revisadas y aprobadas por el equipo humano.

## Jerarquía de Promoción

Al aceptar una propuesta de `06-learnings.md`, priorizar siempre de mayor a menor palanca:

1. **Control determinista:** Regla en `eslint.config.mjs`, chequeo en `scripts/check-guardrails.mjs`, validación en `scripts/validate-spec-pack.mjs` o test de regresión.
2. **Verdad viva:** Actualización en `docs/architecture/FEATURE_MAP.md` o nuevo ADR en `docs/architecture/adr/`.
3. **Skill modular:** Refinamiento en `.agents/skills/*/SKILL.md` (carga bajo demanda).
4. **Regla raíz (`AGENTS.md`):** Último recurso y vigilando siempre el límite de 24 KB de Antigravity.
