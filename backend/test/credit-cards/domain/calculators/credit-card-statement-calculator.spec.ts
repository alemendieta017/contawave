import {
  buildPersistedSnapshots,
  buildRawPlans,
  computeCardCycleChain,
  computeCreditCardState,
  computeOpeningBalanceRemaining,
  formatNullableIsoTimestamp,
  stripCycleMovements,
} from '@/credit-cards/domain/calculators/credit-card-statement-calculator';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallmentPlan,
  CreditCardStatement,
} from '@/credit-cards/domain/models/credit-card.model';

describe('credit-card-statement-calculator', () => {
  describe('formatNullableIsoTimestamp', () => {
    it('handles null, undefined, Date instances, and pre-formatted ISO strings', () => {
      expect(formatNullableIsoTimestamp(null)).toBeNull();
      expect(formatNullableIsoTimestamp(undefined)).toBeNull();
      expect(formatNullableIsoTimestamp(new Date('2026-10-20T12:00:00.000Z'))).toBe(
        '2026-10-20T12:00:00.000Z',
      );
      expect(formatNullableIsoTimestamp('2026-10-20T12:00:00.000Z')).toBe(
        '2026-10-20T12:00:00.000Z',
      );
    });
  });

  describe('buildPersistedSnapshots', () => {
    it('computes net balanceAdjustmentAmount from CREDIT minus DEBIT entries on liability account', () => {
      const statements: CreditCardStatement[] = [
        {
          id: 'st-1',
          creditCardId: 'cc-1',
          statementPeriod: '2026-09',
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          nextClosingDate: '2026-10-24',
          nextDueDate: '2026-11-10',
          minimumPayment: 50.25,
          closingChargesJson: [
            { id: 'chg-1', concept: 'Cargo', expenseAccountId: 'exp-1', amount: 10 },
          ],
          closingChargesTransactionId: 'tx-chg',
          balanceAdjustmentMetaJson: {
            bankTotal: 505,
            calculatedTotal: 500,
            delta: 5,
            counterpartType: 'CATEGORY',
            counterpartAccountId: 'exp-1',
          },
          balanceAdjustmentTransactionId: 'tx-adj',
        },
        {
          id: 'st-2',
          creditCardId: 'cc-1',
          statementPeriod: '2026-10',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
          nextClosingDate: null,
          nextDueDate: null,
          minimumPayment: null,
          closingChargesJson: [],
          closingChargesTransactionId: null,
          balanceAdjustmentMetaJson: null,
          balanceAdjustmentTransactionId: null,
        },
      ];

      const txMap = new Map<string, CardLedgerTransactionInput>([
        [
          'tx-adj',
          {
            id: 'tx-adj',
            accountingDate: '2026-09-25',
            description: 'Ajuste',
            entries: [
              { accountId: 'liab-1', entryType: 'CREDIT', amount: 12.345 },
              { accountId: 'liab-1', entryType: 'DEBIT', amount: 2.345 },
              { accountId: 'other', entryType: 'DEBIT', amount: 999 },
            ],
          },
        ],
      ]);

      const snapshots = buildPersistedSnapshots(statements, txMap, 'liab-1', 2);
      expect(snapshots[0]).toEqual(
        expect.objectContaining({
          balanceAdjustmentAmount: 10,
          minimumPayment: 50.25,
        }),
      );
      expect(snapshots[1]).toEqual(
        expect.objectContaining({
          balanceAdjustmentAmount: 0,
          minimumPayment: null,
        }),
      );
    });
  });

  describe('buildRawPlans', () => {
    it('sorts plans by purchaseDate descending, sorts installments, and extracts decayFee metadata', () => {
      const plans: CreditCardInstallmentPlan[] = [
        {
          id: 'plan-old',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-p1',
          description: 'Plan Viejo',
          categoryAccountId: 'exp-1',
          categoryAccountName: 'Tech',
          interestExpenseAccountId: null,
          purchaseDate: '2026-09-01',
          totalCapital: 300,
          startInstallmentNumber: 1,
          installmentsCount: 2,
          withInterest: false,
          isPreexisting: false,
          status: 'FINISHED',
          terminatedAtDate: '2026-10-05',
          terminatedStatementPeriod: '2026-10',
          acceleratedCapitalAmount: 150,
          refundedBilledCapital: null,
          decayFeeTransactionId: 'tx-fee',
          refundTransactionId: null,
          installments: [
            {
              id: 'i2',
              planId: 'plan-old',
              installmentNumber: 2,
              targetStatementPeriod: '2026-10',
              principalAmount: 150,
              interestAmount: 0,
              interestTransactionId: null,
              interestPostingState: 'SKIPPED',
              status: 'CANCELLED',
            },
            {
              id: 'i1',
              planId: 'plan-old',
              installmentNumber: 1,
              targetStatementPeriod: '2026-09',
              principalAmount: 150,
              interestAmount: 0,
              interestTransactionId: null,
              interestPostingState: 'SKIPPED',
              status: 'SCHEDULED',
            },
          ],
          createdAt: new Date('2026-09-01T10:00:00.000Z'),
        },
        {
          id: 'plan-new',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-p2',
          description: 'Plan Nuevo',
          categoryAccountId: 'exp-1',
          interestExpenseAccountId: null,
          purchaseDate: '2026-10-01',
          totalCapital: 400,
          startInstallmentNumber: 1,
          installmentsCount: 2,
          withInterest: false,
          isPreexisting: true,
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          installments: [],
        },
      ];

      const txMap = new Map<string, CardLedgerTransactionInput>([
        [
          'tx-fee',
          {
            id: 'tx-fee',
            accountingDate: '2026-10-05',
            description: 'Penalidad',
            entries: [
              { accountId: 'liab-1', entryType: 'CREDIT', amount: 25 },
              {
                accountId: 'exp-fee',
                entryType: 'DEBIT',
                amount: 25,
                account: { name: 'Cargos Cancelación', isCashOrBank: false },
              },
            ],
          },
        ],
      ]);

      const rawPlans = buildRawPlans(plans, txMap, 'liab-1', 2, '2026-10-20T12:00:00.000Z');

      expect(rawPlans.map((p) => p.id)).toEqual(['plan-new', 'plan-old']);
      expect(rawPlans[0].categoryAccountName).toBe('Categoría');
      expect(rawPlans[0].createdAt).toBe('2026-10-20T12:00:00.000Z');
      expect(rawPlans[0].status).toBe('ACTIVE');

      expect(rawPlans[1].installments.map((i) => i.installmentNumber)).toEqual([1, 2]);
      expect(rawPlans[1].decayFeeAmount).toBe(25);
      expect(rawPlans[1].decayFeeAccountId).toBe('exp-fee');
      expect(rawPlans[1].decayFeeAccountName).toBe('Cargos Cancelación');
      expect(rawPlans[1].status).toBe('FINISHED');

      const missingFeeTx = buildRawPlans(plans, new Map(), 'liab-1', 2, '2026-10-20T12:00:00.000Z');
      expect(missingFeeTx[1].decayFeeAmount).toBe(0);
    });
  });

  describe('computeOpeningBalanceRemaining', () => {
    const card: CreditCard = {
      id: 'cc-1',
      userId: 'u-1',
      name: 'Visa',
      currencyId: 'usd',
      liabilityAccountId: 'liab-1',
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: null,
      openingDate: '2026-09-01',
      openingTransactionId: 'tx-open',
      status: 'ACTIVE',
    };

    it('returns net positive credit on liability account rounded to decimalPlaces', () => {
      const txMap = new Map<string, CardLedgerTransactionInput>([
        [
          'tx-open',
          {
            id: 'tx-open',
            accountingDate: '2026-09-01',
            description: 'Saldo inicial',
            entries: [
              { accountId: 'liab-1', entryType: 'CREDIT', amount: 150.456 },
              { accountId: 'liab-1', entryType: 'DEBIT', amount: 50.456 },
              { accountId: 'cap-1', entryType: 'DEBIT', amount: 100 },
            ],
          },
        ],
      ]);

      expect(computeOpeningBalanceRemaining(card, txMap, 2)).toBe(100);
      expect(
        computeOpeningBalanceRemaining({ ...card, openingTransactionId: null }, txMap, 2),
      ).toBe(0);
      expect(computeOpeningBalanceRemaining(card, new Map(), 2)).toBe(0);
    });
  });

  describe('computeCardCycleChain and computeCreditCardState', () => {
    it('computes statement chain, debt, utilization, and archive/delete eligibility purely', () => {
      const card: CreditCard = {
        id: 'cc-1',
        userId: 'user-1',
        name: 'Visa USD',
        currencyId: 'usd',
        liabilityAccountId: 'liab-1',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 1000,
        openingDate: '2026-09-01',
        openingTransactionId: 'tx-open',
        status: 'ACTIVE',
        currency: { id: 'usd', code: 'USD', symbol: '$', decimalPlaces: 2, rateToBase: 7500 },
        liabilityAccount: { id: 'liab-1', name: 'Visa USD', status: 'ACTIVE' },
        statements: [],
        installmentPlans: [
          {
            id: 'plan-1',
            creditCardId: 'cc-1',
            purchaseTransactionId: 'tx-plan',
            description: 'Compra cuotas',
            categoryAccountId: 'exp-1',
            categoryAccountName: 'Tech',
            interestExpenseAccountId: null,
            purchaseDate: '2026-10-02',
            totalCapital: 300,
            startInstallmentNumber: 1,
            installmentsCount: 3,
            withInterest: false,
            isPreexisting: false,
            status: 'ACTIVE',
            terminatedAtDate: null,
            terminatedStatementPeriod: null,
            acceleratedCapitalAmount: null,
            refundedBilledCapital: null,
            decayFeeTransactionId: null,
            refundTransactionId: null,
            installments: [
              {
                id: 'i1',
                planId: 'plan-1',
                installmentNumber: 1,
                targetStatementPeriod: '2026-10',
                principalAmount: 100,
                interestAmount: 0,
                interestTransactionId: null,
                interestPostingState: 'SKIPPED',
                status: 'SCHEDULED',
              },
              {
                id: 'i2',
                planId: 'plan-1',
                installmentNumber: 2,
                targetStatementPeriod: '2026-11',
                principalAmount: 100,
                interestAmount: 0,
                interestTransactionId: null,
                interestPostingState: 'SKIPPED',
                status: 'SCHEDULED',
              },
              {
                id: 'i3',
                planId: 'plan-1',
                installmentNumber: 3,
                targetStatementPeriod: '2026-12',
                principalAmount: 100,
                interestAmount: 0,
                interestTransactionId: null,
                interestPostingState: 'SKIPPED',
                status: 'SCHEDULED',
              },
            ],
          },
        ],
      };

      const transactions: CardLedgerTransactionInput[] = [
        {
          id: 'tx-1',
          accountingDate: '2026-09-24',
          description: 'Compra movida a octubre',
          entries: [
            { accountId: 'liab-1', entryType: 'CREDIT', amount: 150 },
            {
              accountId: 'exp-1',
              entryType: 'DEBIT',
              amount: 150,
              account: { name: 'Comercio', isCashOrBank: false },
            },
          ],
        },
      ];

      const state = computeCreditCardState({
        card,
        transactions,
        cycleOverridesMap: new Map([['tx-1', '2026-10']]),
        todayIso: '2026-10-20',
        rateToBase: 7500,
        nowIso: '2026-10-20T12:00:00.000Z',
        requestedPeriod: '2026-10',
      });

      expect(state.selectedCycle.period).toBe('2026-10');
      expect(state.totalDebt).toBe(450);
      expect(state.totalDebtBase).toBe(450 * 7500);
      expect(state.futureInstallments).toBe(200);
      expect(state.availableCredit).toBe(550);
      expect(state.utilizationPct).toBe(45);
      expect(state.canArchive).toBe(false);
      expect(state.canDelete).toBe(false);

      const summary = stripCycleMovements(state.selectedCycle);
      expect('movements' in summary).toBe(false);

      const chain = computeCardCycleChain({
        card,
        statements: [],
        plans: card.installmentPlans!,
        transactionsById: new Map(),
        ledgerMovements: [],
        cycleOverrides: new Map(),
        todayIso: '2026-10-20',
        decimalPlaces: 2,
        earliestMovementDate: null,
        latestRequiredPeriod: '2026-12',
        nowIso: '2026-10-20T12:00:00.000Z',
      });
      expect(chain.cycles.length).toBeGreaterThan(0);
      expect(chain.rawPlans).toHaveLength(1);
    });

    it('blocks archiving when totalDebt is 0 but future installments remain scheduled', () => {
      const card: CreditCard = {
        id: 'cc-2',
        userId: 'user-1',
        name: 'Visa Zero',
        currencyId: 'usd',
        liabilityAccountId: 'liab-1',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 1000,
        openingDate: '2026-09-01',
        openingTransactionId: null,
        status: 'ACTIVE',
        currency: { id: 'usd', code: 'USD', symbol: '$', decimalPlaces: 2, rateToBase: 1 },
        liabilityAccount: { id: 'liab-1', name: 'Visa Zero', status: 'ACTIVE' },
        statements: [],
        installmentPlans: [
          {
            id: 'plan-fut',
            creditCardId: 'cc-2',
            purchaseTransactionId: 'tx-plan',
            description: 'Cuotas futuras',
            categoryAccountId: 'exp-1',
            interestExpenseAccountId: null,
            purchaseDate: '2026-10-02',
            totalCapital: 100,
            startInstallmentNumber: 1,
            installmentsCount: 1,
            withInterest: false,
            isPreexisting: false,
            status: 'ACTIVE',
            terminatedAtDate: null,
            terminatedStatementPeriod: null,
            acceleratedCapitalAmount: null,
            refundedBilledCapital: null,
            decayFeeTransactionId: null,
            refundTransactionId: null,
            installments: [
              {
                id: 'i-fut',
                planId: 'plan-fut',
                installmentNumber: 1,
                targetStatementPeriod: '2026-12',
                principalAmount: 100,
                interestAmount: 0,
                interestTransactionId: null,
                interestPostingState: 'SKIPPED',
                status: 'SCHEDULED',
              },
            ],
          },
        ],
      };
      const state = computeCreditCardState({
        card,
        transactions: [
          {
            id: 'tx-pay',
            accountingDate: '2026-10-05',
            description: 'Pago anticipado',
            entries: [
              { accountId: 'liab-1', entryType: 'DEBIT', amount: 100 },
              {
                accountId: 'cash-1',
                entryType: 'CREDIT',
                amount: 100,
                account: { name: 'Banco', isCashOrBank: true },
              },
            ],
          },
        ],
        cycleOverridesMap: new Map(),
        todayIso: '2026-10-20',
        rateToBase: 1,
        nowIso: '2026-10-20T12:00:00.000Z',
      });
      expect(state.totalDebt).toBe(0);
      expect(state.canArchive).toBe(false);
      expect(state.archiveBlockReason).toBe('La tarjeta tiene cuotas futuras programadas.');
    });

    it('flows posted INSTALLMENT_INTEREST live from Ledger without double counting and allows deletion of preexisting-only cards', () => {
      const card: CreditCard = {
        id: 'cc-open-active',
        userId: 'u-1',
        name: 'Visa Activa',
        currencyId: 'cur-pyg',
        liabilityAccountId: 'liab-1',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 5000,
        openingDate: '2026-09-01',
        openingTransactionId: 'tx-open',
        status: 'ACTIVE',
        currency: { id: 'cur-pyg', code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
        statements: [
          {
            id: 'st-sep',
            creditCardId: 'cc-open-active',
            statementPeriod: '2026-09',
            closingDate: '2026-09-24',
            dueDate: '2026-10-10',
            nextClosingDate: null,
            nextDueDate: null,
            minimumPayment: null,
            closingChargesJson: [],
            closingChargesTransactionId: null,
            balanceAdjustmentMetaJson: null,
            balanceAdjustmentTransactionId: null,
          },
        ],
        installmentPlans: [
          {
            id: 'plan-pre',
            creditCardId: 'cc-open-active',
            purchaseTransactionId: 'tx-pre',
            description: 'TV Preexistente',
            categoryAccountId: 'exp-1',
            interestExpenseAccountId: 'int-1',
            purchaseDate: '2026-09-01',
            totalCapital: 500,
            startInstallmentNumber: 1,
            installmentsCount: 1,
            withInterest: true,
            isPreexisting: true,
            status: 'ACTIVE',
            terminatedAtDate: null,
            terminatedStatementPeriod: null,
            acceleratedCapitalAmount: null,
            refundedBilledCapital: null,
            decayFeeTransactionId: null,
            refundTransactionId: null,
            installments: [
              {
                id: 'i-pre-1',
                planId: 'plan-pre',
                installmentNumber: 1,
                targetStatementPeriod: '2026-09',
                principalAmount: 500,
                interestAmount: 50,
                interestTransactionId: 'tx-int-edited',
                interestPostingState: 'POSTED',
                chargesTransactionIdsJson: { 'charge-1': 'tx-charge-1' },
                status: 'SCHEDULED',
              },
            ],
          },
        ],
      };
      const state = computeCreditCardState({
        card,
        transactions: [
          {
            id: 'tx-open',
            accountingDate: '2026-09-01',
            description: 'Saldo inicial',
            entries: [
              { accountId: 'cap-1', entryType: 'DEBIT', amount: 300 },
              {
                accountId: 'liab-1',
                entryType: 'CREDIT',
                amount: 300,
                account: { name: 'Visa Activa', isCashOrBank: false },
              },
            ],
          },
          {
            id: 'tx-pre',
            accountingDate: '2026-09-01',
            description: 'TV Preexistente',
            entries: [
              { accountId: 'exp-1', entryType: 'DEBIT', amount: 500 },
              {
                accountId: 'liab-1',
                entryType: 'CREDIT',
                amount: 500,
                account: { name: 'Visa Activa', isCashOrBank: false },
              },
            ],
          },
          {
            id: 'tx-int-edited',
            accountingDate: '2026-09-22',
            description: 'Interés editado en Diario',
            originModule: 'MANUAL',
            entries: [
              { accountId: 'int-1', entryType: 'DEBIT', amount: 75 },
              {
                accountId: 'liab-1',
                entryType: 'CREDIT',
                amount: 75,
                account: { name: 'Visa Activa', isCashOrBank: false },
              },
            ],
          },
        ],
        cycleOverridesMap: new Map(),
        todayIso: '2026-10-20',
        rateToBase: 1,
        nowIso: '2026-10-20T12:00:00.000Z',
      });
      const sepCycle = state.cycles.find((c) => c.period === '2026-09')!;
      expect(sepCycle.derivedStatus).toBe('CLOSED');
      expect(sepCycle.financialCharges).toBe(75);
      expect(sepCycle.totalStatement).toBe(875);
      expect(sepCycle.movements.filter((m) => m.kind === 'INSTALLMENT_INTEREST')).toHaveLength(1);
      expect(sepCycle.movements.find((m) => m.kind === 'INSTALLMENT_INTEREST')).toMatchObject({
        transactionId: 'tx-int-edited',
        amount: 75,
        date: '2026-09-22',
        interestPosted: true,
        canEditInline: true,
        originModule: 'MANUAL',
      });
      expect(state.activeStatement.period).toBe('2026-10');
      expect(state.activeStatement.derivedStatus).toBe('OPEN');
      expect(state.canDelete).toBe(true);
    });
  });
});
