# Spec 03: Tarjetas de Crédito — Índice Oficial

> **Estado:** Consolidado y particionado en Spec Padre + Sub-Specs y evoluciones (`03B`, `03C`, `03D`, `03E`).  
> **Carpeta oficial:** [`docs/specs/spec-03-tarjetas-credito/`](./spec-03-tarjetas-credito/00-spec-padre.md)  
> **Mockup HTML oficial:** [`docs/mocks/tarjetas-credito-mock.html`](../mocks/tarjetas-credito-mock.html)

## Principio Rector de Producto (Modelo Mental — leer antes de diseñar o tocar Tarjetas)

Tarjetas de Crédito **NO** es un módulo burocrático ni un sistema paralelo que le invente tareas de auditoría al usuario. Son **4 ayudas puntuales encima de una cuenta común de Pasivo en el Libro Diario**, respetando estrictamente los **dos universos** de ContaWave (**Pasado hasta hoy = Libro Diario**; **Futuro = Caja Proyectada**, jamás asientos futuros en el Libro Diario):

1. **Debajo es una cuenta común de deuda (Pasivo):** cada compra suma deuda, cada pago resta deuda y cada ajuste suma o resta un delta contra una categoría (`Otros`, etc.) o `Capital`. **El Libro Diario manda y recalcula todo en cascada y en silencio.**
2. **Cortes automáticos por fecha (Resúmenes):** agrupa los movimientos entre una fecha de cierre y la siguiente. Los resúmenes cierran solos por calendario sin ceremonia obligatoria.
3. **Cuotas autónomas:** las compras financiadas proyectan vencimientos futuros en Caja Proyectada; cuando llega la fecha de cierre de una cuota con interés (`<= hoy`), su interés entra automáticamente al Libro Diario (Just-In-Time por usuario, sin cronjobs) y queda libremente editable en el Diario.
4. **Ajuste rápido + Plan de Pagos:** el usuario solo "corrige el rumbo" cuando quiere (ajustar fechas del resumen, cargar comisiones del banco, ajustar saldo contra el banco o planificar cuánto pagar cada mes).

**Regla anti-sobreingeniería:** el usuario quiere operar fluido y ajustar su saldo actual en un paso (igual que en cualquier cuenta de efectivo o banco). **Prohibido** agregar flags de revisión retroactiva (`needs_review`), acoplamientos desde `ledger` hacia `credit-cards`, ceremonias obligatorias de cierre (`PENDING_CLOSE` / `catch-up`) o alertas que obliguen al usuario a volver sobre meses pasados.

---

## Mapa de Specs de Tarjetas de Crédito

1. **Spec Padre:** [`spec-03-tarjetas-credito/00-spec-padre.md`](./spec-03-tarjetas-credito/00-spec-padre.md) — Arquitectura de cuenta corriente continua derivada del Libro Diario, separación estricta Pagos vs. Reintegros, contrato `account.capabilities`, modelo de tablas y hoja de ruta.
2. **Sub-Spec 01:** [`spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md`](./spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md) — Core de tarjetas, `account.capabilities`, onboarding (`Nueva` / `Ya la vengo usando`), motor continuo de extractos, _Transacción Rápida_ (1 pago y N cuotas `A1`), pagos, reintegros y vistas `/credit-cards` + `/credit-cards/[id]`.
3. **Sub-Spec 02:** [`spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) — Página dedicada `/credit-cards/[id]/statements/[period]`, `Pasar al próximo`, y diseño histórico de cierre/catch-up/cuotas avanzadas _(reemplazado en sus partes de `needs_review` por Spec 03D y en cierre obligatorio / catch-up / terminación avanzada por Spec 03E)_.
4. **Sub-Spec 03:** [`spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md`](./spec-03-tarjetas-credito/03-planificacion-pagos-y-rolling-forecast.md) — `Planificación de Pagos` (12 meses, sin tasa rotativa artificial), `CreditCardCashFlowAdapter` + absorción Q2 anti-doble-conteo en Rolling Forecast, y Puente UX en _Presupuestos Q4_.
5. **Spec 03B:** [`spec-03b-tarjetas-credito-evolucion/00-spec-padre.md`](./spec-03b-tarjetas-credito-evolucion/00-spec-padre.md) — Evolución de onboarding en 4 datos, reclasificación desde saldo inicial, edición de tarjeta y ajuste de saldo unificado.
6. **Spec 03C:** [`spec-03c-tarjetas-credito-planificacion-y-ajustes.md`](./spec-03c-tarjetas-credito-planificacion-y-ajustes.md) — Adelantos de pago en planificación, ajustes manuales y mejoras UX de borrado.
7. **Spec 03D:** [`spec-03d-eliminar-needs-review.md`](./spec-03d-eliminar-needs-review.md) — Eliminación total de `needs_review`, `NEEDS_REVIEW`, `last_closed_total` y `CreditCardReviewPort` para consolidar el recálculo silencioso desde el Libro Diario.
8. **Spec 03E:** [`spec-03e-tarjetas-autonomas-y-simplificacion.md`](./spec-03e-tarjetas-autonomas-y-simplificacion.md) — Tarjetas autónomas por calendario (`OPEN`/`CLOSED`/`INACTIVE`), auto-asiento Just-In-Time de intereses de cuotas vencidas (`<= hoy`, editables libremente en el Libro Diario), vista liviana _Ajustar resumen_, terminación unificada _Cancelar cuotas pendientes_ y regla limpia de Eliminar vs. Archivar.
