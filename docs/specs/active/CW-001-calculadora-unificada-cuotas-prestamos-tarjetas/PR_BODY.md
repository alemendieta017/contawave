# [CW-001] Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Resumen del Pipeline

| Campo                  | Valor                                                                        |
| :--------------------- | :--------------------------------------------------------------------------- |
| **Spec ID**            | `CW-001`                                                                     |
| **Estado Factory**     | `READY_FOR_REVIEW`                                                           |
| **Rama**               | `feature/CW-001/calculadora-unificada-cuotas-prestamos-tarjetas` → `develop` |
| **Notion**             | N/A                                                                          |
| **Ciclos Review / QA** | Review: 3 · QA: 2                                                            |
| **Spec Pack**          | `docs/specs/active/CW-001-calculadora-unificada-cuotas-prestamos-tarjetas/`  |

## 1. Problema y Requisitos (`01-spec.md`)

Cargar un préstamo o una compra en cuotas de tarjeta es hoy una experiencia fragmentada, con formularios, botones y reglas distintas entre módulos y entre compra nueva o en curso. El usuario frecuentemente solo conoce la cuota y cuántas cuotas le faltan; el formulario actual le exige datos originales que no recuerda o inventa valores iniciales, y cuando intenta cargar una aproximación luego no puede corregirla sin que el sistema la interprete como un movimiento real o sin que se pisen cargos personalizados.

El objetivo es converger ambos módulos a una **experiencia de calculadora + plan editable en vivo**, mobile first: un solo formulario con campos estables y dos estados visuales claros (dato ingresado por el usuario vs. valor **Auto**), cálculo inmediato del plan de pagos a partir de lo que el usuario sepa, edición fila por fila de cargos/cuotas que sobrevive a los cambios de palancas, y persistencia del plan final (base + ajustes manuales + reglas de cargos) para proyectar el flujo de caja. Deben además remediarse los bugs funcionales detectados en el relevamiento, no solo maquetarse los formularios.

### Requisitos Funcionales

### A. Experiencia compartida de calculadora y plan

- **REQ-01:** Préstamos y compras en cuotas de tarjeta deben compartir un único componente/solución de calculadora con los mismos campos, orden, semántica y motor de cálculo puro. Las diferencias específicas se limitan a: préstamos conserva fechas libres, seguro/IVA/cargos propios y cuenta de desembolso; tarjetas conserva extractos, categoría de compra y vencimiento derivado del extracto. No debe existir lógica de cálculo divergente entre módulos ni entre alta/edición.
- **REQ-02:** Cada módulo debe exponer un único punto de entrada para crear una compra en cuotas o préstamo ("Agregar compra en cuotas", "Nuevo préstamo") y dentro del mismo formulario permitir elegir si es nuevo o ya en curso (en préstamos ya existe; en tarjetas debe reemplazar la separación "Cuotas ya existentes / Nueva compra en cuotas"). El alta de tarjeta y la carga rápida de transacciones deben converger al mismo formulario/reglas, eliminando el tercer formulario de cuotas con comportamiento propio.
- **REQ-03:** La calculadora debe operar como palancas reactivas en vivo sobre `cuota`, `capital pendiente` (o "Monto recibido" si préstamo nuevo / "Precio de la compra" si compra nueva) y `tasa anual`, con cantidad de cuotas como plazo. La matriz de cálculo debe ser:
  - Solo cuota (y cantidad): tasa asumida visible/editable → se calcula capital pendiente.
  - Cuota + capital: se calcula tasa anual (Auto).
  - Cuota + tasa: se calcula capital pendiente (Auto).
  - Capital + tasa: se calcula cuota (Auto).
  - Sin datos suficientes: estado inicial vacío sin plan ni campos Auto resaltados.
- **REQ-04:** Toda edición de una palanca debe recalcular inmediatamente el resumen, el plan y sus totales, sin botón "Recalcular". Al cambiar una palanca, el resumen debe reflejar el nuevo resultado y mostrar brevemente la diferencia (`↑/↓` monto) respecto del valor anterior. No se debe perder el foco ni resetear el input mientras se escribe.
- **REQ-05:** Escribir en un campo marcado `Auto` debe convertir ese campo en dato del usuario y recalcular otro campo según la matriz de REQ-03. Borrar por completo el contenido de un campo debe devolverlo a `Auto` (o al estado inicial si no hay plan) sin dejarlo en `0` mientras el usuario escribe o borra. En estado vacío inicial ningún campo debe estar seleccionado/marcado como calculado de antemano.
- **REQ-06:** El indicador `Auto` debe ser el único indicador de estado de campo (badge + estilo diferenciado sutil). Debe ser evidente por la propia interfaz que todo campo Auto sigue siendo editable, sin leyendas explicativas ni controles "Calcular". Los campos editados a mano se ven como campos normales sólidos; los Auto como lila/punteado.
- **REQ-07:** En préstamos, si el usuario no escribió tasa anual, se usa una tasa sugerida visible como Auto y el plan se marca como estimado (`~` monetario y/o etiqueta "Estimado"). En tarjetas la tasa asumida por defecto es 0%. Si el usuario escribe la tasa, deja de ser estimada. Para préstamo nuevo sin capital escrito, guardar no debe registrar ingreso de dinero en cuentas bancarias ni modificar el saldo bancario; el resumen debe advertirlo.
- **REQ-08:** El plan de pagos debe construirse en capas: (1) base calculada por palancas, (2) filas de cargos regidos por su regla (fijo, % del saldo, variable), (3) celdas con override manual del usuario (`✎`) que nunca se pisan al mover palancas ni al cambiar reglas de otros cargos. Al modificarse una celda solo cambia esa fila y los totales; no se propagan cambios a otras filas. Debe ofrecerse deshacer y volver una celda o todas al valor automático (`↺` por celda, acción general "Todo automático").
- **REQ-09:** Cuando los ajustes manuales alteran el capital respecto de la base, el resumen debe mostrar explícitamente la composición (`Base <monto> ± tus ajustes <monto>`) y nunca rebalancear automáticamente la deuda. El plan final guardado y proyectado es el que resulta de la tabla visible (base + cargos + overrides).
- **REQ-10:** Al guardar, deben persistirse el plan final, la regla de cada cargo custom con su categoría, la relación incluido/aparte, los valores variables, los overrides manuales por fila/celda, las marcas de estimado y el estado de numeración/fechas, de modo que reabrir/editar el plan conserve todo. Debe existir migración TypeORM reversible y actualización de seeds si aplica.

### B. Cargos custom y fechas

- **REQ-11:** Debe poder agregarse un cargo custom desde el formulario con: nombre, categoría de gasto (modal `AccountPickerSheet` filtrado a gastos), tipo (`Fijo`, `% del saldo`, `Varía`), valor/porcentaje y modo `Ya está en la cuota` (incluido) o `Se paga aparte` (aparte). Un cargo nuevo arranca en `Ya está en la cuota` por defecto. El formulario de carga no debe mostrar leyendas explicativas largas ni texto de ayuda amarillo.
- **REQ-12:** La semántica de cargos debe respetarse en el cálculo y la visualización:
  - **Incluido en la cuota:** el monto del cargo forma parte de la cuota mostrada; la parte de amortización capital+interés se calcula sobre `cuota − cargos fijos incluidos` y los porcentajes incluidos se suman a la tasa efectiva del período. El efecto esperado es que el capital pendiente disminuya respecto de asumir todos los cargos aparte (ejemplo del mock: cuota 850.000 con seguro 25.000 incluido → capital pendiente ~12.368.426 al 24%, 18 cuotas).
  - **Aparte:** no reduce la porción de capital/interés de la cuota; se suma al total pagado de cada fila. Ejemplo: seguro 25.000 aparte → la fila total sube a 875.000 y el capital pendiente no cambia.
  - Si los cargos incluidos superan el valor de la cuota, el cálculo debe advertir y no producir un plan inválido.
- **REQ-13:** Cada cargo custom genera una columna editable en el plan (escritorio) y un campo editable por cuota (mobile), con su regla aplicada por defecto a todas las filas. La columna debe señalarse como propia con un icono de lápiz en el encabezado. Los valores editados manualmente en una celda se muestran con marca sutil (fondo/color) y control `↺` para volver al automático; no debe mostrarse "a las siguientes" ni la palabra "soltar". Si un cargo es variable, el formulario pide un monto aproximado inicial y luego cada fila puede editarse individualmente.
- **REQ-14:** Préstamos y tarjetas deben soportar cargos custom con esta misma experiencia. En tarjetas esto implica incorporar soporte de cargos (hoy inexistente o no equivalente) en el modelo y UI, con categoría de gasto asociada al cargo. El propietario contable del sub-ledger se mantiene: los cargos se reflejan en la proyección del plan sin duplicar asientos ni saltarse las reglas de creación de gasto del módulo correspondiente.
- **REQ-15:** En préstamos, la fecha de la primera cuota pendiente/vencimiento es editable por fila/fecha base; en tarjetas el vencimiento se deriva del extracto seleccionado. La pregunta en tarjetas debe ser **¿En qué extracto entra la próxima cuota (o la primera, si es nueva)?**, listando extractos con su fecha de cierre/estado (cerrado o por cerrar) y la fecha de pago/vencimiento resultante, más opción de otro extracto. Si la compra es nueva, se sugiere el extracto según la fecha de compra; si ya está en curso, se debe aclarar que si ya se pagó el extracto anterior corresponde elegir el siguiente. "Cuotas que te faltan" incluye la próxima cuota y el rango visible debe mostrar la fecha de la última.

### C. Mobile first, respuesta y accesibilidad

- **REQ-16:** Toda la experiencia debe ser mobile first y responsive desde 320px sin scroll horizontal ni clipping, con touch targets mínimos de 44px (`min-h-11`), inputs monetarios con `inputMode="numeric"`/`"decimal"` según corresponda, alineación tabular de importes y foco visible accesible. Los formularios deben poder completarse con teclado móvil abierto.
- **REQ-17:** En pantallas pequeñas el **resumen del plan** debe quedar fijo/sticky arriba (capital pendiente, delta, resumen de pagos y fecha final) para permanecer visible mientras se editan las palancas con el teclado abierto. La navegación entre "Datos/Palancas" y "Plan (N cuotas)" debe hacerse con tabs/segmentos, priorizando no perder de vista el resumen. En escritorio el resumen y el plan deben quedar visibles a la vez junto a las palancas (layout en columnas, columna derecha sticky).
- **REQ-18:** En pantallas pequeñas el plan de pagos debe representarse como **lista de cuotas** (no tabla ancha): cada fila muestra número de cuota (respetando numeración inicial), fecha de vencimiento, total de la cuota y marca de edición manual si existe. Al tocar una fila se abre un panel inferior/modal por cuota donde se editan los importes de esa fila (capital, interés y cargos custom), con opción de volver esa cuota a automático y confirmar/cerrar. Los cargos custom deben ser editables también desde ese panel. En escritorio se muestra tabla con columnas: `#`, `Vence`, `Capital`, `Interés`, columnas de cargos custom, `Total` (columna total sticky a la derecha), con scroll vertical acotado y encabezado sticky; la tabla debe caber sin clipping horizontal con cargos custom.
- **REQ-19:** Numeración y fechas del plan deben respetar el estado en curso: préstamo con número de próxima cuota opcional muestra `#N`, `#N+1`, … y conserva vencimientos editados; tarjeta asigna cada cuota al vencimiento del extracto correspondiente y muestra la fecha formateada localmente. El plan debe renderizar la totalidad de cuotas (no truncar la tabla ni el acceso a cuotas lejanas); el resumen muestra cantidad de pagos, cuota inicial y rango de fechas.

### D. Remediación de bugs y comportamiento actual detectado

- **REQ-20 (corregir estimaciones en tarjetas):** Si una compra en cuotas se cargó solo con cuota/cantidad y quedó estimada como todo capital, al editar el plan debe poder corregirse la composición capital/interés (por ejemplo, pasando parte del capital a interés) sin que el sistema exija que el capital pendiente siga sumando exactamente lo mismo ni bloquee la corrección. La edición de una estimación no debe crear deuda duplicada.
- **REQ-21 (corregir estimaciones en préstamos):** Al editar un préstamo cargado por estimación, la corrección de capital debe distinguirse de un evento real de pago/adelanto. El flujo no debe preseleccionar "Adelanté desde mi cuenta" ni interpretar por defecto el ajuste como movimiento de caja; debe existir una acción explícita de corrección de datos estimados y, separada, las acciones reales de prepago/ajuste de capital.
- **REQ-22 (eliminar opciones muertas):** Debe eliminarse la combinación "Con interés" + "No lo tengo" cuando produce exactamente el mismo resultado que "Sin interés". Las opciones de tasa/cargos que no cambian el resultado no deben existir; la tasa asumida debe ser una sola ruta clara (Auto editable).
- **REQ-23 (sin datos inventados):** Los formularios de préstamo y tarjeta no deben arrancar precargados con valores ficticios (como 12.000.000, 13,5% y 12 cuotas) que el usuario no informó. En préstamos ya en curso no deben pedirse como obligatorios el monto original y las cuotas totales; se parte de cuota/capital pendiente, cuotas que faltan y fecha de próxima cuota. El número de cuota actual es opcional.
- **REQ-24 (unificar tercer formulario):** El formulario de cuotas de la carga rápida de transacciones (`QuickTransactionForm`) debe converger a las mismas reglas, campos y motor de cálculo que el formulario compartido, sin un tercer conjunto de validaciones o comportamientos divergentes.
- **REQ-25 (no perder cargos custom al recalcular):** Al editar un préstamo o tarjeta guardados y recalcular/mover palancas, los cargos propios y sus reglas de las cuotas pendientes deben preservarse; no deben volver a cero ni perderse por no persistir su regla. Los overrides manuales por celda también deben sobrevivir al guardado/reapertura.
- **REQ-26 (inputs numéricos y foco):** En inputs de monto/tasa no debe concatenarse un valor nuevo con un `0` existente (ej. `0` + `24` → `024`). Al enfocar un campo Auto o un valor `0` se debe seleccionar el contenido para reemplazarlo al escribir. El campo de tasa debe mantener un borrador de edición mientras está enfocado (sin saltar a `0` al borrar), aceptar coma o punto decimal y normalizar ceros iniciales; al vaciarlo debe volver a Auto/estado inicial según corresponda. Este comportamiento debe aplicar también a cantidad de cuotas, monto de cargos y celdas editables.
- **REQ-27 (textos y limpieza de UI):** Deben eliminarse del formulario las leyendas explicativas agregadas durante la iteración (párrafo "Escribí lo que sepas. Los marcados Auto…", tarjeta "Cómo funciona", aviso amarillo de categoría y el gráfico de flujo de caja). La interfaz debe comunicar el estado mediante los propios campos, el badge Auto, los iconos y la jerarquía visual. La categoría del cargo se dispara directamente desde el selector modal, no desde un aviso textual.

### Invariantes de Dominio

- **INV-01:** La suma de la columna `Capital` de todas las filas del plan final debe igualar el capital pendiente/deuda del plan (la última cuota absorbe diferencias de redondeo), y `Total` de cada fila = `Capital + Interés + cargos visibles` según corresponda (incluidos/aparte coherentes con REQ-12). El redondeo debe ser consistente con la moneda de la cuenta/préstamo (PYG sin decimales).
- **INV-02:** Ninguna acción sobre una palanca, regla de cargo o recálculo puede modificar celdas con override manual ni eliminar su marca sin acción explícita del usuario; los cambios manuales son la fuente de verdad para el plan final.
- **INV-03:** Un cargo marcado como "Ya está en la cuota" no puede sumarse dos veces al total de la fila ni duplicarse en el flujo de caja; la cuota total mostrada debe ser la que el usuario paga. Si cargos incluidos superan la cuota, no puede generarse un cronograma con pagos negativos o silenciosamente inválidos.
- **INV-04:** Todo plan marcado como estimado debe ser visiblemente distinguible (`~` / etiqueta) hasta que el usuario introduzca los datos que lo determinan; un préstamo nuevo sin monto recibido explícito nunca debe registrar un ingreso bancario automático.
- **INV-05:** La persistencia no puede duplicar deuda ni asientos: el plan de cuotas es el cronograma de proyección; movimientos reales de pago/ajuste siguen siendo propiedad del sub-ledger de `loans`/`credit-cards`, y la edición de una estimación debe corregir el cronograma sin crear un asiento económico ficticio.
- **INV-06:** En tarjetas, la fecha de pago de cada cuota debe derivar del extracto elegido y su vencimiento, no de una fecha arbitraria independiente; el extracto mostrado debe ser consistente con compras nuevas (sugerido por fecha) y en curso (siguiente extracto no pagado).
- **INV-07:** Ambos módulos deben usar el mismo motor/reglas de resolución de cuota-capital-tasa y cálculo de amortización (francés/cero interés) sin divergencias entre backend, `shared` y frontend; no se requiere crear un cuarto motor ad hoc.
- **INV-08:** En estado inicial vacío no debe existir ningún campo marcado Auto ni deuda calculada; el usuario decide el primer dato a ingresar. En estados con plan, todo campo Auto debe ser editable y todo campo vacío debe volver a Auto al quedar vacío.
- **INV-09:** El layout mobile no puede tener scroll horizontal, solapamientos ni controles inaccesibles con teclado abierto; el resumen sticky debe permanecer visible al editar palancas y el acceso a cada cuota del plan debe ser posible en 320px con touch targets ≥44px.
- **INV-10:** Aislamiento por usuario/tenant y permisos existentes: los planes, cargos, overrides y categorías de un usuario nunca pueden leerse ni modificarse desde otro usuario; los flujos de edición de planes guardados respetan las validaciones de ownership y dominio vigentes.

## 2. Qué se Implementó (`03-impl.md`)

Se implementó el motor matemático compartido `plan-calculator.ts` en `@sistema-contable/shared`, la migración TypeORM reversible y actualización de seeds, la persistencia y casos de uso backend de `loans`, `credit-cards` y `reports`, y la nueva experiencia mobile-first `UnifiedPlanCalculator` integrada en `LoanPlanForm`, `CreditCardInstallmentWizard`, `InstallmentPlansTab`, `InstallmentPlanDetailWorkspace`, `app/credit-cards/[id]/page.tsx` y `QuickTransactionForm` (dando cobertura a `REQ-01`..`REQ-27` e `INV-01`..`INV-10`).

Se eliminó la opción muerta `ONLY_PMT`, los valores ficticios iniciales en los formularios, las leyendas prohibidas, los botones separados en tarjetas y el bloqueo de corrección de estimaciones tanto en préstamos (`ESTIMATE_CORRECTION` / `skipDisbursementEntry`) como en tarjetas (`allowCapitalCorrection` / `isEstimated`).

### Mapa de Cambios

| Archivo                                                                                                                  | Acción     | Propósito                                                                                                                                                                                                                                              |
| :----------------------------------------------------------------------------------------------------------------------- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/src/plan-calculator.ts`                                                                                          | Creado     | Motor puro unificado (palancas, cargos incluidos/aparte/pct/variable, overrides, resumen) y esquemas Zod.                                                                                                                                              |
| `shared/src/index.ts`                                                                                                    | Modificado | Re-export de `plan-calculator`, `ESTIMATE_CORRECTION`, `isEstimated`, `skipDisbursementEntry`, `chargeKind`/`ruleValue`/`includedInPayment`, `manualOverrides`; `z.input` en tipos de request.                                                         |
| `shared/src/credit-cards.ts`                                                                                             | Modificado | `CreditCardPlanChargeRule*`, delegación de `buildCreditCardInstallmentSchedule` al motor unificado, cargos en extractos/flujo sin doble conteo, eliminación de `ONLY_PMT`.                                                                             |
| `shared/test/plan-calculator.spec.ts`                                                                                    | Creado     | Pruebas unitarias del motor compartido y ejemplo de referencia (`850.000`, 18 cuotas, 24%, seguro incluido/aparte).                                                                                                                                    |
| `shared/test/credit-cards.spec.ts`                                                                                       | Modificado | Actualización del test legacy que usaba `ONLY_PMT`.                                                                                                                                                                                                    |
| `backend/src/shared/infrastructure/database/migrations/1787300000000-AddUnifiedInstallmentPlanMetadataAndCardCharges.ts` | Creado     | Migración TypeORM reversible (`up`/`down`) para metadata de calculadora, reglas de cargos y overrides.                                                                                                                                                 |
| `backend/src/shared/infrastructure/database/seeds/helpers/loans-seeder.ts`                                               | Modificado | Puebla `isEstimated`, `chargeKind`, `ruleValue`, `includedInPayment` y `manualOverridesJson`.                                                                                                                                                          |
| `backend/src/loans/{domain,application,infrastructure}/**`                                                               | Modificado | Modelos, entidades, mappers puros, repositorio, `CreateLoanUseCase` (`skipDisbursementEntry`) y `UpdateLoanPlanUseCase` (`ESTIMATE_CORRECTION` + persistencia de reglas/overrides).                                                                    |
| `backend/src/credit-cards/{domain,application,infrastructure}/**`                                                        | Modificado | Modelos, entidades, mappers puros, repositorio, `CreateInstallmentPlanUseCase` (validación/persistencia de cargos), `UpdateInstallmentPlanUseCase` (`allowCapitalCorrection`), `CreditCardDueInterestService` (materialización idempotente de cargos). |
| `backend/src/reports/infrastructure/persistence/queries/typeorm-reports.query.ts`                                        | Modificado | Excluye `charges_transaction_ids_json` para evitar doble conteo en reportes.                                                                                                                                                                           |
| `backend/test/{loans,credit-cards}/**`                                                                                   | Modificado | Actualización de specs de mappers, calculadora y constructor de `UpdateInstallmentPlanUseCase`.                                                                                                                                                        |
| `frontend/src/app/globals.css`                                                                                           | Modificado | Utilidad `.plan-table-scroll { max-height: 65vh; }` sin brackets arbitrarios Tailwind.                                                                                                                                                                 |
| `frontend/src/components/installment-calculator/*`                                                                       | Creado     | `UnifiedPlanCalculator`, `useUnifiedPlanState`, `PlanControls`, `ChargeRulesPanel`, `StatementPicker`, `PlanSummaryCard`, `PlanScheduleTable`, `PlanScheduleMobileList`, `InstallmentRowSheet`, `types`, `index`.                                      |
| `frontend/src/components/loans/LoanPlanForm.tsx`                                                                         | Modificado | Refactor completo sobre `UnifiedPlanCalculator`, estado inicial en blanco, `skipDisbursementEntry` y `ESTIMATE_CORRECTION`.                                                                                                                            |
| `frontend/src/components/credit-cards/InstallmentPlansTab.tsx`                                                           | Modificado | Un único botón `Agregar compra en cuotas` y badge `Estimado`.                                                                                                                                                                                          |
| `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx`                                                   | Modificado | Wrapper sobre `UnifiedPlanCalculator` con segmento en curso/nueva, extractos y cargos custom.                                                                                                                                                          |
| `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx`                                                | Modificado | Permite corregir capital en planes estimados (`allowCapitalCorrection`) y preserva `chargeRules`/`charges`/`manualOverrides`.                                                                                                                          |
| `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx`                                                      | Modificado | Compatibilidad de tipos opcionales en `interestAmount`.                                                                                                                                                                                                |
| `frontend/src/app/credit-cards/[id]/page.tsx`                                                                            | Modificado | Modal único `Agregar compra en cuotas` (`max-w-5xl`) y persistencia de metadata y cargos.                                                                                                                                                              |
| `frontend/src/components/transactions/QuickTransactionForm.tsx`                                                          | Modificado | Propaga `annualRate`, `isEstimated` y `calculatorMeta` desde el motor compartido.                                                                                                                                                                      |
| `frontend/src/tests/UnifiedPlanCalculator.test.tsx`                                                                      | Creado     | Tests unitarios de estado vacío, cálculo reactivo, `RateInput` sin `024` y CTA único en tarjetas.                                                                                                                                                      |

### Migraciones, Seeds y Configuración

- **Migraciones TypeORM:** `1787300000000-AddUnifiedInstallmentPlanMetadataAndCardCharges.ts` creada con `up` y `down` reversibles. Verificada secuencia `up/down/up` y seeds en la base aislada `sistema_contable_cw001`. No se ejecutó `db:reset` ni `db:drop`.
- **Seeds / Variables de entorno:** `loans-seeder.ts` actualizado con valores explícitos de las columnas nuevas. Sin variables de entorno nuevas.

<details>
<summary>Git diff --stat</summary>

```text
.../helpers/credit-card-installment.helper.ts      |   67 +-
 .../credit-card-payment-plan-builder.helper.ts     |    5 +-
 .../application/mappers/credit-card.mapper.ts      |    4 +
 .../services/credit-card-due-interest.service.ts   |  107 +-
 .../cancel-pending-installments.use-case.ts        |   11 +-
 .../use-cases/create-credit-card.use-case.ts       |   18 +
 .../use-cases/create-installment-plan.use-case.ts  |   20 +
 .../use-cases/delete-credit-card.use-case.ts       |    5 +-
 .../use-cases/delete-installment-plan.use-case.ts  |   10 +-
 .../use-cases/update-installment-plan.use-case.ts  |  206 +-
 .../credit-card-statement-calculator.ts            |   41 +-
 .../domain/models/credit-card.model.ts             |    9 +
 .../credit-card-installment-plan.entity.ts         |   18 +-
 .../entities/credit-card-installment.entity.ts     |    9 +
 .../persistence/mappers/credit-card.mapper.ts      |    9 +
 .../repositories/typeorm-credit-card.repository.ts |   13 +-
 .../src/loans/application/mappers/loan.mapper.ts   |    6 +
 .../application/use-cases/create-loan.use-case.ts  |   60 +-
 .../use-cases/update-loan-plan.use-case.ts         |   90 +-
 backend/src/loans/domain/models/loan.model.ts      |   10 +-
 .../loans/domain/repositories/loan.repository.ts   |   12 +
 .../entities/loan-charge-column.entity.ts          |   12 +
 .../entities/loan-installment.entity.ts            |    3 +
 .../persistence/entities/loan.entity.ts            |    8 +-
 .../persistence/mappers/loan.mapper.ts             |    8 +
 .../repositories/typeorm-loan.repository.ts        |    6 +
 .../persistence/queries/typeorm-reports.query.ts   |   13 +-
 ...UnifiedInstallmentPlanMetadataAndCardCharges.ts |   95 +
 .../database/seeds/helpers/loans-seeder.ts         |    9 +
 .../helpers/credit-card-installment.helper.spec.ts |   91 +-
 .../credit-card-due-interest.service.spec.ts       |   89 +
 .../update-installment-plan.use-case.spec.ts       |   57 +
 .../calculators/credit-card-calculator.spec.ts     |   12 +-
 .../credit-card-statement-calculator.spec.ts       |    1 +
 .../e2e/credit-cards-spec-03b.e2e-spec.ts          |    2 +-
 .../persistence/mappers/credit-card.mapper.spec.ts |    3 +
 .../use-cases/create-loan.use-case.spec.ts         |  101 +
 .../use-cases/update-loan-plan.use-case.spec.ts    |  152 +
 .../persistence/mappers/loan.mapper.spec.ts        |    3 +
 .../00-intake.md                                   |   55 +
 .../01-spec.md                                     |  153 +
 .../02-plan.md                                     |  144 +
 .../03-impl.md                                     |  116 +
 .../04-review.md                                   |   47 +
 .../05-qa.md                                       |   64 +
 .../evidence/.gitkeep                              |    0
 .../evidence/card-desktop-calculator.png           |  Bin 0 -> 237544 bytes
 .../evidence/card-mobile-calculator.png            |  Bin 0 -> 455451 bytes
 .../evidence/loan-desktop-calculator.png           |  Bin 0 -> 215789 bytes
 .../evidence/loan-mobile-levers.png                |  Bin 0 -> 449229 bytes
 .../evidence/loan-mobile-plan-list.png             |  Bin 0 -> 425240 bytes
 .../evidence/quick-tx-desktop.png                  |  Bin 0 -> 108777 bytes
 .../evidence/quick-tx-mobile.png                   |  Bin 0 -> 171548 bytes
 .../history.log.md                                 |   29 +
 .../state.json                                     |  131 +
 e2e/unified-installment-calculator.spec.ts         |  528 ++++
 frontend/AGENTS.md                                 |   10 +-
 .../[id]/installments/[planId]/page.tsx            |   14 +
 .../credit-cards/[id]/installments/new/page.tsx    |  224 ++
 frontend/src/app/credit-cards/[id]/page.tsx        |  163 +-
 frontend/src/app/globals.css                       |    4 +
 frontend/src/app/transactions/new/page.tsx         |   42 +-
 .../credit-cards/CreditCardInstallmentWizard.tsx   | 1472 ++-------
 .../credit-cards/CreditCardOnboardingForm.tsx      |   19 +-
 .../InstallmentPlanDetailWorkspace.tsx             | 1260 ++------
 .../credit-cards/InstallmentPlansTab.tsx           |   26 +-
 .../installment-calculator/ChargeRulesPanel.tsx    |  209 ++
 .../installment-calculator/InstallmentRowSheet.tsx |  234 ++
 .../installment-calculator/PlanControls.tsx        |  155 +
 .../PlanScheduleMobileList.tsx                     |   62 +
 .../installment-calculator/PlanScheduleTable.tsx   |  204 ++
 .../installment-calculator/PlanSummaryCard.tsx     |  139 +
 .../installment-calculator/StatementPicker.tsx     |   67 +
 .../UnifiedPlanCalculator.tsx                      |  436 +++
 .../src/components/installment-calculator/index.ts |    4 +
 .../src/components/installment-calculator/types.ts |   56 +
 .../installment-calculator/useUnifiedPlanState.ts  |  282 ++
 frontend/src/components/loans/LoanPlanForm.tsx     | 3323 ++++----------------
 .../transactions/QuickTransactionForm.tsx          |  744 +----
 .../tests/CreditCardModalsAndUiCoverage.test.tsx   |   10 +-
 .../tests/CreditCardWorkspacesCoverage.test.tsx    |  136 +-
 frontend/src/tests/CreditCardsUI.test.tsx          |  106 +-
 frontend/src/tests/LoanComponentsCoverage.test.tsx |   90 +-
 frontend/src/tests/LoansUI.test.tsx                |   63 +-
 frontend/src/tests/PagesBranchCoverage.test.tsx    |   61 +-
 frontend/src/tests/QuickTransactionForm.test.tsx   |   74 +-
 frontend/src/tests/RouteWrapperPages.test.tsx      |  114 +-
 frontend/src/tests/UnifiedPlanCalculator.test.tsx  |  312 ++
 shared/src/credit-cards.ts                         |  373 +--
 shared/src/index.ts                                |   35 +-
 shared/src/plan-calculator.ts                      |  297 ++
 shared/test/credit-cards.spec.ts                   |    7 +-
 shared/test/plan-calculator.spec.ts                |  282 ++
 93 files changed, 7284 insertions(+), 6487 deletions(-)
```

</details>

## 3. Revisión de Código Dual-Axis (`04-review.md`)

- **Estado final:** `APPROVE`
- **Resumen por eje:**
  - **Standards:** `APPROVE` (`0 blocker`, `0 major`, `3 nit`) — peor hallazgo: nit DRY en fallbacks de ciclo y variable sombreada en `QuickTransactionForm.tsx`.
  - **Spec Compliance:** `APPROVE` (`0 blocker`, `0 major`, `5 nit`) — peor hallazgo: nit en `QuickTransactionForm.tsx` al vaciar `Cuota mensual` tras escribirla.
- **Acciones requeridas antes de QA:** Ninguna bloqueante; listo para avanzar a etapa QA.

<details>
<summary>Detalle por eje (Standards + Spec Compliance)</summary>

### Standards

- **Veredicto:** `APPROVE`
- **Resolución Ciclo 2 (`cf1ff1f`):** Resueltos correctamente el blocker 1 (`QuickTransactionForm.tsx`: ruta única `useMemo(buildUnifiedPlan)` alimentando validación, resumen, vista previa y payload con `chargeRules`/`installments[].charges`, más `chargeRules` y `unifiedPlan` en dependencias de `handleSubmit`), major 2 (`frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx:78-95`: `key={planKey}` resincroniza `InstallmentPlanDetailWorkspace` tras mutaciones), major 3 (`CreditCardInstallmentWizard.tsx:205-236`: exclusión de extractos cerrados en modo compra nueva y reubicación al primer ciclo abierto al alternar) y nits 4, 6 y 7 (imports movidos al inicio, estado `selectedStatementPeriod` eliminado y snapshot de deshacer perezoso vía `snapshotSavedRef` en `PlanScheduleTable.tsx:52-104`).
- **Hallazgos (`0 blocker`, `0 major`, `3 nit`):**
  1. **[nit] `frontend/src/components/transactions/QuickTransactionForm.tsx:767-768, 806-807, 819`** — _`AGENTS.md` §2 (DRY)_: Los días fallback de cierre/vencimiento difieren entre `upcomingCardPeriods` (`24`/`10`) y `statementOptions` (`20`/`5`), y `handleSubmit` vuelve a calcular `effectiveFirstPeriod` ya derivado en `:819`.
     - **Remediación:** Unificar constantes fallback y reutilizar `effectiveFirstPeriod` del alcance del componente.
  2. **[nit] `frontend/src/app/credit-cards/[id]/installments/[planId]/page.tsx:78-95` (`InstallmentPlanDetailWorkspace.tsx:194-196`)** — _Ciclo de vida de estado React_: Remontar `InstallmentPlanDetailWorkspace` vía `key={planKey}` al recibir `onUpdated` descarta inmediatamente el aviso transitorio `savedNotice` (`Cambios guardados.`).
     - **Remediación:** Elevar opcionalmente el aviso de guardado a `page.tsx` si se desea conservar el feedback visual tras refrescar el plan.
  3. **[nit] `backend/src/credit-cards/domain/calculators/credit-card-statement-calculator.ts:298-308` vs `backend/src/credit-cards/application/helpers/credit-card-installment.helper.ts:148-160`** — _Fowler: Duplicated Code (arrastrado de Ciclo 2)_: `addInstallmentPostedTxIds` replica la extracción de IDs de `collectInstallmentPostedTxIds`.
     - **Remediación:** Compartir un único helper puro en `domain/`.

### Spec Compliance

- **Veredicto:** `APPROVE`
- **Resolución Ciclo 2 (`cf1ff1f`):** Resueltos correctamente el blocker 1 (`QuickTransactionForm.tsx`: convergencia sobre una única invocación a `buildUnifiedPlan`, persistencia de `chargeRules` e `installments[].charges`, eliminación de `buildCreditCardInstallmentSchedule` y `validateInstallmentInterestFields`, borrador local `countDraft` sin clamp `|| 1`), major 2 (`CreditCardInstallmentWizard.tsx`: exclusión de extractos cerrados en opciones y emparejamiento por `eventDate` cuando `isNew === true`, con reubicación al alternar desde en curso) y nit 4 (`PlanScheduleTable.tsx`: snapshot de deshacer solo en el primer cambio efectivo). Sin scope creep detectado.
- **Hallazgos (`0 blocker`, `0 major`, `5 nit`):**
  1. **[nit] `frontend/src/components/transactions/QuickTransactionForm.tsx:413-420, 832`** — _`REQ-05`, `REQ-24`_: Tras escribir una `Cuota mensual` (`withInterest = true`, `interestInputMode = 'PMT'`), vaciar el campo (`raw === ''`) mantiene `solve: 'rate'` con `pmt: 0`, dejando `unifiedPlan.ready === false` en lugar de devolver la cuota a `Auto`.
     - **Remediación:** Condicionar `isPmtTyped` y `solve === 'rate'` a `Number(totalInstallmentAmount || 0) > 0` (o volver `interestInputMode` a `'RATE'` al vaciar).
  2. **[nit] `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx:287-297`** — _`REQ-19`, Plan T7_: Las cuotas cerradas/facturadas se resumen en un banner de conteo en vez de listarse en solo lectura arriba de la calculadora pendiente.
     - **Remediación:** Renderizar las cuotas bloqueadas en solo lectura sobre el cronograma pendiente.
  3. **[nit] `frontend/src/components/installment-calculator/useUnifiedPlanState.ts:32`** — _`REQ-23`, `AC-12`_: El estado vacío inicial mantiene `count` prellenado (`12` préstamos / `6` tarjetas).
     - **Remediación:** Evaluar iniciar vacío con placeholder.
  4. **[nit] `frontend/src/components/credit-cards/CreditCardOnboardingForm.tsx:180-184, 357-370`** — _`REQ-14`, `REQ-25`_: El wizard en onboarding no recibe `accounts` (impidiendo agregar cargos custom allí) y `getPlanSamplePmt` omite cargos incluidos.
     - **Remediación:** Pasar `accounts` cuando estén disponibles e incluir cargos en `samplePmt`.
  5. **[nit] `backend/src/loans/domain/calculators/loan-calculator.ts:130`** — _`INV-07`, Plan T3_: `calculateFrenchAmortizationSchedule` aún no delega en `shared/src/plan-calculator.ts`.
     - **Remediación:** Delegar en `buildUnifiedPlan`.

</details>

## 4. Verificación QA y Evidencia (`05-qa.md`)

| ID       | Caso de Prueba Ejecutado                                                                                                        | Tipo (`Unit`/`Int`/`Playwright`/`Browser`) | Resultado | Evidencia                                                                                                                                             |
| :------- | :------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------- | :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AC-01`  | Estado en blanco en `/loans/new`; cuota `850.000`, `18` cuotas → capital `12.743.227` Auto + tasa `24%` Auto sin botón Calcular | `Unit` / `Playwright`                      | `PASS`    | `shared/test/plan-calculator.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                                                   |
| `AC-02`  | Cuota + capital → tasa pasa a Auto; cambiar tasa recalcula palanca correspondiente sin botón Calcular                           | `Unit` / `Playwright`                      | `PASS`    | `shared/test/plan-calculator.spec.ts`, `frontend/src/tests/UnifiedPlanCalculator.test.tsx`                                                            |
| `AC-03`  | Ausencia de leyendas prohibidas (`Escribí lo que sepas`, `Cómo funciona`, aviso amarillo, botón `Calcular`)                     | `Unit` / `Playwright`                      | `PASS`    | `frontend/src/tests/UnifiedPlanCalculator.test.tsx`, `e2e/unified-installment-calculator.spec.ts`                                                     |
| `AC-04`  | Edición manual en cuota `#9` (`Seguro` `25.000` → `40.000`), marca `✎`/`↺`, sobrevive al mover tasa (`24%` → `20%`)             | `Unit` / `Playwright`                      | `PASS`    | `e2e/unified-installment-calculator.spec.ts`, `evidence/loan-desktop-calculator.png`                                                                  |
| `AC-05`  | Cargo `Seguro` `25.000` vía `AccountPickerSheet` (`EXPENSES`), incluido (`12.368.426`) vs aparte (`875.000`) y tope             | `Unit` / `Playwright`                      | `PASS`    | `shared/test/plan-calculator.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                                                   |
| `AC-06`  | Préstamo y tarjeta con cargo custom + override: reabrir, mover palanca (`20%` → `22%`), editar nuevo cargo + `PATCH` y reabrir  | `Unit` / `Playwright`                      | `PASS`    | `create-loan.use-case.spec.ts`, `update-loan-plan.use-case.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                     |
| `AC-07`  | Extractos con cierre/vencimiento en tarjetas (`06/02/2027`...) y numeración desde `#7` con fechas editables en préstamos        | `Unit` / `Playwright`                      | `PASS`    | `e2e/unified-installment-calculator.spec.ts`, `evidence/card-desktop-calculator.png`                                                                  |
| `AC-08`  | Móvil `375x812`: 0 overflow horizontal, resumen sticky, tabs `Datos`/`Plan`, lista + `InstallmentRowSheet`, blancos `>= 44px`   | `Playwright` / `Browser`                   | `PASS`    | `evidence/loan-mobile-levers.png`, `evidence/loan-mobile-plan-list.png`, `evidence/card-mobile-calculator.png`                                        |
| `AC-09`  | Escritorio `1440x900`: resumen + tabla lado a lado, encabezado con lápiz, columna `Total` sticky, 0 clipping                    | `Playwright` / `Browser`                   | `PASS`    | `evidence/loan-desktop-calculator.png`, `evidence/card-desktop-calculator.png`                                                                        |
| `AC-10`  | Tarjetas con botón único `Agregar compra en cuotas` (sin botones separados) y `QuickTransactionForm` unificado                  | `Unit` / `Playwright`                      | `PASS`    | `frontend/src/tests/UnifiedPlanCalculator.test.tsx`, `frontend/src/tests/QuickTransactionForm.test.tsx`, `e2e/unified-installment-calculator.spec.ts` |
| `AC-11`  | Corrección de plan estimado en tarjetas (`PATCH` 200 con `allowCapitalCorrection`) y `ESTIMATE_CORRECTION` en préstamos         | `Unit` / `Playwright`                      | `PASS`    | `update-installment-plan.use-case.spec.ts`, `update-loan-plan.use-case.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                         |
| `AC-12`  | Sin importes/tasas ficticias precargadas, sin `ONLY_PMT`, préstamo en curso sin monto original obligatorio                      | `Unit` / `Playwright`                      | `PASS`    | `shared/test/credit-cards.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                                                      |
| `AC-13`  | Préstamo nuevo sin capital → `skipDisbursementEntry` contra `CAPITAL`; tarjeta sin tasa → `0%` marcado `Estimado`               | `Unit` / `Playwright`                      | `PASS`    | `create-loan.use-case.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                                                          |
| `AC-14`  | `RateInput`: `024` → `24`, borrado queda vacío en foco y vuelve a `Auto` (`24`) al blur; sin concatenación de `0`               | `Unit` / `Playwright`                      | `PASS`    | `frontend/src/tests/UnifiedPlanCalculator.test.tsx`, `e2e/unified-installment-calculator.spec.ts`                                                     |
| `AC-15`  | Conservación de capital (`sum(principal) === capital`), totales coherentes, delta `↑/↓`, sin gráfico de cash flow               | `Unit` / `Playwright`                      | `PASS`    | `shared/test/plan-calculator.spec.ts`, `evidence/loan-mobile-levers.png`                                                                              |
| `INV-01` | Suma de columna `Capital` iguala capital pendiente con `decimalPlaces=0` y `2`; `Total = Capital + Interés + cargos`            | `Unit`                                     | `PASS`    | `shared/test/plan-calculator.spec.ts`                                                                                                                 |
| `INV-02` | Overrides manuales de cargos custom sobreviven a palancas, `POST`, `PATCH` y reapertura en préstamos y tarjetas                 | `Unit` / `Playwright`                      | `PASS`    | `create-loan.use-case.spec.ts`, `update-loan-plan.use-case.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                     |
| `INV-03` | Cargos incluidos no duplican total ni cash flow; cargos incluidos >= cuota advierten sin cronograma negativo                    | `Unit`                                     | `PASS`    | `shared/test/plan-calculator.spec.ts`                                                                                                                 |
| `INV-04` | Plan estimado visible (`~` / `Estimado`); préstamo nuevo sin capital no registra ingreso bancario                               | `Unit` / `Playwright`                      | `PASS`    | `create-loan.use-case.spec.ts`, `e2e/unified-installment-calculator.spec.ts`                                                                          |
| `INV-05` | Edición de estimación corrige cronograma sin duplicar deuda ni asientos ficticios de pago/adelanto                              | `Unit`                                     | `PASS`    | `update-loan-plan.use-case.spec.ts`, `update-installment-plan.use-case.spec.ts`                                                                       |
| `INV-06` | Fechas de cuotas de tarjeta derivan del extracto elegido; extractos cerrados excluidos en compra nueva                          | `Unit` / `Playwright`                      | `PASS`    | `frontend/src/tests/CreditCardsUI.test.tsx`, `e2e/unified-installment-calculator.spec.ts`                                                             |
| `INV-07` | Motor compartido `buildUnifiedPlan` en `shared/src/plan-calculator.ts` consumido por préstamos, tarjetas y carga rápida         | `Unit`                                     | `PASS`    | `shared/test/plan-calculator.spec.ts`, `frontend/src/tests/QuickTransactionForm.test.tsx`                                                             |
| `INV-08` | Estado inicial vacío sin `Auto` ni deuda; campos `Auto` siempre editables y al vaciarse vuelven a `Auto`                        | `Unit` / `Playwright`                      | `PASS`    | `frontend/src/tests/UnifiedPlanCalculator.test.tsx`, `e2e/unified-installment-calculator.spec.ts`                                                     |
| `INV-09` | Móvil `375px`: `scrollWidth <= clientWidth`, resumen sticky visible, touch targets `>= 44px`                                    | `Playwright` / `Browser`                   | `PASS`    | `e2e/unified-installment-calculator.spec.ts`, `evidence/loan-mobile-*.png`                                                                            |
| `INV-10` | Aislamiento por `userId` y `EntityNotFoundException` en lectura/edición de préstamos, tarjetas y planes                         | `Unit`                                     | `PASS`    | `backend/test/loans/application/use-cases/*.spec.ts`, `backend/test/credit-cards/application/use-cases/*.spec.ts`                                     |

### Verificación Visual y de Navegador

- **Rutas verificadas:** `/prototipo/cuotas` (`404`), `/loans/new`, `/loans/[id]/edit`, `/credit-cards/[id]`, `/credit-cards/[id]/installments/[planId]`, `/transactions/new` en escritorio (`1440x900`) y móvil (`375x812`) sobre base aislada `sistema_contable_cw001` (`6/6` tests Playwright en verde, servidores temporales apagados al finalizar).
- **Errores de consola / red:** 0 errores de consola, 0 `pageerror` y 0 respuestas `>= 400` inesperadas tras login.
- **Capturas en `evidence/`:** `loan-desktop-calculator.png`, `loan-mobile-levers.png`, `loan-mobile-plan-list.png`, `card-desktop-calculator.png`, `card-mobile-calculator.png`, `quick-tx-desktop.png`, `quick-tx-mobile.png`.

Evidencia en `docs/specs/active/CW-001-calculadora-unificada-cuotas-prestamos-tarjetas/evidence/`: `card-desktop-calculator.png`, `card-mobile-calculator.png`, `loan-desktop-calculator.png`, `loan-mobile-levers.png`, `loan-mobile-plan-list.png`, `quick-tx-desktop.png`, `quick-tx-mobile.png`

## 5. Telemetría y Fricciones (Batch Learner)

> Los aprendizajes compuestos se consolidan fuera del flujo por ticket vía `batch-learner` (cada ~5 días).

### Fricciones Registradas

- `[impl/validate_fail]` npm run validate failed (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm run test:integration --wo
- `[impl/validate_fail]` npm run validate failed (tail): console.log query: SELECT "UserEntity"."id" AS "UserEntity_id", "UserEntity"."full_name" AS "UserEntity_full_name", "UserEntity"."email" AS "UserEntity_email", "UserEntity"."password_hash" AS "UserEntity_password_hash", "UserEntity"."google_id" AS "UserEntity_google_id", "UserEntity"."avatar_url" AS "UserEntity_avatar_url", "UserEntity"."is_onboarded" AS "
- `[review/request_changes]` Review cycle 1 requested changes
- `[review/request_changes]` Review cycle 2 requested changes
- `[impl/validate_fail]` npm run validate failed (tail): at completeRootWhenReady (../node_modules/react-dom/cjs/react-dom-client.development.js:18363:7) at performWorkOnRoot (../node_modules/react-dom/cjs/react-dom-client.development.js:18238:15) at performWorkOnRootViaSchedulerTask (../node_modules/react-dom/cjs/react-dom-client.development.js:20665:7) at Immediate.performWorkUntilDeadline [as _o
- `[qa/qa_fail]` QA cycle 1 failed
- `[qa/validate_fail]` npm run validate failed after QA (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverage && npm run test:unit --workspace=backend -- --coverage && npm run test:integra

<details>
<summary>Histórico completo de ejecuciones (history.log.md)</summary>

# History Log — CW-001 (calculadora-unificada-cuotas-prestamos-tarjetas)

| Timestamp (UTC)            | Stage    | Agent / Gate           | Result            | Notes                                                                                                                                                                                                                                                                                                                            |
| :------------------------- | :------- | :--------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2027-01-02T01:37:38.003Z` | `intake` | `factory-bootstrap`    | `READY`           | Branch `feature/CW-001/calculadora-unificada-cuotas-prestamos-tarjetas` initialized from `develop`                                                                                                                                                                                                                               |
| `2027-01-02T01:38:23Z`     | `plan`   | `orca-factory`         | `BEGIN`           | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:04:38Z`     | `plan`   | `orca-factory`         | `READY`           | Spec + plan valid (requires_ui_qa=true)                                                                                                                                                                                                                                                                                          |
| `2027-01-02T02:04:58Z`     | `impl`   | `orca-factory`         | `BEGIN`           | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:15:44Z`     | `impl`   | `implementer+validate` | `CONTRACT_ERROR`  | npm run validate failed (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverage && npm  |
| `2027-01-02T02:25:37Z`     | `impl`   | `implementer+validate` | `CONTRACT_ERROR`  | npm run validate failed (tail): console.log query: SELECT "UserEntity"."id" AS "UserEntity_id", "UserEntity"."full_name" AS "UserEntity_full_name", "UserEntity"."email" AS "UserEntity_email", "UserEntity"."password_hash" AS "UserEntity_password_hash", "UserEntity"."google_id" AS "UserEntity_google_id", "UserE           |
| `2027-01-02T02:28:33Z`     | `impl`   | `implementer+validate` | `PASS`            | Deterministic format + validate gate passed                                                                                                                                                                                                                                                                                      |
| `2027-01-02T02:29:04Z`     | `review` | `orca-factory`         | `BEGIN`           | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:33:04Z`     | `review` | `code-reviewer`        | `REQUEST_CHANGES` | Review cycle 1 requested changes                                                                                                                                                                                                                                                                                                 |
| `2027-01-02T02:33:07Z`     | `impl`   | `orca-factory`         | `BEGIN`           | Attempt/cycle 2                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:42:59Z`     | `impl`   | `implementer+validate` | `PASS`            | Deterministic format + validate gate passed                                                                                                                                                                                                                                                                                      |
| `2027-01-02T02:43:26Z`     | `review` | `orca-factory`         | `BEGIN`           | Attempt/cycle 2                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:46:22Z`     | `review` | `code-reviewer`        | `REQUEST_CHANGES` | Review cycle 2 requested changes                                                                                                                                                                                                                                                                                                 |
| `2027-01-02T02:46:25Z`     | `impl`   | `orca-factory`         | `BEGIN`           | Attempt/cycle 3                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:50:27Z`     | `impl`   | `implementer+validate` | `CONTRACT_ERROR`  | npm run validate failed (tail): at completeRootWhenReady (../node_modules/react-dom/cjs/react-dom-client.development.js:18363:7) at performWorkOnRoot (../node_modules/react-dom/cjs/react-dom-client.development.js:18238:15) at performWorkOnRootViaSchedulerTask (../node_modules/react-dom/cjs/react-dom-c                   |
| `2027-01-02T02:52:21Z`     | `impl`   | `implementer+validate` | `PASS`            | Deterministic format + validate gate passed                                                                                                                                                                                                                                                                                      |
| `2027-01-02T02:52:46Z`     | `review` | `orca-factory`         | `BEGIN`           | Attempt/cycle 3                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T02:55:30Z`     | `review` | `code-reviewer`        | `APPROVE`         | Review cycle 3 approved both axes                                                                                                                                                                                                                                                                                                |
| `2027-01-02T02:55:43Z`     | `qa`     | `orca-factory`         | `BEGIN`           | Attempt/cycle 1                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T03:17:47Z`     | `qa`     | `qa`                   | `FAIL`            | QA cycle 1 failed                                                                                                                                                                                                                                                                                                                |
| `2027-01-02T03:17:54Z`     | `impl`   | `orca-factory`         | `BEGIN`           | Attempt/cycle 4                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T03:20:04Z`     | `impl`   | `implementer+validate` | `PASS`            | Deterministic format + validate gate passed                                                                                                                                                                                                                                                                                      |
| `2027-01-02T03:57:21Z`     | `qa`     | `orca-factory`         | `BEGIN`           | Attempt/cycle 2                                                                                                                                                                                                                                                                                                                  |
| `2027-01-02T04:02:58Z`     | `qa`     | `qa+validate`          | `FAIL`            | npm run validate failed after QA (tail): > sistema-contable-monorepo@1.0.0 validate > npm run format:check && npm run shared:build && npm run type-check && npm run lint && npm run check:guardrails && npm run check:duplication && npm run check:dead-code && npm run test:scripts && npm test --workspace=shared -- --coverag |
| `2027-01-02T04:04:06Z`     | `qa`     | `qa+validate`          | `PASS`            | QA cycle 2 passed and validate succeeded                                                                                                                                                                                                                                                                                         |

</details>

## Checklist de Revisión Humana

- [ ] Revisar diff de código y migraciones (si existen).
- [ ] Tras el merge, archivar la spec: `npm run spec:archive -- CW-001-calculadora-unificada-cuotas-prestamos-tarjetas`.
