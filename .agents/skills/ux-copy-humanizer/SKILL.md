---
name: ux-copy-humanizer
description: >-
  Audits and refines UI copy, labels, microcopy, terminology, visual hierarchy, and UX
  redundancies in ContaWave screens so interfaces feel human, clear, concise, and faithful
  to the brand instead of robotic, verbose, overly technical, or AI-generated. Activate
  whenever the user asks to humanize copy, clean up labels/texts, remove AI smells or
  spec jargon, simplify redundant UI/UX, or align colors, buttons, and borders on any
  module after implementation.
---

# ContaWave UX, Copy & Visual Humanizer

Procedimiento sistemático para transformar pantallas funcionales (especialmente las generadas desde especificaciones técnicas o con IA) en interfaces **humanas, sobrias, escaneables y coherentes** con la personalidad de **ContaWave** (_Autoridad Serena_, _Fluidez Moderna_, _Pragmatismo Ejecutivo_).

---

## Regla de Oro (Alcance y Seguridad)

- **Cero cambios destructivos en contratos ni lógica:** Mantén intactos esquemas de BD, migraciones, nombres de propiedades de DTO/API (`resetToTotalero`, `USAGE_EXCEEDS_Q2_BUDGET`, enums internos) y reglas contables de partida doble.
- **Qué sí se edita:** Etiquetas UI, títulos, subtítulos, placeholders, badges, tooltips, empty states, mensajes de validación/alerta (en `frontend/`, `shared/` y `backend/`), clases Tailwind de presentación y layout/agrupación de controles redundantes.
- **No inventar reglas de negocio:** Simplifica cómo se explica y presenta el flujo, nunca alteres qué calcula o persiste.

---

## Flujo de Trabajo en 5 Fases

### Fase 1: Diagnóstico Automático y Línea Base

1. Ejecuta el script de auditoría sobre el módulo objetivo (y sus archivos relacionados en `shared/` o `backend/` si emiten mensajes visibles):
   ```bash
   bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh frontend/src/app/<modulo> frontend/src/components/<modulo>
   ```
2. Consulta la línea base real del proyecto antes de proponer cambios:
   - [Manual de Marca y Sistema de Diseño UI](../../../docs/design/Manual%20de%20Marca%20y%20Sistema%20de%20Dise%C3%B1o%20UI.md)
   - [navigation.ts](../../../frontend/src/config/navigation.ts) (nombres oficiales de pantallas en ContaWave)
   - [contawave-voice-and-ui.md](./references/contawave-voice-and-ui.md) (voz, glosario oficial y tabla de tokens UI)
   - Al menos 1 pantalla madura de referencia (`frontend/src/app/loans/page.tsx`, `frontend/src/app/commitments/page.tsx` o `frontend/src/app/credit-cards/page.tsx`).

### Fase 2: Auditoría en 4 Ejes

Lee cada archivo del módulo objetivo y clasifica hallazgos usando [ai-smells-catalog.md](./references/ai-smells-catalog.md):

1. **Fugas de especificación y tecnicismos:** códigos internos (`Q2`, `Q4`, `A1`, `(k)`, `(N)`, `Spec`), palabras en inglés sin traducir (`Rolling Forecast`, `Preview`, `Default:`), enums crudos (`ACTUAL`, `PROYECTADO`), o jerga contable innecesaria (`cuenta pasiva contable`, `contrapartida`, `imputar`, `asiento`, `capital vivo`, `físicamente`).
2. **Olor a IA, verbosidad y tono inconsistente:** subtítulos largos que explican lo obvio, promesas cliché (_"en 30 segundos"_, _"sin sorpresas"_), disclaimers defensivos (_"(no bloqueantes)"_, _"nunca bloquea ni hace irreversible..."_), y mezcla de tuteo/voseo/usted (`Registra` + `Cerrá` + `Ingrese`).
3. **Redundancias de UX e información:**
   - Signos `+` literales dentro de botones que ya llevan icono `<Plus />` u otro icono de acción.
   - Métricas repetidas entre KPIs superiores y barras/cards secundarias en la misma pantalla.
   - Botones duplicados (misma acción en header, banner y tarjeta; o total repetido en sidebar sticky y barra inferior en desktop).
   - Selectores flotantes fuera del bloque que controlan, o botones de guardado lejanos en tablas largas sin barra de cambios sin guardar.
4. **Identidad visual, colores y bordes:**
   - Detectar abuso de `bg-primary` / `border-primary` / `text-primary` (en Light Mode `--primary` es `#231238`, casi negro).
   - Detectar cajas bordeadas anidadas innecesarias, inputs demasiado oscuros en Dark Mode (`bg-background` sobre `bg-card`), overlays inconsistentes y exceso de botones sólidos compitiendo por foco.

### Fase 3: Alineación Breve (cuando hay decisiones de dominio)

- **Aplica directo** las correcciones inequívocas: quitar fugas de spec (`Q2`, `A1`, `(k)/(N)`), unificar tuteo neutro, quitar `+` dobles, alinear colores/bordes con ContaWave y eliminar duplicaciones obvias.
- **Consulta al usuario** (con recomendación clara) si hay términos de dominio ambiguos o cambios estructurales relevantes en una pantalla (p. ej. renombrar un concepto bancario local, mover acciones del header o fusionar secciones).

### Fase 4: Reescritura y Limpieza Sistemática

Aplica estas reglas en orden:

1. **Copy conciso y humano (Regla de Poda):**
   - **Títulos de sección / modal:** 2–5 palabras directas (_"Planificación de pagos"_, _"Registrar reintegro"_).
   - **Subtítulos:** máximo 1 frase corta orientada a lo que el usuario logra; si el título ya se entiende solo, omite el subtítulo.
   - **Botones:** verbo + objeto breve (_"Pagar tarjeta"_, _"Guardar cambios"_, _"Agregar cargo"_). Nunca `<Plus /> + Agregar...`.
   - **Placeholders:** ejemplos realistas o formato simple; nunca explicaciones técnicas largas ni `Default:`.
   - **Estados y badges:** capitalización normal (_"Mes actual"_, _"En curso"_, _"Pago total"_), nunca `ALL_CAPS`.
   - **Desgloses numéricos:** usar alineación tabular (`tabular-nums text-right`) y signos en los importes, nunca prefijos ASCII `(+)` / `(-)` / `(=)` / `(±)` en etiquetas.
2. **Tokens visuales limpios (DRY):**
   - Usa la jerarquía oficial definida en [contawave-voice-and-ui.md](./references/contawave-voice-and-ui.md): 1 CTA principal en `bg-brand-gradient`, acciones tonales y estados activos en `indigo-50/500/600`, tabs segmentados en `bg-muted/70` + `bg-card`, secundarios neutros en `bg-card border-border`.
   - Si el módulo repite los mismos estilos en 3+ componentes, centralízalos en un archivo `*-ui.ts` local.
3. **Coherencia con mensajes de `shared/` y `backend/`:**
   - Revisa si alertas, warnings o motivos de bloqueo vienen construidos desde `shared/` o `backend/` y humanízalos ahí también sin cambiar los códigos de error ni las claves del contrato.

### Fase 5: Verificación Obligatoria

1. Re-ejecuta el script de auditoría para confirmar 0 smells pendientes:
   ```bash
   bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh <rutas_objetivo>
   ```
2. Actualiza las aserciones de texto en los tests de UI afectados (`frontend/src/tests/*.test.tsx`) y agrega tests si incorporaste feedback en vivo o nuevos estados visuales.
3. Ejecuta los quality gates del proyecto:
   ```bash
   npm run format:check
   npm run validate
   ```
4. Presenta un resumen corto con tabla **Antes → Después** de los cambios más visibles y qué validar en Light + Dark Mode y móvil (`375px`).

---

## Referencias

- [Catálogo de AI Smells, Jerga y Redundancias UX](./references/ai-smells-catalog.md)
- [Voz de Marca, Glosario Oficial y Tokens UI de ContaWave](./references/contawave-voice-and-ui.md)
- [Script de Auditoría Rápida](./scripts/audit-ui-smells.sh)
