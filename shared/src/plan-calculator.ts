import { z } from 'zod';

export const DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE = 24;
export const DEFAULT_CARD_SUGGESTED_ANNUAL_RATE = 0;

export const PlanLeverSchema = z.enum(['pmt', 'capital', 'rate']);
export type PlanLever = z.infer<typeof PlanLeverSchema>;

export const PlanChargeKindSchema = z.enum(['fixed', 'pct', 'variable']);
export type PlanChargeKind = z.infer<typeof PlanChargeKindSchema>;

export const PlanChargeRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  kind: PlanChargeKindSchema,
  value: z.number().min(0),
  included: z.boolean().default(true),
  expenseAccountId: z.string().uuid().optional().nullable(),
});
export type PlanChargeRule = z.infer<typeof PlanChargeRuleSchema>;

export const PlanCalculatorMetaSchema = z.object({
  solve: PlanLeverSchema,
  typed: z.object({
    pmt: z.boolean(),
    capital: z.boolean(),
    rate: z.boolean(),
  }),
  suggestedAnnualRate: z.number().min(0).max(999.9999).optional(),
  skipDisbursementEntry: z.boolean().optional(),
});
export type PlanCalculatorMeta = z.infer<typeof PlanCalculatorMetaSchema>;

export type PlanCellOverride = Record<string, number | string>;
export type PlanCellOverrideMap = Record<number, PlanCellOverride>;

export interface UnifiedPlanInput {
  count: number;
  pmt: number;
  capital: number;
  rate: number;
  solve: PlanLever;
  charges: readonly PlanChargeRule[];
  firstDue: string;
  decimalPlaces?: number;
}

export interface UnifiedPlanRow {
  date: string;
  principal: number;
  interest: number;
  charges: Record<string, number>;
}

export interface UnifiedPlanResult {
  ready: boolean;
  pmt: number;
  capital: number;
  rate: number;
  warning: string | null;
  rows: UnifiedPlanRow[];
}

export interface UnifiedPlanSummary {
  capital: number;
  interest: number;
  chargesTotal: number;
  totalPayable: number;
  manualCapitalDelta: number;
  editedCellsCount: number;
}

export function roundPlanMoney(value: number, decimals = 0): number {
  const safeDec = Math.max(0, Math.min(4, Math.floor(decimals ?? 0)));
  const factor = Math.pow(10, safeDec);
  return Math.round((Number(value || 0) + Number.EPSILON) * factor) / factor;
}

export function addMonthsIso(iso: string, months: number): string {
  const parts = String(iso).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) {
    return iso;
  }
  const [y, m, d] = parts;
  const base = new Date(Date.UTC(y, m - 1 + months, 1));
  const max = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, max));
  return base.toISOString().slice(0, 10);
}

function presentValue(pmt: number, monthlyRate: number, n: number): number {
  if (n <= 0) return 0;
  return monthlyRate > 0 ? (pmt * (1 - Math.pow(1 + monthlyRate, -n))) / monthlyRate : pmt * n;
}

export function sanitizeDecimalDraft(raw: string): string {
  const cleaned = raw
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .replace(/^0+(?=\d)/, '');
  const parts = cleaned.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
}

function solveAnnualRate(
  basePayment: number,
  capital: number,
  includedPct: number,
  n: number,
): number {
  if (n <= 0 || capital <= 0 || basePayment <= 0) return 0;
  let lo = 0;
  let hi = 999.9999 / 1200;
  for (let k = 0; k < 60; k += 1) {
    const mid = (lo + hi) / 2;
    if (presentValue(basePayment, mid + includedPct, n) > capital) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.min(999.99, Math.round(((lo + hi) / 2) * 1200 * 100) / 100);
}

function computeRowCharges(
  balance: number,
  charges: readonly PlanChargeRule[],
  decimals: number,
): { rowCharges: Record<string, number>; pctIncluded: number } {
  const rowCharges: Record<string, number> = {};
  let pctIncluded = 0;
  for (const c of charges) {
    const rawAmt = c.kind === 'pct' ? (balance * c.value) / 100 : c.value;
    const rounded = roundPlanMoney(Math.max(0, rawAmt), decimals);
    rowCharges[c.id] = rounded;
    if (c.kind === 'pct' && c.included) {
      pctIncluded += rounded;
    }
  }
  return { rowCharges, pctIncluded };
}

export function buildUnifiedPlan(input: UnifiedPlanInput): UnifiedPlanResult {
  const n = Math.max(1, Math.min(240, Math.floor(input.count || 1)));
  const decimals = Math.max(0, Math.min(4, Math.floor(input.decimalPlaces ?? 0)));
  const { charges, solve } = input;

  const includedFlat = charges
    .filter((c) => c.included && c.kind !== 'pct')
    .reduce((sum, c) => sum + Math.max(0, Number(c.value || 0)), 0);
  const includedPct =
    charges
      .filter((c) => c.included && c.kind === 'pct')
      .reduce((sum, c) => sum + Math.max(0, Number(c.value || 0)), 0) / 100;

  let pmt = Math.max(0, Number(input.pmt || 0));
  let capital = Math.max(0, Number(input.capital || 0));
  let rate = Math.max(0, Number(input.rate || 0));
  let warning: string | null = null;

  const ready =
    (solve === 'capital' && pmt > 0) ||
    (solve === 'pmt' && capital > 0) ||
    (solve === 'rate' && pmt > 0 && capital > 0);

  if (!ready) {
    return { ready: false, pmt, capital, rate, warning, rows: [] };
  }

  const basePayment = pmt - includedFlat;
  if (solve !== 'pmt' && basePayment <= 0) {
    warning = 'Los cargos incluidos superan el valor de la cuota.';
    return { ready: false, pmt, capital, rate, warning, rows: [] };
  }

  if (solve === 'capital') {
    capital = roundPlanMoney(presentValue(basePayment, rate / 1200 + includedPct, n), decimals);
  } else if (solve === 'pmt') {
    const effRate = rate / 1200 + includedPct;
    const raw = effRate > 0 ? (capital * effRate) / (1 - Math.pow(1 + effRate, -n)) : capital / n;
    pmt = roundPlanMoney(raw + includedFlat, decimals);
  } else if (presentValue(basePayment, includedPct, n) < capital) {
    rate = 0;
    warning = 'Con esa cuota no llegás a cubrir el capital. Revisá la cuota o las que faltan.';
  } else {
    rate = solveAnnualRate(basePayment, capital, includedPct, n);
  }

  const monthlyRate = rate / 1200;
  const paymentForDebt = Math.max(0, pmt - includedFlat);
  let balance = roundPlanMoney(capital, decimals);
  const rows: UnifiedPlanRow[] = [];

  for (let k = 0; k < n; k += 1) {
    const interest = roundPlanMoney(Math.max(0, balance * monthlyRate), decimals);
    const { rowCharges, pctIncluded } = computeRowCharges(balance, charges, decimals);
    const principal =
      k === n - 1
        ? roundPlanMoney(balance, decimals)
        : Math.max(
            0,
            Math.min(balance, roundPlanMoney(paymentForDebt - interest - pctIncluded, decimals)),
          );
    rows.push({
      date: addMonthsIso(input.firstDue, k),
      principal,
      interest,
      charges: rowCharges,
    });
    balance = roundPlanMoney(Math.max(0, balance - principal), decimals);
  }

  return { ready: true, pmt, capital: roundPlanMoney(capital, decimals), rate, warning, rows };
}

export function applyUnifiedPlanOverrides(
  rows: readonly UnifiedPlanRow[],
  overrides: PlanCellOverrideMap,
): UnifiedPlanRow[] {
  return rows.map((row, idx) => {
    const override = overrides[idx];
    if (!override) return row;
    const charges = { ...row.charges };
    for (const key of Object.keys(charges)) {
      if (override[key] !== undefined) {
        charges[key] = Number(override[key]);
      }
    }
    return {
      date: override.date !== undefined ? String(override.date) : row.date,
      principal: override.principal !== undefined ? Number(override.principal) : row.principal,
      interest: override.interest !== undefined ? Number(override.interest) : row.interest,
      charges,
    };
  });
}

export function getUnifiedRowTotal(row: UnifiedPlanRow, decimals = 0): number {
  const chargesSum = Object.values(row.charges).reduce((sum, v) => sum + Number(v || 0), 0);
  return roundPlanMoney(row.principal + row.interest + chargesSum, decimals);
}

export function countActivePlanOverrides(
  overrides: PlanCellOverrideMap,
  rowCount: number,
  chargeIds: readonly string[],
): number {
  const chargeIdSet = new Set(chargeIds);
  let total = 0;
  for (const [idxStr, rowOverride] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    if (!Number.isInteger(idx) || idx < 0 || idx >= rowCount) continue;
    for (const key of Object.keys(rowOverride)) {
      if (key === 'date' || key === 'principal' || key === 'interest' || chargeIdSet.has(key)) {
        total += 1;
      }
    }
  }
  return total;
}

export function computeUnifiedPlanSummary(
  basePlan: UnifiedPlanResult,
  finalRows: readonly UnifiedPlanRow[],
  overrides: PlanCellOverrideMap,
  charges: readonly PlanChargeRule[],
  decimals = 0,
): UnifiedPlanSummary {
  const capital = roundPlanMoney(
    finalRows.reduce((sum, r) => sum + r.principal, 0),
    decimals,
  );
  const interest = roundPlanMoney(
    finalRows.reduce((sum, r) => sum + r.interest, 0),
    decimals,
  );
  const totalPayable = roundPlanMoney(
    finalRows.reduce((sum, r) => sum + getUnifiedRowTotal(r, decimals), 0),
    decimals,
  );
  const chargesTotal = roundPlanMoney(Math.max(0, totalPayable - capital - interest), decimals);
  const manualCapitalDelta = roundPlanMoney(capital - basePlan.capital, decimals);
  const editedCellsCount = countActivePlanOverrides(
    overrides,
    finalRows.length,
    charges.map((c) => c.id),
  );

  return {
    capital,
    interest,
    chargesTotal,
    totalPayable,
    manualCapitalDelta,
    editedCellsCount,
  };
}
