import {
  DEFAULT_CARD_SUGGESTED_ANNUAL_RATE,
  DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE,
  addMonthsIso,
  applyUnifiedPlanOverrides,
  buildCreditCardInstallmentSchedule,
  buildUnifiedPlan,
  computeUnifiedPlanSummary,
  countActivePlanOverrides,
  getUnifiedRowTotal,
  roundPlanMoney,
  sanitizeDecimalDraft,
  type PlanChargeRule,
} from '../src';

describe('plan-calculator', () => {
  it('exposes suggested annual rates for loan and card', () => {
    expect(DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE).toBe(24);
    expect(DEFAULT_CARD_SUGGESTED_ANNUAL_RATE).toBe(0);
  });

  it('rounds money respecting decimalPlaces', () => {
    expect(roundPlanMoney(1234.56, 0)).toBe(1235);
    expect(roundPlanMoney(1234.567, 2)).toBeCloseTo(1234.57, 4);
  });

  it('adds months preserving end-of-month clamping and handling invalid input', () => {
    expect(addMonthsIso('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsIso('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsIso('invalid', 1)).toBe('invalid');
  });

  it('returns not ready in blank state', () => {
    const plan = buildUnifiedPlan({
      count: 18,
      pmt: 0,
      capital: 0,
      rate: 24,
      solve: 'capital',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(plan.ready).toBe(false);
    expect(plan.rows).toEqual([]);
    expect(plan.warning).toBeNull();
  });

  it('solves capital from pmt and rate (reference example without charges)', () => {
    const plan = buildUnifiedPlan({
      count: 18,
      pmt: 850000,
      capital: 0,
      rate: 24,
      solve: 'capital',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(plan.ready).toBe(true);
    expect(plan.capital).toBe(12743227);
    expect(plan.rows).toHaveLength(18);
    expect(plan.rows.reduce((s, r) => s + r.principal, 0)).toBe(plan.capital);
  });

  it('handles included vs apart fixed charges matching reference example', () => {
    const includedCharge: PlanChargeRule = {
      id: 'seguro',
      name: 'Seguro',
      kind: 'fixed',
      value: 25000,
      included: true,
    };
    const includedPlan = buildUnifiedPlan({
      count: 18,
      pmt: 850000,
      capital: 0,
      rate: 24,
      solve: 'capital',
      charges: [includedCharge],
      firstDue: '2027-01-10',
    });
    expect(includedPlan.ready).toBe(true);
    expect(includedPlan.capital).toBe(12368426);
    expect(includedPlan.rows[0].charges.seguro).toBe(25000);
    expect(getUnifiedRowTotal(includedPlan.rows[0])).toBe(850000);

    const apartCharge: PlanChargeRule = { ...includedCharge, included: false };
    const apartPlan = buildUnifiedPlan({
      count: 18,
      pmt: 850000,
      capital: 0,
      rate: 24,
      solve: 'capital',
      charges: [apartCharge],
      firstDue: '2027-01-10',
    });
    expect(apartPlan.ready).toBe(true);
    expect(apartPlan.capital).toBe(12743227);
    expect(getUnifiedRowTotal(apartPlan.rows[0])).toBe(875000);
  });

  it('warns when included flat charges meet or exceed payment', () => {
    const plan = buildUnifiedPlan({
      count: 12,
      pmt: 100000,
      capital: 0,
      rate: 24,
      solve: 'capital',
      charges: [{ id: 'fee', name: 'Fee', kind: 'fixed', value: 100000, included: true }],
      firstDue: '2027-01-10',
    });
    expect(plan.ready).toBe(false);
    expect(plan.warning).toBeTruthy();
  });

  it('solves pmt with pct included charge and conserves capital with decimals=2', () => {
    const plan = buildUnifiedPlan({
      count: 12,
      pmt: 0,
      capital: 1000,
      rate: 12,
      solve: 'pmt',
      charges: [{ id: 'ins', name: 'Seguro %', kind: 'pct', value: 0.5, included: true }],
      firstDue: '2027-01-10',
      decimalPlaces: 2,
    });
    expect(plan.ready).toBe(true);
    expect(plan.pmt).toBeGreaterThan(0);
    const sumPrincipal = roundPlanMoney(
      plan.rows.reduce((s, r) => s + r.principal, 0),
      2,
    );
    expect(sumPrincipal).toBe(1000);
  });

  it('solves rate and warns when payment cannot cover capital', () => {
    const solved = buildUnifiedPlan({
      count: 18,
      pmt: 850000,
      capital: 12743227,
      rate: 0,
      solve: 'rate',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(solved.ready).toBe(true);
    expect(solved.rate).toBeGreaterThan(23.5);
    expect(solved.rate).toBeLessThan(24.5);

    const impossible = buildUnifiedPlan({
      count: 10,
      pmt: 50000,
      capital: 1000000,
      rate: 10,
      solve: 'rate',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(impossible.ready).toBe(true);
    expect(impossible.rate).toBe(0);
    expect(impossible.warning).toBeTruthy();
  });

  it('preserves manual overrides without mutating base rows and computes summary', () => {
    const charges: PlanChargeRule[] = [
      { id: 'seguro', name: 'Seguro', kind: 'fixed', value: 25000, included: true },
    ];
    const base = buildUnifiedPlan({
      count: 6,
      pmt: 500000,
      capital: 0,
      rate: 18,
      solve: 'capital',
      charges,
      firstDue: '2027-01-10',
    });
    const overrides = {
      2: { seguro: 40000, principal: base.rows[2].principal + 10000, date: '2027-03-15' },
      99: { seguro: 1234 },
    };
    const finalRows = applyUnifiedPlanOverrides(base.rows, overrides);
    expect(base.rows[2].charges.seguro).toBe(25000);
    expect(finalRows[2].charges.seguro).toBe(40000);
    expect(finalRows[2].date).toBe('2027-03-15');

    expect(countActivePlanOverrides(overrides, finalRows.length, ['seguro'])).toBe(3);

    const summary = computeUnifiedPlanSummary(base, finalRows, overrides, charges);
    expect(summary.manualCapitalDelta).toBe(10000);
    expect(summary.editedCellsCount).toBe(3);
    expect(summary.totalPayable).toBe(summary.capital + summary.interest + summary.chargesTotal);
  });

  it('delegates buildCreditCardInstallmentSchedule to unified plan engine', () => {
    const schedule = buildCreditCardInstallmentSchedule({
      installmentsCount: 6,
      startInstallmentNumber: 1,
      firstStatementPeriod: '2027-01',
      defaultClosingDay: 18,
      defaultDueDay: 6,
      decimalPlaces: 0,
      baseInput: 'CAPITAL',
      capitalAmount: 1800000,
      hasInterest: false,
    });
    expect(schedule.rows).toHaveLength(6);
    expect(schedule.totalCapital).toBe(1800000);
    expect(schedule.totalInterest).toBe(0);
    expect(schedule.impliedAnnualRate).toBe(0);
  });

  it('sanitizes decimal drafts allowing a single decimal separator', () => {
    expect(sanitizeDecimalDraft('12,34.56abc')).toBe('12.3456');
    expect(sanitizeDecimalDraft('18.5')).toBe('18.5');
    expect(sanitizeDecimalDraft('')).toBe('');
  });

  it('handles 0% rate, count=1, variable charges, and pct apart charges conserving capital (INV-01, INV-03)', () => {
    const zeroRate = buildUnifiedPlan({
      count: 1,
      pmt: 500000,
      capital: 0,
      rate: 0,
      solve: 'capital',
      charges: [{ id: 'var', name: 'Variable', kind: 'variable', value: 20000, included: true }],
      firstDue: '2027-01-10',
    });
    expect(zeroRate.ready).toBe(true);
    expect(zeroRate.capital).toBe(480000);
    expect(zeroRate.rows[0].principal).toBe(480000);
    expect(zeroRate.rows[0].interest).toBe(0);
    expect(zeroRate.rows[0].charges.var).toBe(20000);
    expect(getUnifiedRowTotal(zeroRate.rows[0])).toBe(500000);

    const pctApart = buildUnifiedPlan({
      count: 6,
      pmt: 0,
      capital: 1000,
      rate: 0,
      solve: 'pmt',
      charges: [{ id: 'pct', name: 'Seguro %', kind: 'pct', value: 1, included: false }],
      firstDue: '2027-01-10',
      decimalPlaces: 2,
    });
    expect(pctApart.ready).toBe(true);
    const sumPrincipal = roundPlanMoney(
      pctApart.rows.reduce((s, r) => s + r.principal, 0),
      2,
    );
    expect(sumPrincipal).toBe(1000);
    expect(pctApart.rows[0].charges.pct).toBe(10);
    expect(getUnifiedRowTotal(pctApart.rows[0], 2)).toBeCloseTo(
      pctApart.rows[0].principal + pctApart.rows[0].interest + pctApart.rows[0].charges.pct,
      2,
    );
  });

  it('clamps non-positive count safely and rejects negative payment without invalid schedules', () => {
    const zeroCount = buildUnifiedPlan({
      count: 0,
      pmt: 500000,
      capital: 0,
      rate: 12,
      solve: 'capital',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(zeroCount.ready).toBe(true);
    expect(zeroCount.rows).toHaveLength(1);
    expect(zeroCount.rows[0].principal).toBeGreaterThan(0);

    const negativePmt = buildUnifiedPlan({
      count: 6,
      pmt: -100000,
      capital: 0,
      rate: 12,
      solve: 'capital',
      charges: [],
      firstDue: '2027-01-10',
    });
    expect(negativePmt.ready).toBe(false);
  });
});
