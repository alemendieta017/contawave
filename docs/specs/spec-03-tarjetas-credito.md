# Spec 03: Tarjetas de Crédito — Índice Oficial

> **Estado:** Consolidado y particionado en Spec Padre + Sub-Specs y evoluciones (`03B`, `03C`, `03D`).  
> **Carpeta oficial:** [`docs/specs/spec-03-tarjetas-credito/`](./spec-03-tarjetas-credito/00-spec-padre.md)  
> **Mockup HTML oficial:** [`docs/mocks/tarjetas-credito-mock.html`](../mocks/tarjetas-credito-mock.html)

## Principio Rector de Producto (Modelo Mental — leer antes de diseñar o tocar Tarjetas)

Tarjetas de Crédito **NO** es un módulo burocrático ni un sistema paralelo que le invente tareas de auditoría al usuario. Son **4 ayudas puntuales encima de una cuenta común de Pasivo en el Libro Diario**:

1. **Debajo es una cuenta común de deuda (Pasivo):** cada compra suma deuda, cada pago resta deuda y cada ajuste suma o resta un delta contra una categoría (`Otros`, etc.) o `Capital`. **El Libro Diario manda y recalcula todo en cascada y en silencio.**
2. **Cortes por fecha (Extractos):** agrupa los movimientos entre una fecha de cierre y la siguiente para mostrar cuánto viene en el resumen del mes y cuándo vence.
3. **Cuotas:** cuando hay una compra financiada, proyecta cuánto cae en cada resumen futuro sin duplicar el gasto.
4. **Cierre rápido + Plan de Pagos:** deja confirmar fechas del resumen, cargar comisiones/intereses del banco, ajustar el saldo actual si no coincide con el banco y planificar cuánto pagar cada mes.

**Regla anti-sobreingeniería:** el usuario quiere operar fluido y conciliar su saldo actual en un paso (igual que en cualquier cuenta de efectivo o banco). **Prohibido** agregar flags de revisión retroactiva (`needs_review`), acoplamientos desde `ledger` hacia `credit-cards` o alertas que obliguen al usuario a volver sobre meses pasados.

---

## Mapa de Specs de Tarjetas de Crédito

1. **Spec Padre:** [`spec-03-tarjetas-credito/00-spec-padre.md`](./spec-03-tarjetas-credito/00-spec-padre.md) — Arquitectura de cuenta corriente continua derivada del Libro Diario, separación estricta Pagos vs. Reintegros, contrato `account.capabilities`, modelo de tablas y hoja de ruta.
2. **Sub-Spec 01:** [`spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md`](./spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md) — Core de tarjetas, `account.capabilities`, onboarding (`Nueva` / `Ya la vengo usando`), motor continuo de extractos, _Transacción Rápida_ (1 pago y N cuotas `A1`), pagos, reintegros y vistas `/credit-cards` + `/credit-cards/[id]`.
3. **Sub-Spec 02:** [`spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) — Página dedicada `/credit-cards/[id]/statements/[period]`, cierre/re-edición, `Pasar al próximo`, ausencia prolongada (`Cerrar último extracto` / `Cerrado al día`), y **Decaimiento** / **Anulación** de planes en cuotas. _(La sección de `needs_review` queda reemplazada por Spec 03D.)_
4. **Sub-Spec 03:** [`spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md`](./spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md) — `Planificación de Pagos` (12 meses, sin tasa rotativa artificial), `CreditCardCashFlowAdapter` + absorción Q2 anti-doble-conteo en Rolling Forecast, y Puente UX en _Presupuestos Q4_.
5. **Spec 03B:** [`spec-03b-tarjetas-credito-evolucion/00-spec-padre.md`](./spec-03b-tarjetas-credito-evolucion/00-spec-padre.md) — Evolución de onboarding en 4 datos, reclasificación desde saldo inicial, edición de tarjeta y ajuste de saldo unificado.
6. **Spec 03C:** [`spec-03c-tarjetas-credito-planificacion-y-ajustes.md`](./spec-03c-tarjetas-credito-planificacion-y-ajustes.md) — Adelantos de pago en planificación, ajustes manuales y mejoras UX de borrado.
7. **Spec 03D:** [`spec-03d-eliminar-needs-review.md`](./spec-03d-eliminar-needs-review.md) — Eliminación total de `needs_review`, `NEEDS_REVIEW`, `last_closed_total` y `CreditCardReviewPort` para consolidar el recálculo silencioso desde el Libro Diario.
