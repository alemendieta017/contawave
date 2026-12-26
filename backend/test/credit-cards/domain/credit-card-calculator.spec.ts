import {
  AccountType,
  buildCreditCardCycleWindows,
  clampDayToMonth,
  computeCreditCardPaymentPlan,
  computeCreditCardStatementChain,
  computeCreditCardsPortfolioKpis,
  computeCycleDatesForPeriod,
  CreditCardListItemDto,
  deriveCreditCardStatementStatus,
  getAccountCapabilities,
  RawCardInstallmentPlan,
  RawCardLedgerMovement,
} from '@sistema-contable/shared';
import {
  distributeInstallmentPrincipals,
  extractLedgerMovementsForCard,
} from '@/credit-cards/domain/credit-card-calculator';
import { CardLedgerTransactionInput } from '@/credit-cards/domain/credit-card.model';

describe('Credit Card Domain & Shared Pure Engine (Sub-Spec 01)', () => {
  describe('getAccountCapabilities', () => {
    it('allows manual entry on active CREDIT_CARD while locking budget, balance adjustment and direct management', () => {
      expect(
        getAccountCapabilities({
          type: AccountType.LIABILITY,
          status: 'ACTIVE',
          isCashOrBank: false,
          isControlAccount: true,
          controlType: 'CREDIT_CARD',
        }),
      ).toEqual({
        allowManualEntry: true,
        allowManualBudget: false,
        allowManualBalanceAdjustment: false,
        allowDirectManagement: false,
      });
    });

    it('locks all operations on LOAN, RECEIVABLE, PAYABLE and NET_INCOME', () => {
      for (const controlType of ['LOAN', 'RECEIVABLE', 'PAYABLE']) {
        expect(
          getAccountCapabilities({
            type: AccountType.LIABILITY,
            status: 'ACTIVE',
            isControlAccount: true,
            controlType,
          }),
        ).toEqual({
          allowManualEntry: false,
          allowManualBudget: false,
          allowManualBalanceAdjustment: false,
          allowDirectManagement: false,
        });
      }

      expect(
        getAccountCapabilities({
          type: AccountType.EQUITY,
          status: 'ACTIVE',
          systemRole: 'NET_INCOME',
        }),
      ).toEqual({
        allowManualEntry: false,
        allowManualBudget: false,
        allowManualBalanceAdjustment: false,
        allowDirectManagement: false,
      });
    });

    it('allows manual entry on CAPITAL and RETAINED_EARNINGS only', () => {
      expect(
        getAccountCapabilities({
          type: AccountType.EQUITY,
          status: 'ACTIVE',
          systemRole: 'CAPITAL',
        }),
      ).toEqual({
        allowManualEntry: true,
        allowManualBudget: false,
        allowManualBalanceAdjustment: false,
        allowDirectManagement: false,
      });
    });

    it('handles normal active and inactive accounts properly', () => {
      expect(
        getAccountCapabilities({
          type: AccountType.EXPENSE,
          status: 'ACTIVE',
          isCashOrBank: false,
        }),
      ).toEqual({
        allowManualEntry: true,
        allowManualBudget: true,
        allowManualBalanceAdjustment: true,
        allowDirectManagement: true,
      });

      expect(
        getAccountCapabilities({
          type: AccountType.ASSET,
          status: 'ACTIVE',
          isCashOrBank: true,
        }),
      ).toEqual({
        allowManualEntry: true,
        allowManualBudget: false,
        allowManualBalanceAdjustment: true,
        allowDirectManagement: true,
      });

      expect(
        getAccountCapabilities({
          type: AccountType.EXPENSE,
          status: 'INACTIVE',
          isCashOrBank: false,
        }),
      ).toEqual({
        allowManualEntry: false,
        allowManualBudget: false,
        allowManualBalanceAdjustment: false,
        allowDirectManagement: true,
      });
    });
  });

  describe('Dates, clamping & cycle window construction', () => {
    it('clamps day 31 safely for February (leap & non-leap) and 30-day months', () => {
      expect(clampDayToMonth(2026, 2, 31)).toBe('2026-02-28');
      expect(clampDayToMonth(2024, 2, 31)).toBe('2024-02-29');
      expect(clampDayToMonth(2026, 4, 31)).toBe('2026-04-30');
    });

    it('places due date in next month when dueDay <= closingDay and same month when dueDay > closingDay', () => {
      expect(computeCycleDatesForPeriod('2026-10', 24, 10)).toEqual({
        closingDate: '2026-10-24',
        dueDate: '2026-11-10',
      });
      expect(computeCycleDatesForPeriod('2026-10', 5, 20)).toEqual({
        closingDate: '2026-10-05',
        dueDate: '2026-10-20',
      });
    });

    it('respects statement date precedence: persisted(P) > persisted(P-1).next_* > default', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-08-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-15',
        persistedStatements: [
          {
            id: 'st-aug',
            statementPeriod: '2026-08',
            closingDate: '2026-08-25',
            dueDate: '2026-09-11',
            nextClosingDate: '2026-09-23',
            nextDueDate: '2026-10-09',
            minimumPayment: null,
            closingCharges: [],
            closingChargesTransactionId: null,
            balanceAdjustmentMeta: null,
            balanceAdjustmentTransactionId: null,
            balanceAdjustmentAmount: 0,
            closedAt: '2026-08-26T10:00:00Z',
            closedByCatchup: false,
            needsReview: false,
            lastClosedTotal: 0,
          },
        ],
      });

      const sep = windows.find((w) => w.period === '2026-09');
      expect(sep?.startDateExclusive).toBe('2026-08-25');
      expect(sep?.closingDate).toBe('2026-09-23');
      expect(sep?.dueDate).toBe('2026-10-09');
    });
  });

  describe('deriveCreditCardStatementStatus (6 derived states)', () => {
    it('derives all 6 states accurately', () => {
      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-20',
          closingDate: '2026-10-24',
          closedAt: null,
          closedByCatchup: false,
          needsReview: false,
          hasActivityOrBalance: false,
        }),
      ).toBe('OPEN');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-25',
          closingDate: '2026-10-24',
          closedAt: null,
          closedByCatchup: false,
          needsReview: false,
          hasActivityOrBalance: false,
        }),
      ).toBe('INACTIVE');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-25',
          closingDate: '2026-10-24',
          closedAt: null,
          closedByCatchup: false,
          needsReview: false,
          hasActivityOrBalance: true,
        }),
      ).toBe('PENDING_CLOSE');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-25',
          closingDate: '2026-10-24',
          closedAt: '2026-10-25T10:00:00Z',
          closedByCatchup: false,
          needsReview: false,
          hasActivityOrBalance: true,
        }),
      ).toBe('CLOSED');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-25',
          closingDate: '2026-10-24',
          closedAt: '2026-10-25T10:00:00Z',
          closedByCatchup: true,
          needsReview: false,
          hasActivityOrBalance: true,
        }),
      ).toBe('CLOSED_BY_CATCHUP');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-10-25',
          closingDate: '2026-10-24',
          closedAt: '2026-10-25T10:00:00Z',
          closedByCatchup: false,
          needsReview: true,
          hasActivityOrBalance: true,
        }),
      ).toBe('NEEDS_REVIEW');
    });
  });

  describe('computeCreditCardStatementChain (8-line equation & Payment vs Refund separation)', () => {
    it('strictly separates Payments (reduces financedBalance) from Refunds (reduces net purchases), handles inclusive closing boundary and credit balance', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-09-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-20',
        persistedStatements: [],
      });

      const ledgerMovements: RawCardLedgerMovement[] = [
        // September cycle (<= 2026-09-24): purchase on exact closingDate
        {
          id: 'tx-1',
          transactionId: 'tx-1',
          kind: 'PURCHASE',
          date: '2026-09-24',
          description: 'Supermercado cierre exacto',
          counterpartAccountId: 'exp-1',
          counterpartAccountName: 'Supermercado',
          amount: 1000000,
          touchesCash: false,
        },
        // October cycle (2026-09-25 .. 2026-10-24): partial payment + refund + purchase
        {
          id: 'tx-2',
          transactionId: 'tx-2',
          kind: 'PAYMENT',
          date: '2026-10-05',
          description: 'Pago parcial banco',
          counterpartAccountId: 'bank-1',
          counterpartAccountName: 'Banco Itaú',
          amount: -600000,
          touchesCash: true,
        },
        {
          id: 'tx-3',
          transactionId: 'tx-3',
          kind: 'REFUND',
          date: '2026-10-12',
          description: 'Reintegro promo super',
          counterpartAccountId: 'exp-1',
          counterpartAccountName: 'Supermercado',
          amount: -100000,
          touchesCash: false,
        },
        {
          id: 'tx-4',
          transactionId: 'tx-4',
          kind: 'PURCHASE',
          date: '2026-10-15',
          description: 'Farmacia',
          counterpartAccountId: 'exp-2',
          counterpartAccountName: 'Farmacia',
          amount: 250000,
          touchesCash: false,
        },
      ];

      const installmentPlans: RawCardInstallmentPlan[] = [
        {
          id: 'plan-1',
          purchaseTransactionId: 'tx-plan-1',
          description: 'Notebook',
          categoryAccountId: 'exp-3',
          categoryAccountName: 'Tecnología',
          interestExpenseAccountId: 'exp-int',
          interestExpenseAccountName: 'Intereses',
          purchaseDate: '2026-10-01',
          totalCapital: 3000000,
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: true,
          isPreexisting: false,
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          canUndoTermination: false,
          createdAt: '2026-10-01T00:00:00Z',
          installments: [
            {
              id: 'i-1',
              installmentNumber: 1,
              targetStatementPeriod: '2026-10',
              principalAmount: 1000000,
              interestAmount: 50000,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i-2',
              installmentNumber: 2,
              targetStatementPeriod: '2026-11',
              principalAmount: 1000000,
              interestAmount: 50000,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i-3',
              installmentNumber: 3,
              targetStatementPeriod: '2026-12',
              principalAmount: 1000000,
              interestAmount: 50000,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
          ],
        },
      ];

      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements,
        installmentPlans,
        todayIso: '2026-10-20',
        decimalPlaces: 0,
      });

      const sep = cycleMap.get('2026-09')!;
      expect(sep.totalStatement).toBe(1000000);
      expect(sep.derivedStatus).toBe('PENDING_CLOSE');

      const oct = cycleMap.get('2026-10')!;
      expect(oct.previousClosingBalance).toBe(1000000);
      expect(oct.paymentsRealized).toBe(-600000);
      // Refund MUST NOT reduce financedBalance!
      expect(oct.financedBalance).toBe(400000);
      expect(oct.purchasesAndInstallmentsGross).toBe(1250000); // 250k + 1M installment 1
      expect(oct.refundsAndCredits).toBe(-100000);
      expect(oct.netPurchasesAndInstallments).toBe(1150000);
      expect(oct.financialCharges).toBe(50000);
      expect(oct.unpostedInstallmentInterest).toBe(50000);
      expect(oct.totalStatement).toBe(1600000); // 400k + 1.15M + 50k
      expect(oct.futureInstallments).toBe(2000000);
      expect(oct.totalDebt).toBe(3600000);
      expect(oct.forecastPayable).toBe(1600000);
    });

    it('truncates negative credit balance (saldo a favor) forecastPayable to 0', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-10-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-15',
        persistedStatements: [],
      });

      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [
          {
            id: 'tx-pay',
            transactionId: 'tx-pay',
            kind: 'PAYMENT',
            date: '2026-10-05',
            description: 'Sobrepago',
            counterpartAccountId: 'bank-1',
            counterpartAccountName: 'Banco',
            amount: -500000,
            touchesCash: true,
          },
        ],
        installmentPlans: [],
        todayIso: '2026-10-15',
        decimalPlaces: 0,
      });

      const oct = cycleMap.get('2026-10')!;
      expect(oct.totalStatement).toBe(-500000);
      expect(oct.forecastPayable).toBe(0);
    });
  });

  describe('extractLedgerMovementsForCard & distributeInstallmentPrincipals', () => {
    it('distributes rounding remainder to the final installment', () => {
      expect(distributeInstallmentPrincipals(1000, 3, 0)).toEqual([333, 333, 334]);
      expect(distributeInstallmentPrincipals(100, 3, 2)).toEqual([33.33, 33.33, 33.34]);
    });

    it('classifies PAYMENT vs REFUND vs PURCHASE strictly by counterpart isCashOrBank', () => {
      const transactions: CardLedgerTransactionInput[] = [
        {
          id: 'tx-pay',
          accountingDate: '2026-10-05',
          description: 'Pago',
          entries: [
            { accountId: 'cc-liab', entryType: 'DEBIT', amount: 100 },
            {
              accountId: 'bank-1',
              entryType: 'CREDIT',
              amount: 100,
              account: { isCashOrBank: true, name: 'Banco' },
            },
          ],
        },
        {
          id: 'tx-ref',
          accountingDate: '2026-10-06',
          description: 'Reintegro',
          entries: [
            { accountId: 'cc-liab', entryType: 'DEBIT', amount: 40 },
            {
              accountId: 'exp-1',
              entryType: 'CREDIT',
              amount: 40,
              account: { isCashOrBank: false, name: 'Super' },
            },
          ],
        },
        {
          id: 'tx-excl',
          accountingDate: '2026-10-07',
          description: 'Cuotas plan',
          entries: [
            { accountId: 'cc-liab', entryType: 'CREDIT', amount: 500 },
            {
              accountId: 'exp-1',
              entryType: 'DEBIT',
              amount: 500,
              account: { isCashOrBank: false, name: 'Super' },
            },
          ],
        },
      ];

      const result = extractLedgerMovementsForCard({
        liabilityAccountId: 'cc-liab',
        openingTransactionId: null,
        excludedTransactionIds: new Set(['tx-excl']),
        transactions,
        decimalPlaces: 2,
      });

      expect(result).toHaveLength(2);
      expect(result[0].kind).toBe('PAYMENT');
      expect(result[0].touchesCash).toBe(true);
      expect(result[0].amount).toBe(-100);

      expect(result[1].kind).toBe('REFUND');
      expect(result[1].touchesCash).toBe(false);
      expect(result[1].amount).toBe(-40);
    });
  });

  describe('computeCreditCardsPortfolioKpis', () => {
    it('converts multi-currency active cards to base currency and counts total PENDING_CLOSE statements', () => {
      const dummyStatement = {
        id: null,
        period: '2026-10',
        label: 'Octubre 2026',
        closingDate: '2026-10-24',
        dueDate: '2026-11-10',
        nextClosingDate: null,
        nextDueDate: null,
        minimumPayment: null,
        closedAt: null,
        closedByCatchup: false,
        needsReview: false,
        lastClosedTotal: null,
        derivedStatus: 'PENDING_CLOSE' as const,
        previousClosingBalance: 0,
        paymentsRealized: 0,
        financedBalance: 0,
        purchasesAndInstallmentsGross: 0,
        refundsAndCredits: 0,
        netPurchasesAndInstallments: 0,
        financialCharges: 0,
        balanceAdjustment: 0,
        totalStatement: 100,
        futureInstallments: 0,
        totalDebt: 100,
        forecastPayable: 100,
        unpostedInstallmentInterest: 0,
        deferredMovedOutAmount: 0,
        closingCharges: [],
        closingChargesTransactionId: null,
        balanceAdjustmentTransactionId: null,
        balanceAdjustmentMeta: null,
        movementsCount: 1,
      };

      const cards: CreditCardListItemDto[] = [
        {
          id: 'c-1',
          name: 'Visa PYG',
          currencyId: 'pyg',
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          rateToBase: 1,
          liabilityAccountId: 'acc-1',
          liabilityAccountName: 'Visa PYG',
          defaultClosingDay: 24,
          defaultDueDay: 10,
          creditLimit: 5000000,
          openingDate: '2026-09-01',
          openingTransactionId: null,
          status: 'ACTIVE',
          activePeriod: '2026-10',
          activeStatement: { ...dummyStatement, totalStatement: 1000000, forecastPayable: 1000000 },
          pendingCloseCount: 2,
          pendingClosePeriods: ['2026-09', '2026-10'],
          needsReviewCount: 0,
          totalDebt: 1000000,
          totalDebtBase: 1000000,
          availableCredit: 4000000,
          availableCreditBase: 4000000,
          utilizationPct: 20,
          futureInstallments: 0,
          futureInstallmentsBase: 0,
          activeInstallmentPlansCount: 0,
          canArchive: false,
          archiveBlockReason: 'debt',
          canDelete: false,
          deleteBlockReason: 'tx',
          createdAt: '2026-09-01T00:00:00Z',
        },
        {
          id: 'c-2',
          name: 'Visa USD',
          currencyId: 'usd',
          currencyCode: 'USD',
          currencySymbol: 'u$s',
          decimalPlaces: 2,
          rateToBase: 7500,
          liabilityAccountId: 'acc-2',
          liabilityAccountName: 'Visa USD',
          defaultClosingDay: 20,
          defaultDueDay: 5,
          creditLimit: 1000,
          openingDate: '2026-10-01',
          openingTransactionId: null,
          status: 'ACTIVE',
          activePeriod: '2026-10',
          activeStatement: {
            ...dummyStatement,
            dueDate: '2026-11-05',
            totalStatement: 200,
            forecastPayable: 200,
          },
          pendingCloseCount: 1,
          pendingClosePeriods: ['2026-10'],
          needsReviewCount: 0,
          totalDebt: 200,
          totalDebtBase: 1500000,
          availableCredit: 800,
          availableCreditBase: 6000000,
          utilizationPct: 20,
          futureInstallments: 0,
          futureInstallmentsBase: 0,
          activeInstallmentPlansCount: 0,
          canArchive: false,
          archiveBlockReason: 'debt',
          canDelete: false,
          deleteBlockReason: 'tx',
          createdAt: '2026-10-01T00:00:00Z',
        },
      ];

      const kpis = computeCreditCardsPortfolioKpis(cards, 1, '2026-10-26');
      expect(kpis.totalDebtBase).toBe(2500000);
      expect(kpis.totalCreditLimitBase).toBe(12500000);
      expect(kpis.totalAvailableCreditBase).toBe(10000000);
      expect(kpis.utilizationPct).toBe(20);
      expect(kpis.totalPendingCloseCount).toBe(3);
      expect(kpis.archivedCardsCount).toBe(1);
      expect(kpis.nextDue?.creditCardId).toBe('c-2');
      expect(kpis.nextDue?.dueDate).toBe('2026-11-05');
    });
  });

  describe('Sub-Spec 02: Cycle Overrides & Installment Plan Termination Golden Invariants', () => {
    it('moves boundary PURCHASE, REFUND and PAYMENT to next cycle via cycleOverrides without altering tx date', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-09-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-11-15',
        persistedStatements: [],
      });

      const ledgerMovements: RawCardLedgerMovement[] = [
        {
          id: 'tx-sep-purchase',
          transactionId: 'tx-sep-purchase',
          kind: 'PURCHASE',
          date: '2026-09-24',
          description: 'Compra borde 24/09',
          counterpartAccountId: 'exp-1',
          counterpartAccountName: 'Gastos',
          amount: 500000,
          touchesCash: false,
        },
        {
          id: 'tx-sep-pay',
          transactionId: 'tx-sep-pay',
          kind: 'PAYMENT',
          date: '2026-09-24',
          description: 'Pago borde 24/09',
          counterpartAccountId: 'bank-1',
          counterpartAccountName: 'Banco',
          amount: -200000,
          touchesCash: true,
        },
      ];

      const cycleOverrides = new Map<string, string>([
        ['tx-sep-purchase', '2026-10'],
        ['tx-sep-pay', '2026-10'],
      ]);

      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements,
        installmentPlans: [],
        cycleOverrides,
        todayIso: '2026-11-15',
        decimalPlaces: 0,
      });

      const sep = cycleMap.get('2026-09')!;
      expect(sep.totalStatement).toBe(0);
      expect(sep.deferredMovedOutAmount).toBe(300000);

      const oct = cycleMap.get('2026-10')!;
      expect(oct.purchasesAndInstallmentsGross).toBe(500000);
      expect(oct.paymentsRealized).toBe(-200000);
      expect(oct.totalStatement).toBe(300000);
      expect(oct.movements.every((m) => m.isOverridden && m.date === '2026-09-24')).toBe(true);
    });

    it('preserves Golden Invariant on DECAYED plan (accelerated capital + optional fee)', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-09-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-20',
        persistedStatements: [],
      });

      // Original purchase 1,200,000 + decay fee 35,000 => Ledger balance = 1,235,000
      const plans: RawCardInstallmentPlan[] = [
        {
          id: 'plan-decay',
          purchaseTransactionId: 'tx-orig',
          description: 'Celular',
          categoryAccountId: 'exp-1',
          categoryAccountName: 'Tech',
          interestExpenseAccountId: 'exp-int',
          interestExpenseAccountName: 'Intereses',
          purchaseDate: '2026-09-10',
          totalCapital: 1200000,
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: true,
          isPreexisting: false,
          status: 'DECAYED',
          terminatedAtDate: '2026-10-05',
          terminatedStatementPeriod: '2026-10',
          acceleratedCapitalAmount: 400000,
          refundedBilledCapital: null,
          decayFeeTransactionId: 'tx-fee',
          decayFeeAmount: 35000,
          decayFeeAccountId: 'exp-int',
          decayFeeAccountName: 'Intereses',
          refundTransactionId: null,
          canUndoTermination: true,
          createdAt: '2026-09-10T00:00:00Z',
          installments: [
            {
              id: 'i1',
              installmentNumber: 1,
              targetStatementPeriod: '2026-09',
              principalAmount: 400000,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i2',
              installmentNumber: 2,
              targetStatementPeriod: '2026-10',
              principalAmount: 400000,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i3',
              installmentNumber: 3,
              targetStatementPeriod: '2026-11',
              principalAmount: 400000,
              interestAmount: 25000,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'ACCELERATED',
            },
          ],
        },
      ];

      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [],
        installmentPlans: plans,
        todayIso: '2026-10-20',
        decimalPlaces: 0,
      });

      const oct = cycleMap.get('2026-10')!;
      expect(oct.futureInstallments).toBe(0);
      // Sep 400k + Oct (400k inst2 + 400k accelerated + 35k decay fee) = 1,235,000 exact Ledger match!
      expect(oct.totalStatement).toBe(1235000);
      expect(oct.totalDebt).toBe(1235000);
    });

    it('preserves Golden Invariant on REFUNDED plan (partially billed vs 0-billed grace)', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-09-01',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-20',
        persistedStatements: [],
      });

      // Partially billed: 1,200,000 across 3 installments (Sep 400k, Oct 400k, Nov 400k); refunded in Oct => billedCapital = 800k
      const partialRefundPlan: RawCardInstallmentPlan = {
        id: 'plan-ref-partial',
        purchaseTransactionId: 'tx-p1',
        description: 'TV',
        categoryAccountId: 'exp-1',
        categoryAccountName: 'Hogar',
        interestExpenseAccountId: null,
        interestExpenseAccountName: null,
        purchaseDate: '2026-09-05',
        totalCapital: 1200000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        withInterest: false,
        isPreexisting: false,
        status: 'REFUNDED',
        terminatedAtDate: '2026-10-10',
        terminatedStatementPeriod: '2026-10',
        acceleratedCapitalAmount: null,
        refundedBilledCapital: 800000,
        decayFeeTransactionId: null,
        refundTransactionId: 'tx-refund',
        canUndoTermination: true,
        createdAt: '2026-09-05T00:00:00Z',
        installments: [
          {
            id: 'r1',
            installmentNumber: 1,
            targetStatementPeriod: '2026-09',
            principalAmount: 400000,
            interestAmount: 0,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          },
          {
            id: 'r2',
            installmentNumber: 2,
            targetStatementPeriod: '2026-10',
            principalAmount: 400000,
            interestAmount: 0,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          },
          {
            id: 'r3',
            installmentNumber: 3,
            targetStatementPeriod: '2026-11',
            principalAmount: 400000,
            interestAmount: 0,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'CANCELLED',
          },
        ],
      };

      const { cycleMap: mapPartial } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [],
        installmentPlans: [partialRefundPlan],
        todayIso: '2026-10-20',
        decimalPlaces: 0,
      });

      const octPartial = mapPartial.get('2026-10')!;
      // Credits only billedCapital (-800k) to Reintegros (NEVER Pagos), totalDebt net = 0!
      expect(octPartial.paymentsRealized).toBe(0);
      expect(octPartial.refundsAndCredits).toBe(-800000);
      expect(octPartial.totalStatement).toBe(0);
      expect(octPartial.futureInstallments).toBe(0);
      expect(octPartial.totalDebt).toBe(0);

      // 0-billed grace: first installment in 2026-11, refunded in 2026-10 => refundedBilledCapital = 0
      const graceRefundPlan: RawCardInstallmentPlan = {
        ...partialRefundPlan,
        id: 'plan-ref-grace',
        refundedBilledCapital: 0,
        installments: [
          {
            id: 'g1',
            installmentNumber: 1,
            targetStatementPeriod: '2026-11',
            principalAmount: 600000,
            interestAmount: 0,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'CANCELLED',
          },
          {
            id: 'g2',
            installmentNumber: 2,
            targetStatementPeriod: '2026-12',
            principalAmount: 600000,
            interestAmount: 0,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'CANCELLED',
          },
        ],
      };

      const { cycleMap: mapGrace } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [],
        installmentPlans: [graceRefundPlan],
        todayIso: '2026-10-20',
        decimalPlaces: 0,
      });
      const octGrace = mapGrace.get('2026-10')!;
      expect(octGrace.refundsAndCredits).toBe(0);
      expect(octGrace.totalDebt).toBe(0);
    });
  });

  describe('Sub-Spec 03: computeCreditCardPaymentPlan (12M, Totalero, Anti-Double-Count & Cap)', () => {
    const makeBaseCycle = (overrides: Record<string, any>) => ({
      id: null,
      period: '2026-09',
      label: 'Septiembre 2026',
      closingDate: '2026-09-24',
      dueDate: '2026-10-10',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closedAt: null,
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: null,
      derivedStatus: 'PENDING_CLOSE' as const,
      previousClosingBalance: 0,
      paymentsRealized: 0,
      financedBalance: 0,
      purchasesAndInstallmentsGross: 0,
      refundsAndCredits: 0,
      netPurchasesAndInstallments: 0,
      financialCharges: 0,
      balanceAdjustment: 0,
      totalStatement: 0,
      futureInstallments: 0,
      totalDebt: 0,
      forecastPayable: 0,
      unpostedInstallmentInterest: 0,
      deferredMovedOutAmount: 0,
      closingCharges: [],
      closingChargesTransactionId: null,
      balanceAdjustmentTransactionId: null,
      balanceAdjustmentMeta: null,
      movementsCount: 0,
      ...overrides,
    });

    it('defaults to 100% Totalero across 12 months with zero invented revolving interest and supports partial financing', () => {
      const cycles = [
        makeBaseCycle({
          period: '2026-09',
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          minimumPayment: 300000,
          totalStatement: 1000000,
          forecastPayable: 1000000,
        }),
        makeBaseCycle({
          period: '2026-10',
          label: 'Octubre 2026',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
          derivedStatus: 'OPEN' as const,
          netPurchasesAndInstallments: 200000,
          totalStatement: 1200000,
        }),
      ];

      // Totalero default (no persisted plan items)
      const totalero = computeCreditCardPaymentPlan({
        creditCardId: 'c1',
        creditCardName: 'Visa',
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1,
        creditLimit: 5000000,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-05',
        cycles,
        installmentPlans: [],
        cashPayments: [],
        calendarMonthNetPurchases: {},
        persistedPlanItems: [],
      });

      expect(totalero.rows).toHaveLength(12);
      expect(totalero.rows[0].periodStatus).toBe('ACTUAL');
      expect(totalero.rows[0].debtOfMonth).toBe(1000000);
      expect(totalero.rows[0].effectivePayment).toBe(1000000);
      expect(totalero.rows[0].endingFinanced).toBe(0);
      expect(totalero.rows[0].statusLabel).toBe('TOTALERO');
      // M_1 uses only new activity (200k), NOT double-counting M_0!
      expect(totalero.rows[1].periodStatus).toBe('PROYECTADO');
      expect(totalero.rows[1].debtOfMonth).toBe(200000);

      // Partial payment (200k < minimum 300k) + Uso Previsto 6M triggering all 3 soft warnings
      const partial = computeCreditCardPaymentPlan({
        creditCardId: 'c1',
        creditCardName: 'Visa',
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1,
        creditLimit: 5000000,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-05',
        cycles,
        installmentPlans: [],
        cashPayments: [],
        calendarMonthNetPurchases: {},
        persistedPlanItems: [
          { duePeriod: '2026-10', plannedUsage: 6000000, plannedPayment: 200000 },
        ],
        q2BudgetOutflowBaseByPeriod: { '2026-10': 2500000 },
      });

      // Financed = 1M - 200k = 800k (zero invented interest!), carried + 6M usage + 200k Nov baseDue = 7M
      expect(partial.rows[0].endingFinanced).toBe(800000);
      expect(partial.rows[0].projectedTotalBalance).toBe(6800000);
      expect(partial.rows[1].debtOfMonth).toBe(7000000);
      const codes = partial.warnings.map((w) => w.code);
      expect(codes).toContain('EXCEEDS_CREDIT_LIMIT');
      expect(codes).toContain('BELOW_MINIMUM_PAYMENT');
      expect(codes).toContain('USAGE_EXCEEDS_Q2_BUDGET');
    });

    it('enforces ACTUAL anti-double-count (partial, early, overdue unpaid), monthly usage cap & saldo a favor >= 0', () => {
      const cycles = [
        makeBaseCycle({
          period: '2026-09',
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          totalStatement: 1000000,
        }),
        makeBaseCycle({
          period: '2026-10',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
          netPurchasesAndInstallments: 500000,
        }),
      ];

      // 1) Partial payment on Oct 15 (400k), plus early payment on Oct 28 (700k: 600k settles Oct, 100k reduces Nov)
      // Plus plannedUsage = 2M with 530k already spent in Oct => effectivePlannedUsage = 1.47M
      const plan = computeCreditCardPaymentPlan({
        creditCardId: 'c1',
        creditCardName: 'Visa',
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1,
        creditLimit: null,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-29',
        cycles,
        installmentPlans: [],
        cashPayments: [
          { date: '2026-10-15', amount: 400000 },
          { date: '2026-10-28', amount: 700000 },
        ],
        calendarMonthNetPurchases: { '2026-10': 530000 },
        persistedPlanItems: [{ duePeriod: '2026-10', plannedUsage: 2000000, plannedPayment: null }],
      });

      expect(plan.rows[0].paidAfterClosing).toBe(1000000);
      expect(plan.rows[0].forecastOutflowNative).toBe(0);
      expect(plan.rows[0].effectivePlannedUsage).toBe(1470000);
      // Nov debt = 1.47M carried usage + 500k new Oct purchases = 1.97M; minus 100k early paid on Oct 28 => 1.87M outflow!
      expect(plan.rows[1].debtOfMonth).toBe(1970000);
      expect(plan.rows[1].forecastOutflowNative).toBe(1870000);

      // 2) Overdue statement unpaid keeps forecastOutflowNative in ACTUAL month & Saldo a Favor never emits < 0
      const overdueAndCredit = computeCreditCardPaymentPlan({
        creditCardId: 'c1',
        creditCardName: 'Visa',
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1,
        creditLimit: null,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        todayIso: '2026-10-20', // past Oct 10 dueDate
        cycles: [
          makeBaseCycle({
            period: '2026-09',
            closingDate: '2026-09-24',
            dueDate: '2026-10-10',
            totalStatement: -250000, // saldo a favor
          }),
          makeBaseCycle({
            period: '2026-10',
            closingDate: '2026-10-24',
            dueDate: '2026-11-10',
            netPurchasesAndInstallments: 400000,
          }),
        ],
        installmentPlans: [],
        cashPayments: [],
        calendarMonthNetPurchases: {},
        persistedPlanItems: [],
      });
      expect(overdueAndCredit.rows[0].forecastOutflowNative).toBe(0);
      // Credit balance 250k offsets M_1 (400k - 250k = 150k)!
      expect(overdueAndCredit.rows[1].debtOfMonth).toBe(150000);
    });
  });
});
