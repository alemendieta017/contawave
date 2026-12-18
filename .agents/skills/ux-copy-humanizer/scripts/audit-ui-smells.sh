#!/usr/bin/env bash
set -euo pipefail

# Audit UI/UX copy smells, spec leaks, pronoun mixing, double plus signs,
# and dark primary token misuse across target directories or files.
#
# Usage:
#   bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh [paths...]
# Example:
#   bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh frontend/src/app/loans frontend/src/components/loans

if [ "$#" -eq 0 ]; then
  TARGETS=("frontend/src/app" "frontend/src/components")
else
  TARGETS=("$@")
fi

FOUND=0

run_check() {
  local title="$1"
  local pattern="$2"
  local extra_flags="${3:-}"
  local matches

  # shellcheck disable=SC2086
  matches=$(grep -rnE $extra_flags --include="*.ts" --include="*.tsx" --exclude="*.test.*" --exclude="*.spec.*" "$pattern" "${TARGETS[@]}" 2>/dev/null || true)

  if [ -n "$matches" ]; then
    FOUND=1
    echo ""
    echo "=== $title ==="
    echo "$matches"
  fi
}

echo "Auditing targets: ${TARGETS[*]}"

run_check \
  "1. Spec leaks & engineering jargon (Q1-Q4, A1, (k)/(N), Rolling Forecast, Totalero, no bloqueantes, Preview, Default:)" \
  '\b(Q[1-4]|Rolling Forecast|Totalero|totalero|no bloqueantes?|Preview |Default:|Sub-Spec|LIFO)\b|\(A1\)|\(k\)|\(N\)|intereses A1'

run_check \
  "2. Heavy accounting / ERP jargon exposed to users" \
  'cuenta pasiva contable|Contrapartida|contrapartida|Capital vivo|Imputa el saldo|sin caja|físicamente|no se duplica el pasivo|asiento contable|Decaimiento|Decaído'

run_check \
  "3. AI clichés & defensive UX copy" \
  'en 30 segundos|sin sorpresas|estimaciones artificiales|nunca bloquea ni hace irreversible'

run_check \
  "4. Pronoun / register mixing (voseo or usted)" \
  '\b(Cerrá|Podés|Tenés|Registrá|Definí|Elegí|Cargá|Revisá|Ingrese|Seleccione|Verifique|Complete|Agregue)\b'

run_check \
  "5. Double '+' inside button labels or ASCII math prefixes in UI labels" \
  '>\s*\+\s+[A-ZÁÉÍÓÚÑ]|["'\'']\([+\-=±]\)\s+'

run_check \
  "6. Dark primary tokens in Light Mode (bg-primary / border-primary / text-primary)" \
  '\b(bg-primary|border-primary|text-primary)\b'

run_check \
  "7. Inconsistent dark modal overlays (bg-black/ or bg-slate-950/70)" \
  'bg-black/|bg-slate-950/70'

run_check \
  "8. Tailwind arbitrary magic values ([...])" \
  '\b(w|h|p|px|py|m|mx|my|text|bg|border|rounded)-\[[^]]+\]'

echo ""
if [ "$FOUND" -eq 0 ]; then
  echo "CLEAN: No UI/copy smells detected in ${TARGETS[*]}."
else
  echo "DONE: Review findings above against .agents/skills/ux-copy-humanizer/references/."
fi
