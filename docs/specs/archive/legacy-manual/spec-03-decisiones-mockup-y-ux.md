# Spec 03 — Decisiones Consolidadas de Revisión del Mockup HTML y UX

> **Estado:** **Fusionado** en la especificación oficial [`docs/specs/spec-03-tarjetas-credito/00-spec-padre.md`](./spec-03-tarjetas-credito/00-spec-padre.md) (Sub-Specs `01` → `03`).  
> **Mockup HTML oficial:** [`docs/mocks/tarjetas-credito-mock.html`](../mocks/tarjetas-credito-mock.html)  
> **Propósito:** Registro histórico de decisiones de UX tomadas durante la revisión interactiva del mockup, complementado con los cierres arquitectónicos de la entrevista `/grill-me` (ver nota en §1 y §6).

---

## 1. Terminología Oficial en UI

Se ajustan etiquetas clave para mantener coherencia con el lenguaje bancario cotidiano y evitar términos ambiguos o excesivamente técnicos:

| Término anterior                 | Término oficial acordado                                               | Alcance                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Cupo disponible`                | **`Línea disponible`**                                                 | KPIs, tarjetas del listado, ficha de tarjeta y textos de ayuda.                                                                                        |
| `Límite de crédito (opcional)`   | **`Línea de crédito (opcional)`**                                      | Alta rápida de tarjeta, configuración y alertas de planificación.                                                                                      |
| `Tasa mensual est. % (opcional)` | **Eliminado** _(decisión `/grill-me`)_                                 | No se estima interés rotativo futuro en Planificación; los intereses reales se cargan al cerrar el extracto.                                           |
| `Pagos y créditos`               | **`Pagos realizados`** _(separado de **`Reintegros y devoluciones`**)_ | Extracto y desglose de 8 líneas: solo pagos con Caja/Banco reducen `Saldo financiado`; reintegros (`touchesCash = false`) descuentan consumos del mes. |
| `Estado / Cupo`                  | **`Estado / Línea`**                                                   | Tabla de `Planificación de Pagos` (horizonte **12 meses**).                                                                                            |

---

## 2. Listado de Tarjetas (`/tarjetas`)

1. **Sin filtro por moneda:** se elimina el filtro de monedas (`Todas / PYG / USD`) del listado principal para mantener la vista limpia y directa (el usuario visualiza todas sus tarjetas activas en una sola grilla, manteniendo la regla `1 Tarjeta = 1 Moneda` indicada en el badge de moneda de cada tarjeta).
2. **Estado ligado al Extracto, no a la Tarjeta:** se elimina el badge de estado (`Sin confirmar` / `Confirmado`) de la esquina superior derecha de la tarjeta para evitar que parezca que la _tarjeta_ requiere confirmación. El badge se ubica inline junto a **`Extracto [Mes]`** dentro del bloque de métricas.
3. **Navegación directa al hacer clic en la tarjeta:** toda la tarjeta (`.cc-card`) es clickeable y navega directamente a la ficha en la pestaña **`Movimientos y Extractos`**. Las acciones rápidas del pie (`Confirmar/Cerrar extracto`, `Pagar`, `Planificar pagos`) mantienen su acción independiente (`stopPropagation`), eliminando el botón redundante `Ver ficha`.

---

## 3. Alta Rápida de Tarjeta (`Nueva tarjeta` — Onboarding)

Cuando el usuario selecciona **`Ya la vengo usando`**:

1. **Cuenta contrapartida con selector de 3 cuadritos (patrón Préstamos / Compromisos):** en lugar de un `<select>` plano o forzar únicamente `Dr Capital / Cr Pasivo Tarjeta`, se utiliza el **selector de 3 cuadritos con íconos** (`Ingresó a mi cuenta`, `Categoría de gasto`, `Ajuste contra Capital` — por defecto **`Ajuste contra Capital`** para no afectar Resultados). La vista previa del asiento se actualiza dinámicamente según la opción elegida.
2. **Carga estructurada de compras en cuotas vigentes:** se descarta un campo genérico de solo texto + monto desconectado del motor de cuotas. Al tocar **`+ Agregar compra en cuotas`**, se despliega una ficha sencilla pero 100% alineada al modelo real (`credit_card_installment_plans` + `credit_card_installments`):
   - **Descripción** (ej. _Heladera Samsung_).
   - **Próxima cuota (`k`) de Total (`N`)** (calcula automáticamente las cuotas restantes y el capital vivo).
   - **Capital por cuota**.
   - **¿Tiene interés?** (`Sin interés (0%)` vs `Con interés` → habilita **Interés por cuota**).
   - Al crear la tarjeta, cada ítem crea un plan de cuotas real conectado al motor interno de extractos y suma su capital vivo al asiento de apertura contra la contrapartida elegida.

---

## 4. Estructura del Extracto y Página de Revisión / Cierre (`/tarjetas/:id/extractos/:period`)

### 4.1 Cuotas con interés integradas en el cuerpo del extracto (sin sección separada)

- **Decisión:** se **elimina** la sección separada _"3. Intereses y cargos propios de cuotas del ciclo (Decisión A1)"_.
- **Comportamiento acordado:** tal como ocurre en un extracto bancario real, cada compra en cuotas que vence en el ciclo aparece directamente dentro de **`2. Movimientos del Ciclo`** (y en la tabla de `Movimientos y Extractos`):
  - **Línea de Capital:** `[Descripción] — Cuota k/N (Capital)` (badge `Cuota · Capital`).
  - **Línea de Interés** _(solo si la cuota tiene interés)_: `[Descripción] — Interés cuota k/N` (badge `Cuota · Interés`), **editable inline con `[ Editar ]`** si el monto cobrado por el banco difiere del estimado.
- El asiento contable del interés de la cuota continúa generándose al cerrar/confirmar el extracto, manteniendo intacto el principio contable sin duplicar secciones artificiales en la UI.

### 4.2 Cargos del cierre dinámicos (patrón Préstamos)

- **Decisión:** se descarta la grilla fija de 6 campos con botón `+ Desglosar por rubro`.
- **Comportamiento acordado:** la sección **`3. Cargos del Cierre y Pago Mínimo`** adopta el patrón dinámico del módulo de Préstamos:
  - Precarga por defecto **1 fila limpia**: Concepto **`Intereses`**, Categoría de gasto **`Intereses Tarjeta de Crédito`** y **Monto** editable.
  - Incluye el botón **`+ Agregar cargo del cierre`** para que el usuario agregue tantas filas/categorías de gastos adicionales como necesite (ej. _Seguro de Cancelación de Deuda_, _Mantenimiento / Comisiones Bancarias_, _Impuestos / IVA Bancario_, _Diferencia de Cambio_, _Otros Gastos Financieros_), pudiendo eliminar cualquier fila extra.
  - Cada fila con monto distinto de `0` genera su línea contable contra `Pasivo Tarjeta` con fecha de cierre y actualiza en vivo el **`Resumen Financiero`** y el total inferior.
  - Debajo de las filas se mantiene el campo opcional **`Pago mínimo informado por el banco`**.

---

## 5. Nomenclatura Oficial y Estados Derivados del Extracto (`CERRADO`)

Se adopta definitivamente el lenguaje de **cierre de extracto** (`Cerrar extracto` / `Pendiente de cierre` / `Cerrado`) por coincidir con el vocabulario bancario cotidiano y evitar la ambigüedad de _"Confirmado / Sin confirmar"_.

### 5.1 Regla de persistencia (cero columna `status` estática)

Siguiendo `spec-03-working-draft-convergencia.md` §4.3 y el patrón de `loan_installments` en `spec-02`, **`credit_card_statements` NO persiste una columna `status` estática**. El estado se deriva determinísticamente en memoria (helper compartido en `@sistema-contable/shared`) a partir de tres datos reales:

- `closing_date` (fecha de cierre del ciclo) frente a `hoy`,
- `closed_at` _(timestamp nullable; reemplaza el nombre anterior `confirmed_at`)_,
- `closed_by_catchup` _(boolean, default `false` — marca ciclos anteriores puestos al día al cerrar un extracto posterior)_,
- `needs_review` _(boolean, default `false`)_,
- actividad/saldo del ciclo _(para evitar falsas alertas en meses vacíos en `0`)_.

### 5.2 Tabla oficial de estados derivados y CTAs

| Estado derivado (en memoria) | Condición de derivación                                             | Badge UI                        | CTA principal                                            | Significado                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **`OPEN`**                   | `hoy <= closing_date && closed_at == NULL`                          | **`En curso`**                  | `Cerrar extracto` _(habilitado incluso antes del corte)_ | Ciclo abierto acumulando movimientos del mes.                                                                                        |
| **`INACTIVE`**               | `hoy > closing_date && closed_at == NULL && sin_saldo_ni_actividad` | **`Sin actividad`** _(neutro)_  | `Cerrar extracto` _(opcional)_                           | Mes pasado en `0` (saldo anterior `0`, sin compras, pagos, cuotas ni cargos). **No cuenta como pendiente** ni genera alertas.        |
| **`PENDING_CLOSE`**          | `hoy > closing_date && closed_at == NULL && con_saldo_o_actividad`  | **`Pendiente de cierre`**       | `Cerrar extracto`                                        | Ya pasó la fecha de corte estimada y hubo saldo o movimientos; falta validar fechas/cargos contra el banco y cerrar el extracto.     |
| **`CLOSED`**                 | `closed_at != NULL && !closed_by_catchup && !needs_review`          | **`Cerrado`**                   | `Ajustar extracto`                                       | Extracto cerrado y validado contra el banco. **No es irreversible:** el usuario puede reabrirlo/ajustarlo si detecta una diferencia. |
| **`CLOSED_BY_CATCHUP`**      | `closed_at != NULL && closed_by_catchup && !needs_review`           | **`Cerrado al día`** _(neutro)_ | `Ajustar extracto`                                       | Ciclo anterior puesto al día automáticamente al cerrar un extracto posterior; preserva trazabilidad sin alertas pendientes.          |
| **`NEEDS_REVIEW`**           | `closed_at != NULL && needs_review`                                 | **`Revisar cambios`**           | `Revisar extracto`                                       | Aviso discreto (no bloqueante) cuando se editó o eliminó retroactivamente un movimiento de un extracto ya cerrado.                   |

### 5.3 Cuándo aplica y cómo funciona `Revisar cambios` (`NEEDS_REVIEW`)

- **Origen y motivación:** en ContaWave rige la política de eliminación y edición limpia sin bloqueos (`spec-00` §5). Si el usuario ya cerró un extracto (`closed_at != NULL`, p. ej. Octubre) porque cuadró al guaraní con el PDF del banco, y semanas después edita o elimina una compra de ese período desde _Transacciones_ o _Libro Diario_, el motor recalcula automáticamente los saldos en cascada de los ciclos posteriores.
- **Comportamiento exacto:**
  1. Al producirse una edición o eliminación retroactiva sobre un movimiento perteneciente a un ciclo con `closed_at != NULL`, el backend marca `needs_review = true` en ese extracto (sin bloquear la operación ni deshacer el cierre).
  2. En la UI aparece el badge **`Revisar cambios`** junto con un banner informativo no bloqueante y el CTA **`Revisar extracto`** para que el usuario sepa que el total de ese extracto ya no coincide con el último cierre validado contra el banco.
  3. Al ingresar a `/tarjetas/:id/extractos/:period`, verificar los movimientos/cargos y volver a guardar (**`Cerrar extracto`** / **`Guardar cambios`**), el sistema limpia `needs_review = false` y el extracto vuelve al estado **`Cerrado`**.
- **Alcance:** aplica únicamente a extractos previamente cerrados (`closed_at != NULL`). Si un extracto aún está `En curso` o `Pendiente de cierre`, editar o borrar movimientos nunca activa `Revisar cambios`.

---

## 6. Ficha de Tarjeta — Pestaña `Movimientos y Extractos` (`/tarjetas/:id`)

### 6.1 Barra compacta del extracto con desglose expandible (prioridad a los movimientos)

- **Problema detectado en revisión:** el bloque original en 2 columnas (_Resumen Financiero del Extracto_ de 8 líneas siempre desplegado + tarjeta _Acciones del Extracto_) ocupaba demasiado alto vertical, empujaba la tabla de **Movimientos** fuera del primer pantallazo (_below the fold_) y duplicaba CTAs (`Pagar tarjeta` y `Cerrar extracto`) que ya existen en el header superior de la ficha.
- **Decisión acordada:**
  1. **Unificar en una sola barra/card compacta horizontal** inmediatamente debajo del selector de ciclo:
     - **Bloque principal (izquierda):** etiqueta `Total del extracto` + ventana de fechas del ciclo (`DD/MM – DD/MM/AAAA`), importe protagonista (`font-bold tracking-tight tabular-nums`) y metadatos en una sola línea: `Cierre DD/MM/AAAA · Vence DD/MM/AAAA · Pago mín. [monto]`.
     - **Métricas clave en línea (centro):** 3 indicadores compactos (`Compras + cargos`, `Cuotas por vencer`, `Deuda total`).
     - **Control de despliegue (derecha):** botón **`Ver desglose ▾`** / **`Ocultar desglose ▴`** (`aria-expanded`).
  2. **Desglose contable bajo demanda:** colapsado por defecto; al expandir muestra el cálculo completo (`Saldo cierre anterior` → `(-) Pagos realizados` [solo Caja/Banco] → `(=) Saldo financiado` → `(+) Compras y cuotas del mes` → `(-) Reintegros y devoluciones` [si aplica, `touchesCash = false`] → `(+) Cargos financieros` → `(=) Total del extracto` → `(+) Cuotas por vencer` → `(=) Deuda total (= Balance General)`) junto con la nota discreta de que el cierre nunca bloquea el uso diario ni es irreversible.
  3. **Eliminación de tarjeta redundante _Acciones del Extracto_:**
     - `Pagar tarjeta` y `Cerrar extracto` / `Ajustar extracto` permanecen en un único lugar: el header principal de la ficha.
     - **`+ Reintegro / devolución`** (sin movimiento de caja) se reubica en la barra de acciones de la tabla de **Movimientos**, junto a **`+ Nueva compra`**, donde corresponde contextualmente.
  4. **Beneficio UX:** la lista de **Movimientos** pasa a ser visible inmediatamente en el primer pantallazo en desktop y móvil, sin perder acceso en un clic al desglose contable completo.

---

## 7. Ausencia Prolongada y Múltiples Extractos Pendientes de Cierre

### 7.1 Principios de UX y lenguaje cotidiano

1. **Cerrar el último extracto como camino principal:** cuando existen varios extractos pendientes, la acción principal es cerrar directamente el **último extracto** poniendo al día los anteriores en un solo paso. Cerrar mes a mes queda como **alternativa secundaria**.
2. **Una única interfaz (sin modal separado):** todo ocurre dentro de la **misma página dedicada `/tarjetas/:id/extractos/:period`**.
3. **Lenguaje simple y conciso:** se evitan términos contables pesados en UI (como _"Conciliar"_, _"Conciliación"_ o _"Conciliado al corte"_) y etiquetas informales (_"salida rápida"_, _"antipereza"_). Se usa copy breve: **`Cerrar último extracto`**, **`Ajuste de saldo`**, **`Cerrado al día`**.
4. **Selector de 3 cuadritos para contrapartida de deltas (estándar transversal):** siempre que el usuario deba elegir la cuenta contrapartida de una diferencia o saldo inicial (tanto en **`Ajuste de saldo`** como en el alta de tarjeta **`Ya la vengo usando`**), se utiliza el mismo **selector de 3 cuadritos con íconos** de **Préstamos (`LoanPlanForm`)** y **Pagos y Cobros**:
   - **`Pagué desde mi cuenta` / `Ingresó a mi cuenta`** _(Caja / Banco)_,
   - **`Reintegro o descuento` / `Gasto no registrado`** _(Categoría)_,
   - **`Ajuste contra Capital`** _(default · sin mover caja ni gastos)_.

### 7.2 Regla silenciosa anti-ruido (`Sin actividad`)

- Un ciclo pasado (`hoy > closing_date && closed_at == NULL`) con `Saldo cierre anterior == 0`, sin movimientos, sin cuotas y sin cargos se deriva como **`Sin actividad`** (`INACTIVE`).
- No dispara badges amarillos, no suma al contador de pendientes ni activa banners de ausencia prolongada.

### 7.3 Visibilidad breve en Listado y Ficha

1. **Listado (`/tarjetas`):**
   - `1` extracto `PENDING_CLOSE`: mantiene `Extracto [Mes]` + **`Pendiente de cierre`** y botón `Cerrar extracto`.
   - `2+` extractos `PENDING_CLOSE`: muestra badge **`N extractos pendientes`** y botón principal **`Cerrar último extracto`**.
   - El KPI **`Próximo Vencimiento`** contabiliza el total real de extractos `PENDING_CLOSE` de toda la cartera.
2. **Ficha (`/tarjetas/:id`):**
   - **Abre siempre en el presente** (ciclo vigente o último por vencer).
   - **Estados inline en `#cycleSelect`:** `Octubre 2026 (25/09 – 24/10) · Pendiente`, `Agosto 2026 · Cerrado ✓`, `Mayo 2026 · Sin actividad`, `Julio 2026 · Cerrado al día`.
   - **Banner breve (`>= 2` pendientes):**
     - Texto conciso: **`N extractos sin cerrar (Jun – Oct 2026).`** `Cerrá el último para ponerte al día.`
     - **CTA principal:** **`Cerrar último extracto`** · **Secundario:** **`Cerrar mes a mes`**.

### 7.4 Camino Principal — Cerrar el último extracto (`/tarjetas/:id/extractos/:period`)

- **Banner superior breve** _(solo si existen `K` extractos anteriores pendientes)_: **`K extractos anteriores sin cerrar (Jun – Sep).`** `Al cerrar Octubre se pondrán al día.` + botón secundario **`Cerrar mes a mes →`**.
- **Mismas secciones 1, 2 y 3 intactas** (fechas, movimientos y cargos del cierre).
- **Bloque `Ajuste de saldo (opcional)` — discreto y bajo demanda:**
  - **En un cierre normal (sin pendientes previos):** el bloque **no aparece**; solo hay un enlace discreto al pie del paso 3 (`¿El total difiere del banco? Ajustar saldo ▾`).
  - **Con pendientes previos:** aparece como una card neutra **colapsada por defecto** (`Ajuste de saldo (opcional)` + botón `Ajustar saldo ▾`), sin asumir que el usuario se atrasó ni sermonear. Se abre expandida automáticamente solo si el usuario entra desde **`⚙ Configurar tarjeta` → `Ajustar saldo al último extracto →`**.
  - Al ingresar un **`Total del extracto según tu banco`** que difiere del total calculado (`delta != 0`), aparece dinámicamente el **selector de 3 cuadritos** para elegir cómo reflejar la diferencia y actualiza en vivo el **`Resumen Financiero`** y el total inferior.
- **CTA principal:** **`Cerrar y poner al día (N)`** _(o `Cerrar extracto` en un cierre normal)_.
- **Ejecución atómica (`SERIALIZABLE`):**
  1. Asienta cargos del cierre e intereses de cuotas `A1`.
  2. Si hubo `delta != 0`, genera **1 único asiento de ajuste** en la fecha de cierre contra la contrapartida elegida en el selector de cuadritos.
  3. Marca este extracto como **`Cerrado`** y los anteriores pendientes como **`Cerrado al día`** (`closed_by_catchup = true`), limpiando alertas viejas sin borrar historial.

### 7.5 Alternativa Secundaria — Cierre mes a mes

- Al tocar **`Cerrar mes a mes`**, abre `/tarjetas/:id/extractos/:period` desde el extracto pendiente **más antiguo**, con badge **`X de N`**, banner compacto con atajo **`Saltar a [Último Mes] →`**, y botones **`Cerrar y seguir con [Siguiente Mes] →`** + **`Cerrar y salir`**.

### 7.6 Honestidad en el desglose para intereses `A1` aún no asentados

Mientras existan ciclos abiertos o pendientes con cuotas _con interés_ cuyos asientos aún no se generaron (Decisión A1), el desglose expandible indica de forma discreta el monto de intereses estimados aún no reflejados en el Balance General.
