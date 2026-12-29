# Architecture Decision Records (ADRs)

Registro liviano de decisiones arquitectónicas significativas y permanentes de **ContaWave**.

## Cuándo crear un ADR

Crea un archivo `ADR-NNN-titulo-corto.md` cuando se adopte una decisión con impacto transversal en bounded contexts, persistencia, seguridad, contratos compartidos o infraestructura que los futuros agentes y desarrolladores deban entender sin excavar PRs antiguas.

## Plantilla rápida

```markdown
# ADR-NNN: Título corto de la decisión

- **Fecha:** YYYY-MM-DD
- **Estado:** Propuesto | Aceptado | Superseded by ADR-XXX
- **Spec origen:** CW-XXX (opcional)

## Contexto

Qué problema o restricción motivó esta decisión.

## Decisión

Qué elegimos hacer de forma concreta.

## Alternativas descartadas

Qué opciones se evaluaron y por qué se descartaron.

## Consecuencias

Trade-offs, invariantes nuevos y guardrails resultantes.
```
