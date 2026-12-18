# Catálogo de AI Smells, Jerga Técnica y Redundancias UX

Referencia práctica de los patrones que delatan interfaces escritas literalmente desde una especificación técnica o generadas por IA, junto con su solución recomendada en ContaWave.

---

## 1. Fugas de Especificación e Ingeniería (Spec Leaks)

Síntoma: aparecen códigos de cuadrantes, letras de variantes, variables matemáticas o términos de arquitectura que solo tienen sentido en `spec.md` o el código.

| Smell detectado                               | Por qué falla                                         | Reemplazo humano                                                   |
| --------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| `egresos presupuestados en Q2`                | El usuario no conoce los cuadrantes internos `Q1–Q4`. | `tu presupuesto de gastos`                                         |
| `Con interés (A1)` / `intereses A1`           | `A1` es el nombre interno de una estrategia contable. | `Con interés` / `intereses de cuotas`                              |
| `Próxima cuota (k)` / `Total de cuotas (N)`   | Variables matemáticas de fórmula filtradas al label.  | `Próxima cuota` / `Total de cuotas`                                |
| `Alertas informativas (no bloqueantes)`       | Lenguaje de requerimiento funcional (`non-blocking`). | `Avisos sobre tu planificación`                                    |
| `ACTUAL` / `PROYECTADO` (badge en mayúsculas) | Enum crudo de backend pintado directo en UI.          | `Mes actual` / `Proyectado`                                        |
| `Preview apertura` / `Default: Intereses...`  | Spanglish técnico propio de prompts y código.         | `Resumen inicial` / `Intereses y Cargos Financieros`               |
| `Modo LIFO` / `Sub-ledger` / `Catch-up`       | Conceptos internos de implementación.                 | Explicar el efecto real (_"Solo puedes eliminar el último pago"_). |

---

## 2. Jerga Contable / Bancaria Expuesta sin Necesidad

ContaWave usa partida doble real **bajo el capó**, pero el usuario final es un profesional independiente o dueño de micropyme, no un auditor contable leyendo un manual.

| Smell detectado                                                       | Reemplazo humano                                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `Crea la tarjeta y su cuenta pasiva contable automáticamente.`        | `Registra tu tarjeta para controlar consumos, cuotas y vencimientos.`                          |
| `Contrapartida del saldo inicial` / `Cuenta contrapartida (sin caja)` | `¿Cómo quieres registrar este saldo?` / `Categoría o cuenta`                                   |
| `Imputa el saldo a una categoría`                                     | `Registra el saldo en una categoría`                                                           |
| `Capital vivo a registrar` / `Capital registrado`                     | `Saldo pendiente a cargar` / `Monto original`                                                  |
| `No se duplica el pasivo en Balance General`                          | Omitir o decir el beneficio real (_"Las cuotas pendientes se consolidarán en este extracto"_). |
| `¿Eliminar físicamente esta tarjeta y su cuenta contable?`            | `¿Eliminar esta tarjeta? Esta acción no se puede deshacer.`                                    |
| `¿Eliminar este plan y su asiento contable por error de carga?`       | `¿Eliminar esta compra en cuotas? Se revertirá su registro.`                                   |
| `Reintegros y devoluciones (sin caja)`                                | `Reintegros y devoluciones`                                                                    |
| `Seleccionar cuenta líquida...`                                       | `Seleccionar cuenta...`                                                                        |
| `Decaimiento de cuotas` / `Decaído`                                   | `Adelantar cuotas` / `Adelantado`                                                              |
| `Totalero` / `Modo Totalero (100%)` / `Resetear a Totalero (100%)`    | `Pago total` / `Pagar todo al día`                                                             |

---

## 3. Verbosidad, Clichés de IA y Disclaimers Defensivos

Las interfaces generadas con IA suelen sobre-explicar cada bloque, venderse a sí mismas con frases de landing page o agregar disclaimers para "tranquilizar" al usuario sobre edge cases.

- **Clichés de marketing dentro de la app:** evitar _"en 30 segundos"_, _"sin sorpresas"_, _"potencia tus finanzas"_, _"de forma inteligente y automática"_, _"toma el control total"_.
- **Disclaimers defensivos innecesarios:** evitar párrafos al pie como _"El cierre de extracto valida tus cargos reales contra el banco y nunca bloquea ni hace irreversible el uso diario"_ o _"sin estimaciones artificiales de interés rotativo"_. Si el flujo está bien diseñado, no necesita justificarse.
- **Subtítulos redundantes:** si el título dice _"Compras en cuotas"_, no escribas 3 renglones repitiendo cómo funciona una tarjeta. Usa 1 sola frase concreta o elimínalo.
- **Placeholders crípticos:** evitar `0 (negativo = bonif.)` → usar `0 (usa - para bonificación)` o un helper discreto.

---

## 4. Mezcla de Pronombres y Registro

Mezclar **tuteo** (`Registra`, `Define`, `Tienes`), **voseo** (`Cerrá`, `Podés`, `Tenés`) y **usted** (`Ingrese`, `Seleccione`) en la misma app o pantalla delata inmediatamente texto ensamblado por IA.

- **Estándar ContaWave (por defecto):** español neutro con **tuteo directo y sobrio** (_Registra_, _Cierra_, _Define_, _Ingresa_, _Selecciona_, _Puedes_, _Tienes_).
- **Revisión obligatoria en validaciones y errores:** los mensajes de error en formularios suelen colar _"Ingrese..."_ o _"Seleccione..."_; conviértelos siempre a _"Ingresa..."_ / _"Selecciona..."_.

---

## 5. Micro-Ruido de Etiquetas y Formatos

- **Signo `+` duplicado junto a iconos:**
  - Mal: `<Plus /> <span>+ Nueva compra</span>`, `<CalendarPlus /> <span>+ Cuotas preexistentes</span>`, `<RotateCcw /> <span>+ Reintegro</span>`.
  - Bien: `<Plus /> <span>Nueva compra</span>`, `<CalendarPlus /> <span>Cargar cuotas previas</span>`, `<RotateCcw /> <span>Registrar reintegro</span>`.
- **Prefijos matemáticos ASCII en tablas/resúmenes:**
  - Mal: `(-) Pagos realizados`, `(+) Compras y cuotas`, `(=) Saldo financiado`, `(±) Ajuste de saldo`.
  - Bien: etiquetas limpias (`Pagos realizados`, `Compras y cuotas`, `Saldo financiado`, `Ajuste de saldo`) con el signo en el monto formateado y jerarquía tipográfica/divisores sutiles.
- **Nombres de columnas pesados:**
  - Mal: `Mes (Venc.)`, `Uso Previsto (+)`, `Pagos Planeados (-)`, `Estado / Línea`.
  - Bien: `Vencimiento`, `Consumos estimados`, `Pago planificado`, `Estado`.

---

## 6. Redundancias de Layout y UX

1. **KPIs repetidos en sub-tarjetas:** Si los KPIs superiores ya muestran _Deuda total_ y _Cuotas por vencer_, la barra del extracto debajo no debe volver a mostrar los mismos dos números; debe mostrar métricas propias del período (_Compras y cuotas_, _Pagos realizados_, _Cargos e intereses_).
2. **Controles desconectados de su contenedor:** Un `<select>` de ciclo/período flotando suelto arriba de la tarjeta del extracto añade ruido; intégralo en la cabecera de la tarjeta que controla.
3. **Acciones duplicadas en la misma pantalla:** Evitar poner el mismo CTA en el header, en un banner de alerta y en la tarjeta. Deja 1 CTA hero en el header y mueve las acciones contextuales junto al bloque al que afectan.
4. **Duplicación en barras fijas (sticky):** Si en escritorio ya existe un panel lateral sticky con el total en vivo, oculta la cifra repetida en la barra inferior (`lg:hidden`) y muestra un hint breve o estado de cambios.
5. **Formularios/tablas largas con guardado lejos:** Si el usuario puede editar múltiples filas (ej. 12 meses), agrega recálculo visual inmediato y una barra flotante de cambios sin guardar (`Descartar` / `Guardar cambios`).

---

## 7. Anti-Patrones Visuales (Estética Oscura y Pesada)

1. **Abuso de `bg-primary` / `border-primary` en Light Mode:** En `globals.css`, `--primary` es `#231238` (casi negro). Usarlo en botones secundarios, tabs activos, filtros, switches, barras de progreso o tiles seleccionados vuelve la pantalla oscura y con "bordes negros".
2. **Competencia de botones sólidos:** Nunca coloques 2 o más botones con relleno sólido oscuro/gradiente uno al lado del otro. Usa 1 CTA principal (`bg-brand-gradient`), acciones tonales (`bg-indigo-50 text-indigo-700 border-indigo-200`) y secundarios neutros (`bg-card border-border`).
3. **Cajas bordeadas dentro de cajas bordeadas:** Evita `rounded-xl border` → dentro `rounded-lg border bg-muted/30` → dentro botones con borde. Reemplaza las sub-cajas por divisores sutiles (`border-t border-border/60`).
4. **Inputs negros en Dark Mode:** Evita `bg-background` (`#020617`) dentro de `bg-card` (`#0F172A`); usa `bg-slate-50/70 dark:bg-slate-950/50`.
5. **Overlays de modales inconsistentes:** Unifica todos los modales en `bg-slate-950/60 backdrop-blur-xs`.
