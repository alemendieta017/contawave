---
spec_id: CW-001
stage: intake
schema_version: 1
status: ready
author_agent: orchestrator
updated_at: '2027-01-02T01:37:38.003Z'
notion_page_id: ''
notion_url: ''
priority: P1
---

# Intake: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Descripción Original

# Intake: Calculadora unificada de cuotas para préstamos y compras en cuotas de tarjetas

## Descripción Original

Sesión de análisis de producto y diseño (`ses_d2c2d6e19ffe4Aq6DdoZlMXrV1`) sobre la experiencia de carga de préstamos y de compras en cuotas de tarjetas de crédito en ContaWave.

Punto de partida del usuario:

> "Lo que estoy queriendo es tratar de reutilizar lo más que se pueda el acto de cargar un préstamo y cargar una compra cuotizada con tarjeta porque son parecidos. Al fin y al cabo lo que hace ContaWave es darle una calculadora como utilidad al usuario para tratar de asemejar lo máximo que pueda el plan de pago resultante para que se puedan proyectar los pagos de aquí en adelante en los próximos meses venideros."

Fricciones y necesidades planteadas en la sesión:

- En préstamos no se puede estipular un plan de pagos aproximado a partir del monto de la cuota. El usuario que carga desde la cuota suele no tener el plan original del banco, no recuerda el monto desembolsado ni la tasa exacta, y quiere salirse del paso rápido con una realidad aproximada, pudiendo editar después para ajustar guarani por guarani.
- En tarjetas de crédito el experimento actual no convence: separa "Cuotas ya existentes" de "Nueva compra en cuotas", mientras que en préstamos lo nuevo/en curso vive dentro del mismo formulario; los botones "Usar Valor Cuota" / "Usar Monto Total" cambian abruptamente el formulario y se comportan distinto según compra nueva o ya cargada; la sección "¿Qué dato adicional ves en tu banco?" cambia por completo entre modos y genera ansiedad por reglas ocultas.
- Debe sentirse la diferencia entre la **calculadora como ayuda utilitaria** y el **resultado final del plan**. Debe haber reacción inmediata: qué parámetros introduce el usuario a propósito y cuáles deja calcular automáticamente. "El usuario es el arquitecto de su plan de pagos y su resultado final es el que se termina escribiendo para proyectar el cash flow."
- Debe convivir con ediciones fila por fila en columnas custom (cargos del banco fijos, porcentuales, variables o con valores distintos por mes), que no deben pisarse al mover las palancas.
- Debe existir un único formulario predecible, sin wizard obligatorio ni "modo simple vs modo exacto", con campos que no cambian de lugar ni de significado entre préstamos y tarjetas, manteniendo las diferencias propias de cada producto.
- Todo debe ser **mobile first** y responsive, incluyendo una representación usable del plan de pagos en pantallas pequeñas.
- Se construyó un prototipo descartable navegable en `frontend/src/app/prototipo/cuotas/` (ruta `/prototipo/cuotas`, puerto de desarrollo 3005) usando el layout, menú, colores y componentes reales de ContaWave, con la excepción temporal de login en `frontend/src/components/MainLayout.tsx`. El prototipo no persiste nada y debe servir solo como referencia visual/funcional para esta especificación.
- Durante la iteración se detectaron bugs funcionales y de interacción en la app actual y en el propio prototipo (solucionados en el mock) que también forman parte de esta spec: corrección de estimaciones en tarjetas y préstamos, opciones de tasa que no cambian nada, datos iniciales inventados, tercer formulario de cuotas en carga rápida, pérdida de reglas de cargos custom al recalcular, y concatenación de ceros / salto a cero en inputs numéricos.

El mock de referencia cubre escenarios: **En blanco**, **Sé la cuota**, **Cuota y capital**, **Tengo los datos**, **Con cargos del banco**, para producto **Préstamo** y **Compra con tarjeta**.

## Metadatos del Origen

- **Fuente:** Sesión de conversación (`ses_d2c2d6e19ffe4Aq6DdoZlMXrV1`) + prototipo descartable `/prototipo/cuotas`
- **Módulos impactados:** `loans` (frontend y backend), `credit-cards` (frontend y backend), `transactions` (formulario rápido de compra en cuotas), `shared` (motor de cálculo y validaciones), persistencia TypeORM de planes/cuotas
- **Referencias del repo:** `frontend/src/app/prototipo/cuotas/page.tsx`, `frontend/src/app/prototipo/cuotas/plan-math.ts`, `frontend/src/components/loans/LoanPlanForm.tsx`, `frontend/src/components/credit-cards/CreditCardInstallmentWizard.tsx`, `frontend/src/components/credit-cards/InstallmentPlanDetailWorkspace.tsx`, `frontend/src/components/transactions/QuickTransactionForm.tsx`, `frontend/src/components/transactions/AccountPickerSheet.tsx`
- **Prioridad:** Alta (experiencia núcleo de registro y proyección de deuda)
- **Rama base:** `develop`

## Metadatos del Origen

- **Fuente:** Notion
- **Ticket ID:** CW-001
- **Prioridad:** P1
- **Notion URL:** N/A
- **Rama base:** develop
- **Rama feature:** feature/CW-001/calculadora-unificada-cuotas-prestamos-tarjetas
