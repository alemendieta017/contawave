import {
  addMonthsIsoDate,
  calculateFrenchAmortizationSchedule,
  calculateLoanDerived,
  calculateLoanInstallmentDerived,
  computeLoansKpis,
  deriveLoanView,
  getTodayIsoDate,
  roundMoney,
} from '@/loans/domain/calculators/loan-calculator';
import { Loan } from '@/loans/domain/models/loan.model';

const CUR_USD_ID = '33333333-3333-4333-8333-333333333333';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_INSURANCE_ID = '77777777-7777-4777-8777-777777777777';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COL_SEG_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const INST_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('loan-calculator domain engine', () => {
  it('calculates French amortization with exact principal sum and decreasing interest', () => {
    const schedule = calculateFrenchAmortizationSchedule({
      principal: 12000000,
      annualRate: 13.5,
      count: 12,
      firstDueDate: '2026-12-01',
      decimalPlaces: 0,
    });

    expect(schedule).toHaveLength(12);
    const totalPrincipal = schedule.reduce((sum, r) => sum + r.principalAmount, 0);
    expect(totalPrincipal).toBe(12000000);
    expect(schedule[0].installmentNumber).toBe(1);
    expect(schedule[11].installmentNumber).toBe(12);
    expect(schedule[0].interestAmount).toBeGreaterThan(schedule[11].interestAmount);
    expect(schedule[0].principalAmount).toBeLessThan(schedule[11].principalAmount);
    expect(schedule.every((r) => r.principalAmount > 0)).toBe(true);
  });

  it('handles 0% annual rate with multi-decimal rounding and exact last installment adjustment', () => {
    const schedule = calculateFrenchAmortizationSchedule({
      principal: 100,
      annualRate: 0,
      count: 3,
      firstDueDate: '2026-01-31',
      startInstallmentNumber: 5,
      decimalPlaces: 2,
    });

    expect(schedule.map((r) => r.installmentNumber)).toEqual([5, 6, 7]);
    expect(schedule.map((r) => r.dueDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(schedule.map((r) => r.interestAmount)).toEqual([0, 0, 0]);
    expect(schedule.map((r) => r.principalAmount)).toEqual([33.33, 33.33, 33.34]);
    expect(
      roundMoney(
        schedule.reduce((s, r) => s + r.principalAmount, 0),
        2,
      ),
    ).toBe(100);
  });

  it('enforces capital-only status invariants and non-negative pending charges on mora overpayment', () => {
    const cols = [
      {
        id: COL_INT_ID,
        name: 'Interés',
        expenseAccountId: ACC_INTEREST_ID,
        isActive: true,
        sortOrder: 0,
      },
      {
        id: COL_SEG_ID,
        name: 'Seguros',
        expenseAccountId: ACC_INSURANCE_ID,
        isActive: true,
        sortOrder: 1,
      },
    ];

    // Charges-only payment leaves status PENDING (not PARTIAL or PAID)
    const chargesOnly = calculateLoanInstallmentDerived(
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-12-15',
        principalAmount: 1000000,
        chargesJson: { [COL_INT_ID]: 135000, [COL_SEG_ID]: 25000 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: null,
            allocatedPrincipal: 0,
            allocatedChargesJson: { [COL_INT_ID]: 135000 },
            paidAt: '2026-12-01',
          },
        ],
      },
      cols,
      '2026-12-01',
    );

    expect(chargesOnly.status).toBe('PENDING');
    expect(chargesOnly.paidPrincipal).toBe(0);
    expect(chargesOnly.pendingPrincipal).toBe(1000000);
    expect(chargesOnly.pendingCharges[COL_INT_ID]).toBe(0);
    expect(chargesOnly.pendingCharges[COL_SEG_ID]).toBe(25000);

    // Partial principal + past due date => PARTIAL with isOverdue = true
    const partialOverdue = calculateLoanInstallmentDerived(
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-10',
        principalAmount: 1000000,
        chargesJson: { [COL_INT_ID]: 100000 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: 'je-1',
            allocatedPrincipal: 400000,
            allocatedChargesJson: { [COL_INT_ID]: 150000 },
            paidAt: '2026-11-12',
          },
        ],
      },
      cols,
      '2026-11-20',
    );

    expect(partialOverdue.status).toBe('PARTIAL');
    expect(partialOverdue.isOverdue).toBe(true);
    expect(partialOverdue.paidPrincipal).toBe(400000);
    expect(partialOverdue.pendingPrincipal).toBe(600000);
    expect(partialOverdue.pendingCharges[COL_INT_ID]).toBe(0);

    // Full principal paid => PAID even when scheduled charge wasn't paid in full, and extraChargesJson adds to paidTotal
    const fullCapital = calculateLoanInstallmentDerived(
      {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-11-01',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 50000 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_2_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: 'je-2',
            allocatedPrincipal: 500000,
            allocatedChargesJson: {},
            extraChargesJson: [{ label: 'Mora', expenseAccountId: ACC_INTEREST_ID, amount: 15000 }],
            paidAt: '2026-11-01',
          },
        ],
      },
      cols,
      '2026-11-20',
    );

    expect(fullCapital.status).toBe('PAID');
    expect(fullCapital.isOverdue).toBe(false);
    expect(fullCapital.paidTotal).toBe(515000);
    expect(fullCapital.scheduledTotal).toBe(550000);
  });

  it('derives loan status and converts multi-currency portfolio KPIs to base', () => {
    const derivedSettled = calculateLoanDerived([
      {
        installmentNumber: 1,
        dueDate: '2026-11-10',
        paidPrincipal: 1000,
        pendingPrincipal: 0,
        paidTotal: 1100,
        pendingTotal: 0,
        status: 'PAID',
        isOverdue: false,
      },
    ]);
    expect(derivedSettled.status).toBe('SETTLED');
    expect(derivedSettled.progressPercent).toBe(100);

    const kpis = computeLoansKpis([
      {
        id: LOAN_ID,
        name: 'Préstamo USD',
        currencyId: CUR_USD_ID,
        currencyCode: 'USD',
        currencySymbol: 'u$s',
        decimalPlaces: 2,
        rateToBase: 7500,
        initialPrincipal: 1000,
        annualRate: 8,
        openingDate: '2026-10-01',
        startInstallmentNumber: 1,
        totalInstallmentsCount: 2,
        liabilityAccountId: ACC_LIABILITY_ID,
        liabilityAccountName: 'Préstamo USD',
        defaultPaymentAccountId: ACC_BANK_ID,
        defaultPaymentAccountName: 'Banco Itaú',
        initialTransactionId: TX_INIT_ID,
        status: 'ACTIVE',
        paidPrincipal: 0,
        pendingPrincipal: 1000,
        paidChargesTotal: 0,
        totalPaid: 0,
        progressPercent: 0,
        paidInstallmentsCount: 0,
        pendingInstallmentsCount: 1,
        nextDueDate: '2026-12-05',
        nextInstallmentNumber: 1,
        nextInstallmentPendingTotal: 520,
        isNextOverdue: false,
        activeMovementsCount: 0,
        capitalAdjustmentsCount: 0,
        deleteActionPreview: 'DELETE',
        chargeColumns: [],
        installments: [
          {
            id: INST_1_ID,
            loanId: LOAN_ID,
            installmentNumber: 1,
            dueDate: '2026-12-05',
            principalAmount: 500,
            charges: {},
            paidPrincipal: 0,
            pendingPrincipal: 500,
            paidCharges: {},
            pendingCharges: {},
            scheduledTotal: 520,
            paidTotal: 0,
            pendingTotal: 520,
            status: 'PENDING',
            isOverdue: false,
            allocations: [],
          },
        ],
        createdAt: '2026-10-01T00:00:00Z',
      },
    ]);

    expect(kpis.totalPendingPrincipalBase).toBe(7500000);
    expect(kpis.monthlyLoadBase).toBe(3900000);
    expect(kpis.activeLoansCount).toBe(1);
    expect(kpis.nextInstallment?.loanId).toBe(LOAN_ID);

    // Edge cases: non-finite rounding, date helpers, unknown charge columns, OVERDUE & SETTLED KPIs
    expect(roundMoney(Number.NaN)).toBe(0);
    expect(getTodayIsoDate(180)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(getTodayIsoDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(addMonthsIsoDate('not-a-date', 2)).toBe('not-a-date');

    const overdueUnknownCols = calculateLoanInstallmentDerived(
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-01-01',
        principalAmount: 1000,
        chargesJson: { 'legacy-col': 50 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: null,
            allocatedPrincipal: 0,
            allocatedChargesJson: { 'legacy-col': 20, 'orphan-col': 10 },
            extraChargesJson: [{ label: 'Mora', expenseAccountId: ACC_BANK_ID, amount: 15 }],
            paidAt: '2026-01-02',
          },
        ],
      },
      [],
    );
    expect(overdueUnknownCols.status).toBe('OVERDUE');
    expect(overdueUnknownCols.pendingCharges['legacy-col']).toBe(30);
    expect(overdueUnknownCols.paidCharges['orphan-col']).toBe(10);
    expect(overdueUnknownCols.paidTotal).toBe(45);

    const noAllocations = calculateLoanInstallmentDerived(
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2099-01-01',
        principalAmount: 0,
      },
      [
        {
          id: 'col-zero',
          name: 'Seguro',
          expenseAccountId: ACC_BANK_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
    );
    expect(noAllocations.status).toBe('PAID');
    expect(noAllocations.pendingCharges['col-zero']).toBe(0);

    const partialNoDate = calculateLoanInstallmentDerived(
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 3,
        dueDate: '2099-01-01',
        principalAmount: 500,
        chargesJson: { 'col-zero': 100 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: null,
            allocatedPrincipal: 200,
            allocatedChargesJson: { 'col-zero': 100 },
            paidAt: '2026-01-05',
          },
        ],
      },
      [
        {
          id: 'col-zero',
          name: 'Seguro',
          expenseAccountId: ACC_BANK_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
    );
    expect(partialNoDate.status).toBe('PARTIAL');
    expect(partialNoDate.pendingCharges['col-zero']).toBe(0);

    const emptyDerived = calculateLoanDerived([]);
    expect(emptyDerived.status).toBe('SETTLED');
    expect(emptyDerived.progressPercent).toBe(0);

    const mixedKpis = computeLoansKpis([
      {
        id: 'loan-settled',
        status: 'SETTLED',
        rateToBase: 1,
        pendingPrincipal: 0,
        paidInstallmentsCount: 2,
        pendingInstallmentsCount: 0,
        installments: [],
      } as any,
      {
        id: 'loan-later',
        name: 'Later',
        status: 'ACTIVE',
        rateToBase: 1,
        pendingPrincipal: 100,
        paidInstallmentsCount: 0,
        pendingInstallmentsCount: 1,
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        installments: [
          {
            id: 'i-later',
            installmentNumber: 2,
            dueDate: '2026-12-10',
            pendingTotal: 100,
            status: 'PENDING',
            isOverdue: false,
          },
        ],
      } as any,
      {
        id: 'loan-earlier-same-day',
        name: 'Earlier',
        status: 'ACTIVE',
        rateToBase: 1,
        pendingPrincipal: 100,
        paidInstallmentsCount: 0,
        pendingInstallmentsCount: 1,
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        installments: [
          {
            id: 'i-early',
            installmentNumber: 1,
            dueDate: '2026-12-10',
            pendingTotal: 100,
            status: 'PENDING',
            isOverdue: false,
          },
        ],
      } as any,
    ]);
    expect(mixedKpis.settledLoansCount).toBe(1);
    expect(mixedKpis.activeLoansCount).toBe(2);
    expect(mixedKpis.nextInstallment?.loanId).toBe('loan-earlier-same-day');
  });

  describe('deriveLoanView', () => {
    it('sorts charge columns and installments, flags allocated columns, computes extra charges and delete preview', () => {
      const loan: Loan = {
        id: LOAN_ID,
        userId: 'user-1',
        name: 'Préstamo Test',
        currencyId: CUR_USD_ID,
        initialPrincipal: 2000,
        annualRate: 8,
        openingDate: '2026-09-01',
        startInstallmentNumber: 1,
        totalInstallmentsCount: 2,
        liabilityAccountId: ACC_LIABILITY_ID,
        defaultPaymentAccountId: ACC_BANK_ID,
        initialTransactionId: TX_INIT_ID,
        status: 'ACTIVE',
        chargeColumns: [
          {
            id: COL_SEG_ID,
            loanId: LOAN_ID,
            name: 'Seguro',
            expenseAccountId: ACC_INSURANCE_ID,
            expenseAccountName: 'Seguros',
            isActive: false,
            sortOrder: 2,
          },
          {
            id: COL_INT_ID,
            loanId: LOAN_ID,
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            expenseAccountName: 'Intereses',
            isActive: true,
            sortOrder: 1,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            loanId: LOAN_ID,
            installmentNumber: 2,
            dueDate: '2026-11-01',
            principalAmount: 1000,
            chargesJson: { [COL_INT_ID]: 40 },
            allocations: [],
          },
          {
            id: INST_1_ID,
            loanId: LOAN_ID,
            installmentNumber: 1,
            dueDate: '2026-10-01',
            principalAmount: 1000,
            chargesJson: { [COL_INT_ID]: 50 },
            allocations: [
              {
                id: ALLOC_1_ID,
                installmentId: INST_1_ID,
                transactionId: TX_PAY_ID,
                principalJournalEntryId: 'je-1',
                allocatedPrincipal: 1000,
                allocatedChargesJson: { [COL_INT_ID]: 50 },
                extraChargesJson: [
                  {
                    label: 'Punitorio',
                    expenseAccountId: ACC_INTEREST_ID,
                    expenseAccountName: null,
                    amount: 10.5,
                  },
                ],
                principalAdjustmentsJson: [],
                paidAt: '2026-10-02',
              },
            ],
          },
        ],
        createdAt: new Date('2026-09-01T00:00:00.000Z'),
      };

      const view = deriveLoanView(loan, '2026-10-15');

      expect(view.chargeColumns.map((c) => c.column.id)).toEqual([COL_INT_ID, COL_SEG_ID]);
      expect(view.chargeColumns[0].hasAllocations).toBe(true);
      expect(view.chargeColumns[1].hasAllocations).toBe(false);
      expect(view.installments.map((i) => i.installment.installmentNumber)).toEqual([1, 2]);
      expect(view.installments[0].allocations[0].totalAmount).toBe(1060.5);
      expect(view.installments[0].allocations[0].extraCharges[0].expenseAccountName).toBe(
        'Intereses',
      );
      expect(view.activeMovementsCount).toBe(1);
      expect(view.deleteActionPreview).toBe('BLOCKED');
      expect(view.status).toBe('ACTIVE');
    });

    it('returns DELETE preview when loan has no active allocations', () => {
      const loan: Loan = {
        id: LOAN_ID,
        userId: 'user-1',
        name: 'Sin pagos',
        currencyId: CUR_USD_ID,
        initialPrincipal: 1000,
        annualRate: 0,
        openingDate: '2026-09-01',
        startInstallmentNumber: 1,
        totalInstallmentsCount: 1,
        liabilityAccountId: ACC_LIABILITY_ID,
        defaultPaymentAccountId: null,
        initialTransactionId: TX_INIT_ID,
        status: 'ACTIVE',
        chargeColumns: [],
        installments: [
          {
            id: INST_1_ID,
            loanId: LOAN_ID,
            installmentNumber: 1,
            dueDate: '2026-11-01',
            principalAmount: 1000,
            chargesJson: {},
            allocations: [],
          },
        ],
        createdAt: '2026-09-01T00:00:00.000Z',
      };

      const view = deriveLoanView(loan, '2026-10-15');
      expect(view.activeMovementsCount).toBe(0);
      expect(view.deleteActionPreview).toBe('DELETE');
    });
  });
});
