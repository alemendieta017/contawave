import {
  CreateCommitmentRequestSchema,
  CreateLoanRequestSchema,
  getLatestDeletableLoanAllocation,
  getNextPayableLoanInstallment,
  getSubledgerOriginMeta,
  hasReauthCredential,
  isSubledgerManagedOrigin,
  LoanCapitalAdjustmentInputSchema,
  type TransactionOriginModule,
  PayLoanInstallmentRequestSchema,
  UpdateLoanPlanRequestSchema,
} from '@sistema-contable/shared';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('shared index helpers & refinement schemas', () => {
  describe('hasReauthCredential', () => {
    it('returns true only when password or googleIdToken has non-whitespace content', () => {
      expect(hasReauthCredential({})).toBe(false);
      expect(hasReauthCredential({ currentPassword: '   ', googleIdToken: '' })).toBe(false);
      expect(hasReauthCredential({ currentPassword: 'secret' })).toBe(true);
      expect(hasReauthCredential({ googleIdToken: 'token' })).toBe(true);
    });
  });

  describe('CreateCommitmentRequestSchema', () => {
    const base = {
      contactId: UUID_1,
      direction: 'OUTFLOW' as const,
      originType: 'CATEGORY' as const,
      description: 'Alquiler',
      totalAmount: 1000,
      categoryAccountId: UUID_2,
      installments: [
        { dueDate: '2026-05-05', amount: 500 },
        { dueDate: '2026-06-05', amount: 500 },
      ],
    };

    it('accepts balanced commitment with matching origin account', () => {
      expect(CreateCommitmentRequestSchema.safeParse(base).success).toBe(true);
    });

    it('rejects mismatched installments sum or missing required origin account', () => {
      expect(
        CreateCommitmentRequestSchema.safeParse({
          ...base,
          totalAmount: 1200,
        }).success,
      ).toBe(false);

      expect(
        CreateCommitmentRequestSchema.safeParse({
          ...base,
          categoryAccountId: null,
        }).success,
      ).toBe(false);

      expect(
        CreateCommitmentRequestSchema.safeParse({
          ...base,
          originType: 'CASH_TRANSFER',
          cashAccountId: null,
        }).success,
      ).toBe(false);
    });
  });

  describe('Loan schemas', () => {
    it('validates CreateLoanRequestSchema NEW disbursement requirement and uniqueness', () => {
      expect(
        CreateLoanRequestSchema.safeParse({
          name: 'Préstamo Personal',
          openingMode: 'NEW',
          openingDate: '2026-05-01',
          installments: [{ installmentNumber: 1, dueDate: '2026-06-01', principalAmount: 500 }],
        }).success,
      ).toBe(false);

      expect(
        CreateLoanRequestSchema.safeParse({
          name: 'Préstamo Personal',
          openingMode: 'ONGOING',
          openingDate: '2026-05-01',
          chargeColumns: [
            { clientKey: 'int', name: 'Interés', expenseAccountId: UUID_1 },
            { clientKey: 'int', name: 'Otro', expenseAccountId: UUID_2 },
          ],
          installments: [
            { installmentNumber: 1, dueDate: '2026-06-01', principalAmount: 500 },
            { installmentNumber: 1, dueDate: '2026-07-01', principalAmount: 500 },
          ],
        }).success,
      ).toBe(false);

      expect(
        CreateLoanRequestSchema.safeParse({
          name: 'Préstamo Personal',
          openingMode: 'NEW',
          openingDate: '2026-05-01',
          disbursementAccountId: UUID_3,
          chargeColumns: [{ clientKey: 'int', name: 'Interés', expenseAccountId: UUID_1 }],
          installments: [{ installmentNumber: 1, dueDate: '2026-06-01', principalAmount: 500 }],
        }).success,
      ).toBe(true);
    });

    it('validates PayLoanInstallmentRequestSchema requires total > 0', () => {
      expect(
        PayLoanInstallmentRequestSchema.safeParse({
          paymentAccountId: UUID_1,
          paidAt: '2026-05-10',
          allocatedPrincipal: 0,
          allocatedCharges: {},
        }).success,
      ).toBe(false);

      expect(
        PayLoanInstallmentRequestSchema.safeParse({
          paymentAccountId: UUID_1,
          paidAt: '2026-05-10',
          allocatedPrincipal: 0,
          allocatedCharges: { int: 10 },
          extraCharges: [{ label: 'Mora', expenseAccountId: UUID_2, amount: 5 }],
        }).success,
      ).toBe(true);
    });

    it('validates LoanCapitalAdjustmentInputSchema and UpdateLoanPlanRequestSchema', () => {
      expect(
        LoanCapitalAdjustmentInputSchema.safeParse({
          type: 'CASH_TRANSFER',
          adjustmentDate: '2026-05-10',
        }).success,
      ).toBe(false);

      expect(
        LoanCapitalAdjustmentInputSchema.safeParse({
          type: 'CATEGORY',
          adjustmentDate: '2026-05-10',
        }).success,
      ).toBe(false);

      expect(
        LoanCapitalAdjustmentInputSchema.safeParse({
          type: 'CAPITAL_ADJUSTMENT',
          adjustmentDate: '2026-05-10',
        }).success,
      ).toBe(true);

      expect(
        UpdateLoanPlanRequestSchema.safeParse({
          name: 'Préstamo',
          annualRate: 12,
          chargeColumns: [],
          installments: [{ installmentNumber: 1, dueDate: '2026-06-01', principalAmount: 500 }],
        }).success,
      ).toBe(true);
    });
  });

  describe('loan installment helpers', () => {
    it('selects next payable installment ordered by dueDate then installmentNumber', () => {
      expect(
        getNextPayableLoanInstallment([
          { id: '1', dueDate: '2026-05-01', installmentNumber: 1, status: 'PAID' },
        ]),
      ).toBeNull();

      const next = getNextPayableLoanInstallment([
        { id: '3', dueDate: '2026-07-01', installmentNumber: 3, status: 'PENDING' },
        { id: '2', dueDate: '2026-06-01', installmentNumber: 2, status: 'PENDING' },
        { id: '1', dueDate: '2026-06-01', installmentNumber: 1, status: 'PARTIAL' },
      ]);
      expect(next?.id).toBe('1');
    });

    it('resolves latest deletable loan allocation handling Date and string timestamps', () => {
      expect(
        getLatestDeletableLoanAllocation([
          { id: 'i1', installmentNumber: 1, dueDate: '2026-05-01', allocations: [] },
        ]),
      ).toBeNull();

      const latest = getLatestDeletableLoanAllocation([
        {
          id: 'i1',
          installmentNumber: 1,
          dueDate: new Date('2026-05-01T00:00:00.000Z'),
          allocations: [
            {
              id: 'a1',
              paidAt: new Date('2026-05-01T00:00:00.000Z'),
              createdAt: '2026-05-01T10:00:00.000Z',
            },
          ],
        },
        {
          id: 'i2',
          installmentNumber: 2,
          dueDate: '2026-06-01',
          allocations: [
            {
              id: 'a2',
              paidAt: '2026-06-01',
              createdAt: new Date('2026-06-01T10:00:00.000Z'),
            },
            {
              id: 'a3',
              paidAt: '2026-06-01',
              createdAt: new Date('2026-06-01T12:00:00.000Z'),
            },
          ],
        },
      ]);

      expect(latest?.installmentId).toBe('i2');
      expect(latest?.allocationId).toBe('a3');
      expect(latest?.installmentNumber).toBe(2);

      const fallback = getLatestDeletableLoanAllocation([
        {
          id: 'i1',
          installmentNumber: 1,
          dueDate: '2026-05-01',
          allocations: [
            {
              id: 'a1',
              paidAt: null,
              createdAt: 'invalid-date',
            },
          ],
        },
      ]);
      expect(fallback?.allocationId).toBe('a1');
      expect(fallback?.paidAt).toBe('');
      expect(fallback?.createdAt).toBe('invalid-date');
    });
  });

  describe('subledger origin helpers', () => {
    it('classifies subledger-managed origins accurately', () => {
      expect(isSubledgerManagedOrigin(undefined)).toBe(false);
      expect(isSubledgerManagedOrigin(null)).toBe(false);
      expect(isSubledgerManagedOrigin('MANUAL')).toBe(false);
      expect(isSubledgerManagedOrigin('BALANCE_ADJUSTMENT')).toBe(false);
      expect(isSubledgerManagedOrigin('COMMITMENT')).toBe(true);
      expect(isSubledgerManagedOrigin('LOAN')).toBe(true);
      expect(isSubledgerManagedOrigin('CREDIT_CARD')).toBe(true);
    });

    it('returns localized labels and hrefs for subledger origins', () => {
      expect(getSubledgerOriginMeta('MANUAL', 'x')).toBeNull();
      expect(getSubledgerOriginMeta('BALANCE_ADJUSTMENT', 'x')).toBeNull();
      expect(getSubledgerOriginMeta('COMMITMENT', 'c1')).toEqual({
        label: 'Pagos y Cobros',
        href: '/commitments/c1',
      });
      expect(getSubledgerOriginMeta('COMMITMENT', null)).toEqual({
        label: 'Pagos y Cobros',
        href: '/commitments',
      });
      expect(getSubledgerOriginMeta('LOAN', 'l1')).toEqual({
        label: 'Préstamos',
        href: '/loans/l1',
      });
      expect(getSubledgerOriginMeta('LOAN')).toEqual({
        label: 'Préstamos',
        href: '/loans',
      });
      expect(getSubledgerOriginMeta('CREDIT_CARD', 'cc1')).toEqual({
        label: 'Tarjetas de Crédito',
        href: '/credit-cards/cc1',
      });
      expect(getSubledgerOriginMeta('CREDIT_CARD')).toEqual({
        label: 'Tarjetas de Crédito',
        href: '/credit-cards',
      });
      expect(getSubledgerOriginMeta('OTHER' as TransactionOriginModule, 'x')).toEqual({
        label: 'Módulo Vinculado',
        href: null,
      });
    });
  });
});
