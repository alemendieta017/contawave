# Spec 03: Tarjetas de Crédito — Índice Oficial

> **Estado:** Consolidado y particionado en Spec Padre + 3 Sub-Specs incrementales (patrón `spec-02b`).  
> **Carpeta oficial:** [`docs/specs/spec-03-tarjetas-credito/`](./spec-03-tarjetas-credito/00-spec-padre.md)  
> **Mockup HTML oficial:** [`docs/mocks/tarjetas-credito-mock.html`](../mocks/tarjetas-credito-mock.html)

Este documento ha sido reemplazado por la especificación consolidada que absorbe las decisiones de revisión del mockup UX ([`spec-03-decisiones-mockup-y-ux.md`](./spec-03-decisiones-mockup-y-ux.md)) y la entrevista de diseño arquitectónico:

1. **Spec Padre:** [`spec-03-tarjetas-credito/00-spec-padre.md`](./spec-03-tarjetas-credito/00-spec-padre.md) — Arquitectura de cuenta corriente continua derivada del Libro Diario, separación estricta Pagos vs. Reintegros, contrato `account.capabilities`, modelo de 6 tablas, estados derivados y hoja de ruta.
2. **Sub-Spec 01:** [`spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md`](./spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md) — Core de tarjetas, `account.capabilities`, onboarding (`Nueva` / `Ya la vengo usando`), motor continuo de extractos, _Transacción Rápida_ (1 pago y N cuotas `A1`), pagos, reintegros y vistas `/credit-cards` + `/credit-cards/[id]`.
3. **Sub-Spec 02:** [`spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) — Página dedicada `/credit-cards/[id]/statements/[period]`, cierre/re-edición, `Pasar al próximo`, `needs_review` retroactivo, ausencia prolongada (`Cerrar último extracto` / `Cerrado al día`), y **Decaimiento** / **Anulación** de planes en cuotas.
4. **Sub-Spec 03:** [`spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md`](./spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md) — `Planificación de Pagos` (12 meses, sin tasa rotativa artificial), `CreditCardCashFlowAdapter` + absorción Q2 anti-doble-conteo en Rolling Forecast, y Puente UX en _Presupuestos Q4_.
