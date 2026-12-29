# Voz de Marca, Glosario Oficial y Tokens UI — ContaWave

Guía condensada para mantener 100% de coherencia entre todos los módulos de ContaWave (`frontend/src/app/globals.css`, `frontend/src/config/navigation.ts` y `docs/design/Manual de Marca y Sistema de Diseño UI.md`).

---

## 1. Personalidad y Voz de ContaWave

- **Tono:** Ejecutivo, sereno, claro y directo. Como un asesor financiero moderno, nunca como un manual ERP ni una app gamificada.
- **Persona gramatical:** Español neutro con **tuteo sobrio** (`Registra`, `Cierra`, `Define`, `Ingresa`, `Selecciona`, `Puedes`). Evitar mezclar voseo (`Cerrá`, `Podés`) o usted (`Ingrese`).
- **Principio de economía verbal:** Cada palabra visible debe ayudar a decidir o actuar. Si una frase no responde _"¿qué es esto?"_ o _"¿qué hago ahora?"_, bórrala.

---

## 2. Glosario Oficial de Módulos y Conceptos

Usa siempre los nombres reales que el usuario ve en la navegación de ContaWave (nunca anglicismos ni nombres internos de spec):

| Concepto interno / Evitar                        | Nombre oficial en ContaWave                               |
| ------------------------------------------------ | --------------------------------------------------------- |
| `Rolling Forecast` / `Cash Flow Forecast`        | **Caja Proyectada**                                       |
| `Income Statement Forecast`                      | **Resultados Proyectados**                                |
| `Commitments` / `Compromisos` (en texto general) | **Pagos y Cobros**                                        |
| `Q2` / `Egresos Operativos Q2`                   | **tu presupuesto de gastos**                              |
| `Q1` / `Ingresos Q1`                             | **tus ingresos presupuestados**                           |
| `Ledger` / `Journal Entries`                     | **Libro Diario** / **Transacciones**                      |
| `Cupo disponible`                                | **Línea disponible**                                      |
| `Totalero` / `Modo Totalero (100%)`              | **Pago total**                                            |
| `Decaimiento de cuotas`                          | **Adelantar cuotas**                                      |
| `Cuenta líquida`                                 | **Cuenta bancaria o efectivo** (o simplemente **Cuenta**) |

---

## 3. Jerarquía Visual y Tokens Tailwind (Light + Dark Mode)

> **Por qué NO usar `bg-primary` / `border-primary` para acentos en Light Mode:**
> En `frontend/src/app/globals.css`, `--primary` está definido como `267 51% 15%` (`#231238`, casi negro), mientras que la escala `indigo-*` está mapeada a la paleta oficial **Orquídea / Brand Vivid (`#9333EA` → `#C85FE0`)**. Por eso, las pantallas de referencia (`Préstamos`, `Pagos y Cobros`, `Tarjetas de Crédito`, `Sidebar`) usan `bg-brand-gradient` y la escala `indigo-*` para todos los acentos activos.

| Elemento UI                                               | Clases recomendadas                                                                                                                                                                                  | Notas                                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **CTA Principal** (máx. 1 por vista/modal)                | `bg-brand-gradient text-white shadow-brand-glow-sm hover:opacity-95`                                                                                                                                 | Altura táctil `min-h-11`, `rounded-lg`, `font-semibold`.                      |
| **Acción Secundaria Tonal** (acción clave de sub-sección) | `border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/70`                         | Destaca sin competir ni oscurecer la vista.                                   |
| **Acción Secundaria Neutra**                              | `border border-border bg-card text-foreground hover:bg-muted`                                                                                                                                        | Para cancelar, configurar, exportar o acciones terciarias.                    |
| **Acción Destructiva (inicio)**                           | `border border-rose-200 dark:border-rose-900/60 bg-card text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30`                                                                 | Confirmación final en `bg-destructive text-destructive-foreground`.           |
| **Tabs principales (Control segmentado)**                 | Contenedor: `bg-muted/70 p-1 rounded-xl border border-border`<br>Activo: `bg-card text-indigo-600 dark:text-indigo-400 shadow-xs`<br>Inactivo: `text-muted-foreground hover:text-foreground`         | Consistente con _Préstamos_ y _Pagos y Cobros_.                               |
| **Chips de filtro / Toggles activos**                     | Activo: `border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300`<br>Inactivo: `border-border bg-card text-muted-foreground hover:bg-muted`                        | Cero bordes negros (`border-primary`).                                        |
| **Tiles seleccionables (modales / formularios)**          | Activo: `border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500/20`<br>Inactivo: `border-border bg-card hover:bg-muted/50`                                                   | Icono interno en `text-indigo-600 dark:text-indigo-400`.                      |
| **Links, iconos de cabecera y progreso**                  | Links/Iconos: `text-indigo-600 dark:text-indigo-400`<br>Badge icono: `bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400`<br>Barra progreso: `bg-indigo-600 dark:bg-indigo-500` | Alerta de uso alto (`>= 85%`) en `bg-rose-500`.                               |
| **Inputs y Selects**                                      | `min-h-11 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring`                        | Evita cajas pitch-black en Dark Mode.                                         |
| **Alertas de error**                                      | `rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300`                                                                          | Suave y legible en ambos temas.                                               |
| **Alertas de aviso / atención**                           | `rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200`                                                                 | Sin bordes demasiado duros.                                                   |
| **Overlay de Modales**                                    | `fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4`                                                                                       | Bottom-sheet en móvil (`rounded-t-2xl`), dialog en desktop (`sm:rounded-xl`). |

---

## 4. Checklist Rápido Pre-Entrega

- [ ] Cero `bg-primary`, `border-primary` o `text-primary` en botones, tabs, chips o tiles (salvo excepciones explícitas).
- [ ] Cero brackets arbitrarios de Tailwind (`w-[...]`, `text-[...]`, `bg-[#...]`).
- [ ] Todo importe, saldo y porcentaje usa `font-bold tracking-tight tabular-nums` y alineación `text-right` en tablas.
- [ ] Máximo 1 CTA `bg-brand-gradient` por pantalla/modal.
- [ ] Cero `+` duplicados dentro de botones con icono.
- [ ] Cero términos de spec (`Q1–Q4`, `A1`, `(k)`, `(N)`, `no bloqueantes`, `Preview`, `Default:`, `Rolling Forecast`, `Totalero`).
- [ ] Tuteo neutro 100% consistente (sin voseo ni usted mezclado).
- [ ] Touch targets `>= 44px` (`min-h-11`) en móvil y `focus-visible:ring-2 focus-visible:ring-ring`.
