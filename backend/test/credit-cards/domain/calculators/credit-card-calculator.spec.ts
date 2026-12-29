import {
  AccountType,
  buildCreditCardCycleWindows,
  buildCreditCardDeleteBlockReason,
  buildCreditCardInstallmentSchedule,
  clampDayToMonth,
  computeCreditCardNextPaymentDue,
  computeCreditCardPaymentPlan,
  computeCreditCardStatementChain,
  computeCreditCardsPortfolioKpis,
  computeCycleDatesForPeriod,
  CreditCardListItemDto,
  deriveCreditCardStatementStatus,
  getAccountCapabilities,
  RawCardInstallmentPlan,
  RawCardLedgerMovement,
  recalculateCreditCardPaymentPlanPreview,
  resolveCreditCardOnboardingSchedule,
} from '@sistema-contable/shared';
import {
  distributeInstallmentPrincipals,
  extractLedgerMovementsForCard,
} from '@/credit-cards/domain/calculators/credit-card-calculator';
import { CardLedgerTransactionInput } from '@/credit-cards/domain/models/credit-card.model';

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
      // Invariant 2.8: totalDebt excludes unposted estimated A1 interest (50k)
      expect(oct.totalDebt).toBe(3550000);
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

  describe('Spec 03B Sub-Spec 01: resolveCreditCardOnboardingSchedule & computeCreditCardNextPaymentDue', () => {
    it.each([
      {
        name: '1. Reported case (Dec 19, closing Jan 18, due Jan 6, debt 1.5M)',
        todayIso: '2026-12-19',
        nextClosingDate: '2027-01-18',
        nextDueDate: '2027-01-06',
        openingBalance: 1500000,
        expectedPeriod: '2026-12',
        expectedDue: '2027-01-06',
        expectedClosed: true,
        expectedOpenDates: false,
        expectedOpenPeriod: '2027-01',
        expectedOverride: true,
      },
      {
        name: '2. Start of month before due (Dec 3, closing Dec 24, due Dec 10, debt 1.5M)',
        todayIso: '2026-12-03',
        nextClosingDate: '2026-12-24',
        nextDueDate: '2026-12-10',
        openingBalance: 1500000,
        expectedPeriod: '2026-11',
        expectedDue: '2026-12-10',
        expectedClosed: true,
        expectedOpenDates: false,
        expectedOpenPeriod: '2026-12',
        expectedOverride: true,
      },
      {
        name: '3. Not closed yet (Dec 12, closing Dec 18, due Jan 6, debt 1.5M)',
        todayIso: '2026-12-12',
        nextClosingDate: '2026-12-18',
        nextDueDate: '2027-01-06',
        openingBalance: 1500000,
        expectedPeriod: '2026-12',
        expectedDue: '2027-01-06',
        expectedClosed: false,
        expectedOpenDates: true,
        expectedOpenPeriod: '2026-12',
        expectedOverride: false,
      },
      {
        name: '4. Paid Dec, only new charges (Dec 19, closing Jan 18, due Feb 6, debt 400k)',
        todayIso: '2026-12-19',
        nextClosingDate: '2027-01-18',
        nextDueDate: '2027-02-06',
        openingBalance: 400000,
        expectedPeriod: '2027-01',
        expectedDue: '2027-02-06',
        expectedClosed: false,
        expectedOpenDates: true,
        expectedOpenPeriod: '2027-01',
        expectedOverride: false,
      },
      {
        name: '5. Same-month closing/due (Dec 10, closing Jan 5, due Dec 20, debt 1M)',
        todayIso: '2026-12-10',
        nextClosingDate: '2027-01-05',
        nextDueDate: '2026-12-20',
        openingBalance: 1000000,
        expectedPeriod: '2026-12',
        expectedDue: '2026-12-20',
        expectedClosed: true,
        expectedOpenDates: false,
        expectedOpenPeriod: '2027-01',
        expectedOverride: true,
      },
      {
        name: '6. User entered past closing date (Dec 19, closing Dec 18, due Jan 6, debt 1.5M)',
        todayIso: '2026-12-19',
        nextClosingDate: '2026-12-18',
        nextDueDate: '2027-01-06',
        openingBalance: 1500000,
        expectedPeriod: '2026-12',
        expectedDue: '2027-01-06',
        expectedClosed: true,
        expectedOpenDates: false,
        expectedOpenPeriod: '2027-01',
        expectedOverride: true,
      },
      {
        name: '7. Zero debt (Dec 19, closing Jan 18, due Jan 6, debt 0)',
        todayIso: '2026-12-19',
        nextClosingDate: '2027-01-18',
        nextDueDate: '2027-01-06',
        openingBalance: 0,
        expectedPeriod: '2027-01',
        expectedDue: '2027-02-06',
        expectedClosed: false,
        expectedOpenDates: true,
        expectedOpenPeriod: '2027-01',
        expectedOverride: false,
      },
    ])('$name', (tc) => {
      const res = resolveCreditCardOnboardingSchedule({
        todayIso: tc.todayIso,
        openingDate: tc.todayIso,
        openingBalance: tc.openingBalance,
        nextClosingDate: tc.nextClosingDate,
        nextDueDate: tc.nextDueDate,
      });

      expect(res.openingStatementPeriod).toBe(tc.expectedPeriod);
      expect(res.openingStatementDueDate).toBe(tc.expectedDue);
      expect(res.shouldPersistClosedOpeningStatement).toBe(tc.expectedClosed);
      expect(res.shouldPersistOpenStatementDates).toBe(tc.expectedOpenDates);
      expect(res.openCyclePeriod).toBe(tc.expectedOpenPeriod);
      expect(res.requiresOpeningCycleOverride).toBe(tc.expectedOverride);
    });

    it('keeps OPENING_BALANCE isOverridden = false even with a cycleOverride', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-12-19',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        todayIso: '2026-12-19',
        persistedStatements: [
          {
            id: 'st-dec',
            statementPeriod: '2026-12',
            closingDate: '2026-12-18',
            dueDate: '2027-01-06',
            nextClosingDate: '2027-01-18',
            nextDueDate: '2027-02-06',
            minimumPayment: null,
            closingCharges: [],
            closingChargesTransactionId: null,
            balanceAdjustmentMeta: null,
            balanceAdjustmentTransactionId: null,
            balanceAdjustmentAmount: 0,
            closedAt: '2026-12-19T12:00:00.000Z',
            closedByCatchup: false,
            needsReview: false,
            lastClosedTotal: 1500000,
          },
        ],
      });

      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [
          {
            id: 'tx-open',
            transactionId: 'open-1',
            kind: 'OPENING_BALANCE',
            date: '2026-12-19',
            description: 'Saldo inicial',
            counterpartAccountId: 'cap',
            counterpartAccountName: 'Capital',
            amount: 1500000,
            touchesCash: false,
          },
        ],
        installmentPlans: [],
        cycleOverrides: new Map([['open-1', '2026-12']]),
        todayIso: '2026-12-19',
        decimalPlaces: 0,
      });

      const dec = cycleMap.get('2026-12')!;
      expect(dec.movements).toHaveLength(1);
      expect(dec.movements[0].isOverridden).toBe(false);
      expect(dec.deferredMovedOutAmount).toBe(0);
    });

    it('prioritizes unpaid closed statement, deducts partial payments, and advances when fully paid', () => {
      const base = {
        id: null,
        closingDate: '2026-12-18',
        dueDate: '2027-01-06',
        nextClosingDate: null,
        nextDueDate: null,
        minimumPayment: 200000,
        closedAt: '2026-12-19T00:00:00.000Z',
        closedByCatchup: false,
        needsReview: false,
        lastClosedTotal: 1500000,
        previousClosingBalance: 0,
        paymentsRealized: 0,
        financedBalance: 0,
        purchasesAndInstallmentsGross: 1500000,
        refundsAndCredits: 0,
        netPurchasesAndInstallments: 1500000,
        financialCharges: 0,
        balanceAdjustment: 0,
        totalStatement: 1500000,
        futureInstallments: 0,
        totalDebt: 1500000,
        forecastPayable: 1500000,
        unpostedInstallmentInterest: 0,
        deferredMovedOutAmount: 0,
        closingCharges: [],
        closingChargesTransactionId: null,
        balanceAdjustmentTransactionId: null,
        balanceAdjustmentMeta: null,
        movementsCount: 1,
      };

      const closedUnpaid = {
        ...base,
        period: '2026-12',
        label: 'Diciembre 2026',
        derivedStatus: 'CLOSED' as const,
      };
      const openUnpaid = {
        ...base,
        period: '2027-01',
        label: 'Enero 2027',
        closingDate: '2027-01-18',
        dueDate: '2027-02-06',
        closedAt: null,
        lastClosedTotal: null,
        derivedStatus: 'OPEN' as const,
        paymentsRealized: 0,
        forecastPayable: 1800000,
      };

      // 1. Unpaid closed statement takes precedence
      const due1 = computeCreditCardNextPaymentDue({
        cycles: [closedUnpaid, openUnpaid],
        todayIso: '2026-12-20',
        decimalPlaces: 0,
        rateToBase: 1,
      });
      expect(due1).toMatchObject({
        period: '2026-12',
        dueDate: '2027-01-06',
        amount: 1500000,
        paidAmount: 0,
        isOverdue: false,
      });

      // 2. Partial payment reduces remainingPrev
      const due2 = computeCreditCardNextPaymentDue({
        cycles: [closedUnpaid, { ...openUnpaid, paymentsRealized: -500000 }],
        todayIso: '2027-01-08',
        decimalPlaces: 0,
        rateToBase: 1,
      });
      expect(due2).toMatchObject({
        period: '2026-12',
        amount: 1000000,
        paidAmount: 500000,
        isOverdue: true,
      });

      // 3. Full payment advances to OPEN cycle (or null if OPEN cycle has 0)
      const due3 = computeCreditCardNextPaymentDue({
        cycles: [
          closedUnpaid,
          { ...openUnpaid, paymentsRealized: -1500000, forecastPayable: 300000 },
        ],
        todayIso: '2027-01-05',
        decimalPlaces: 0,
        rateToBase: 1,
      });
      expect(due3).toMatchObject({
        period: '2027-01',
        dueDate: '2027-02-06',
        amount: 300000,
        paidAmount: 0,
      });

      const due4 = computeCreditCardNextPaymentDue({
        cycles: [closedUnpaid, { ...openUnpaid, paymentsRealized: -1500000, forecastPayable: 0 }],
        todayIso: '2027-01-05',
        decimalPlaces: 0,
        rateToBase: 1,
      });
      expect(due4).toBeNull();
    });
  });

  describe('Spec 03B Sub-Spec 02: buildCreditCardInstallmentSchedule', () => {
    it('builds zero-interest schedules from PMT and from CAPITAL with rounding remainder on last row', () => {
      const fromPmt = buildCreditCardInstallmentSchedule({
        installmentsCount: 3,
        startInstallmentNumber: 4,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'PMT',
        installmentAmount: 500000,
        hasInterest: false,
      });
      expect(fromPmt.totalCapital).toBe(1500000);
      expect(fromPmt.totalInterest).toBe(0);
      expect(fromPmt.rows.map((r) => r.installmentNumber)).toEqual([4, 5, 6]);
      expect(fromPmt.rows.map((r) => r.targetStatementPeriod)).toEqual([
        '2027-01',
        '2027-02',
        '2027-03',
      ]);

      const fromCap = buildCreditCardInstallmentSchedule({
        installmentsCount: 3,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 1000000,
        hasInterest: false,
      });
      expect(fromCap.rows.map((r) => r.principalAmount)).toEqual([333333, 333333, 333334]);
      expect(fromCap.totalCapital).toBe(1000000);
    });

    it('builds direct French schedule (CAPITAL + RATE) with decreasing interest and exact principal sum', () => {
      const res = buildCreditCardInstallmentSchedule({
        installmentsCount: 6,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 3000000,
        hasInterest: true,
        extraKnowledge: 'RATE',
        annualRate: 24,
      });
      expect(res.totalCapital).toBe(3000000);
      expect(res.totalInterest).toBeGreaterThan(0);
      expect(res.rows[0].interestAmount).toBeGreaterThan(res.rows[5].interestAmount);
      expect(res.rows[5].principalAmount).toBeGreaterThan(res.rows[0].principalAmount);
    });

    it('builds inverse French PV schedule (PMT + RATE) and exact implied-rate bisection (CAPITAL + PMT)', () => {
      const inverse = buildCreditCardInstallmentSchedule({
        installmentsCount: 6,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'PMT',
        installmentAmount: 350000,
        hasInterest: true,
        extraKnowledge: 'RATE',
        annualRate: 24,
      });
      expect(inverse.totalCapital).toBeLessThan(2100000);
      expect(inverse.totalCapital + inverse.totalInterest).toBeCloseTo(2100000, -3);

      const bisected = buildCreditCardInstallmentSchedule({
        installmentsCount: 6,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 1960501,
        hasInterest: true,
        extraKnowledge: 'PMT',
        installmentAmount: 350000,
      });
      expect(bisected.totalCapital).toBe(1960501);
      expect(bisected.impliedAnnualRate).toBeGreaterThan(20);
      expect(bisected.impliedAnnualRate).toBeLessThan(28);
    });

    it('handles ONLY_PMT, annualRate <= 0, single installment with interest, and PMT * n <= capital', () => {
      const onlyPmt = buildCreditCardInstallmentSchedule({
        installmentsCount: 4,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'PMT',
        installmentAmount: 250000,
        hasInterest: true,
        extraKnowledge: 'ONLY_PMT',
      });
      expect(onlyPmt.totalCapital).toBe(1000000);
      expect(onlyPmt.totalInterest).toBe(0);
      expect(onlyPmt.impliedAnnualRate).toBeNull();

      const zeroRate = buildCreditCardInstallmentSchedule({
        installmentsCount: 3,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 900000,
        hasInterest: true,
        extraKnowledge: 'RATE',
        annualRate: 0,
      });
      expect(zeroRate.totalInterest).toBe(0);
      expect(zeroRate.rows.map((r) => r.principalAmount)).toEqual([300000, 300000, 300000]);

      const single = buildCreditCardInstallmentSchedule({
        installmentsCount: 1,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 500000,
        hasInterest: true,
        extraKnowledge: 'PMT',
        installmentAmount: 540000,
      });
      expect(single.rows).toHaveLength(1);
      expect(single.rows[0].principalAmount).toBe(500000);
      expect(single.rows[0].interestAmount).toBe(40000);

      const pmtTooLow = buildCreditCardInstallmentSchedule({
        installmentsCount: 3,
        firstStatementPeriod: '2027-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        decimalPlaces: 0,
        baseInput: 'CAPITAL',
        capitalAmount: 900000,
        hasInterest: true,
        extraKnowledge: 'PMT',
        installmentAmount: 200000,
      });
      expect(pmtTooLow.totalInterest).toBe(0);
      expect(pmtTooLow.impliedAnnualRate).toBe(0);
    });
  });

  describe('Spec 03B Sub-Spec 03 / Spec 03C: BALANCE_ADJUSTMENT ledger extraction & cycle chain', () => {
    it('classifies MANUAL against CAPITAL and legacy BALANCE_ADJUSTMENT as BALANCE_ADJUSTMENT kind, exposed as editable MANUAL', () => {
      const txs: CardLedgerTransactionInput[] = [
        {
          id: 'tx-bal-adj-manual',
          accountingDate: '2026-12-19',
          description: '[Tarjeta] Ajuste de saldo · Visa',
          originModule: 'MANUAL',
          originEntityId: null,
          entries: [
            {
              accountId: 'cap',
              entryType: 'DEBIT',
              amount: 150000,
              account: { name: 'Capital', isCashOrBank: false, systemRole: 'CAPITAL' },
            },
            {
              accountId: 'cc-liab',
              entryType: 'CREDIT',
              amount: 150000,
              account: { name: 'Visa', isCashOrBank: false, systemRole: null },
            },
          ],
        },
        {
          id: 'tx-bal-adj-legacy',
          accountingDate: '2026-12-19',
          description: '[Tarjeta] Ajuste legacy · Visa',
          originModule: 'BALANCE_ADJUSTMENT',
          entries: [
            {
              accountId: 'cap',
              entryType: 'DEBIT',
              amount: 50000,
              account: { name: 'Capital', isCashOrBank: false },
            },
            {
              accountId: 'cc-liab',
              entryType: 'CREDIT',
              amount: 50000,
              account: { name: 'Visa', isCashOrBank: false },
            },
          ],
        },
      ];
      const extracted = extractLedgerMovementsForCard({
        liabilityAccountId: 'cc-liab',
        openingTransactionId: null,
        excludedTransactionIds: new Set(),
        transactions: txs,
        decimalPlaces: 0,
      });
      expect(extracted[0]).toMatchObject({
        kind: 'BALANCE_ADJUSTMENT',
        touchesCash: false,
        amount: 150000,
      });
      expect(extracted[1]).toMatchObject({
        kind: 'BALANCE_ADJUSTMENT',
        touchesCash: false,
        amount: 50000,
      });

      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-12-01',
        defaultClosingDay: 18,
        defaultDueDay: 6,
        todayIso: '2026-12-20',
        persistedStatements: [],
      });
      const { cycleMap } = computeCreditCardStatementChain({
        windows,
        ledgerMovements: extracted,
        installmentPlans: [],
        cycleOverrides: new Map([
          ['tx-bal-adj-manual', '2027-01'],
          ['tx-bal-adj-legacy', '2027-01'],
        ]),
        todayIso: '2026-12-20',
        decimalPlaces: 0,
      });
      const jan = cycleMap.get('2027-01')!;
      expect(jan.balanceAdjustment).toBe(200000);
      expect(jan.movements[0]).toMatchObject({
        kind: 'BALANCE_ADJUSTMENT',
        originModule: 'MANUAL',
        isOverridden: false,
        canEditInline: true,
        canDeferToNext: false,
        canRevertDefer: false,
      });
      expect(jan.movements[1]).toMatchObject({
        kind: 'BALANCE_ADJUSTMENT',
        originModule: 'MANUAL',
        isOverridden: false,
        canEditInline: true,
        canDeferToNext: false,
        canRevertDefer: false,
      });
      expect(cycleMap.get('2026-12')!.deferredMovedOutAmount).toBe(0);
    });

    it('extractLedgerMovementsForCard handles opening balance, purchases, unrelated txs and zero-net entries', () => {
      const result = extractLedgerMovementsForCard({
        liabilityAccountId: 'cc-liab',
        openingTransactionId: 'tx-open',
        excludedTransactionIds: new Set(),
        decimalPlaces: 0,
        transactions: [
          {
            id: 'tx-unrelated',
            accountingDate: '2026-12-01',
            description: 'Otro movimiento',
            entries: [{ accountId: 'bank-1', entryType: 'DEBIT', amount: 1000 }],
          },
          {
            id: 'tx-zero',
            accountingDate: '2026-12-02',
            description: 'Neto cero',
            entries: [
              { accountId: 'cc-liab', entryType: 'CREDIT', amount: 500 },
              { accountId: 'cc-liab', entryType: 'DEBIT', amount: 500 },
            ],
          },
          {
            id: 'tx-open',
            accountingDate: '2026-12-01',
            description: 'Saldo inicial',
            entries: [
              { accountId: 'cc-liab', entryType: 'CREDIT', amount: 250000 },
              { accountId: 'eq-1', entryType: 'DEBIT', amount: 250000 },
            ],
          },
          {
            id: 'tx-buy',
            accountingDate: '2026-12-05',
            description: 'Supermercado',
            entries: [
              { accountId: 'cc-liab', entryType: 'CREDIT', amount: 100000 },
              { accountId: 'exp-1', entryType: 'DEBIT', amount: 100000 },
            ],
          },
        ],
      });

      expect(result).toHaveLength(2);
      expect(result[0].kind).toBe('OPENING_BALANCE');
      expect(result[1].kind).toBe('PURCHASE');
    });
  });

  describe('Spec 03C: Advance payments in 12-month payment plan cascade', () => {
    const buildBaseCycle = (
      period: string,
      closingDate: string,
      dueDate: string,
      totalStatement: number,
      netPurchasesAndInstallments = totalStatement,
      minimumPayment: number | null = null,
    ) => ({
      id: `st-${period}`,
      period,
      label: period,
      closingDate,
      dueDate,
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment,
      closedAt: null,
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: null,
      derivedStatus: 'OPEN' as const,
      previousClosingBalance: 0,
      paymentsRealized: 0,
      financedBalance: 0,
      purchasesAndInstallmentsGross: netPurchasesAndInstallments,
      refundsAndCredits: 0,
      netPurchasesAndInstallments,
      financialCharges: 0,
      balanceAdjustment: 0,
      totalStatement,
      futureInstallments: 0,
      totalDebt: totalStatement,
      forecastPayable: totalStatement,
      unpostedInstallmentInterest: 0,
      deferredMovedOutAmount: 0,
      closingCharges: [],
      closingChargesTransactionId: null,
      balanceAdjustmentTransactionId: null,
      balanceAdjustmentMeta: null,
      movementsCount: 0,
    });

    const basePlanInput = (
      overrides: Partial<Parameters<typeof computeCreditCardPaymentPlan>[0]>,
    ) => ({
      creditCardId: 'cc-1',
      creditCardName: 'Visa',
      currencyCode: 'PYG',
      currencySymbol: '₲',
      decimalPlaces: 0,
      rateToBase: 1,
      creditLimit: null,
      defaultClosingDay: 18,
      defaultDueDay: 6,
      todayIso: '2027-01-05',
      monthsCount: 12,
      cycles: [],
      installmentPlans: [],
      cashPayments: [],
      calendarMonthNetPurchases: {},
      persistedPlanItems: [],
      ...overrides,
    });

    it('Scenario 1: full advance in Jan covers Feb debt completely without truncation', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 9001977, 9001977),
          ],
          persistedPlanItems: [
            { duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 9001977 },
            { duePeriod: '2027-02', plannedUsage: 0, plannedPayment: null },
          ],
        }),
      );

      const jan = plan.rows[0];
      const feb = plan.rows[1];
      const mar = plan.rows[2];

      expect(jan.debtOfMonth).toBe(0);
      expect(jan.effectivePayment).toBe(9001977);
      expect(jan.forecastOutflowNative).toBe(9001977);
      expect(jan.endingCreditBalance).toBe(9001977);
      expect(jan.statusLabel).toBe('PREPAID');

      expect(feb.carryCreditIn).toBe(9001977);
      expect(feb.creditApplied).toBe(9001977);
      expect(feb.debtOfMonth).toBe(0);
      expect(feb.forecastOutflowNative).toBe(0);
      expect(feb.endingCreditBalance).toBe(0);
      expect(feb.statusLabel).toBe('TOTALERO');

      expect(mar.debtOfMonth).toBe(0);
      expect(mar.forecastOutflowNative).toBe(0);
      expect(plan.summary.totalPlannedPaymentsNative).toBe(9001977);
      expect(plan.summary.endingCreditBalanceNative).toBe(0);
    });

    it('Scenario 2: partial advance reduces next month payable', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 9001977, 9001977),
          ],
          persistedPlanItems: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 4000000 }],
        }),
      );

      expect(plan.rows[0].forecastOutflowNative).toBe(4000000);
      expect(plan.rows[0].endingCreditBalance).toBe(4000000);
      expect(plan.rows[0].statusLabel).toBe('PREPAID');

      expect(plan.rows[1].creditApplied).toBe(4000000);
      expect(plan.rows[1].debtOfMonth).toBe(5001977);
      expect(plan.rows[1].forecastOutflowNative).toBe(5001977);
      expect(plan.rows[1].statusLabel).toBe('TOTALERO');
    });

    it('Scenario 3: overpayment on a month with debt carries surplus forward', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 2000000, 2000000),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 5000000, 5000000),
          ],
          persistedPlanItems: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 4000000 }],
        }),
      );

      expect(plan.rows[0].forecastOutflowNative).toBe(4000000);
      expect(plan.rows[0].endingCreditBalance).toBe(2000000);
      expect(plan.rows[0].statusLabel).toBe('PREPAID');
      expect(plan.rows[1].debtOfMonth).toBe(3000000);
      expect(plan.rows[1].forecastOutflowNative).toBe(3000000);
    });

    it('Scenario 4: multi-month carry consumes credit across Feb, Mar, Apr', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 3000000, 3000000),
            buildBaseCycle('2027-02', '2027-02-18', '2027-03-06', 3000000, 3000000),
            buildBaseCycle('2027-03', '2027-03-18', '2027-04-06', 3000000, 3000000),
          ],
          persistedPlanItems: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 9000000 }],
        }),
      );

      expect(plan.rows[0].endingCreditBalance).toBe(9000000);
      expect(plan.rows[1].debtOfMonth).toBe(0);
      expect(plan.rows[1].endingCreditBalance).toBe(6000000);
      expect(plan.rows[2].debtOfMonth).toBe(0);
      expect(plan.rows[2].endingCreditBalance).toBe(3000000);
      expect(plan.rows[3].debtOfMonth).toBe(0);
      expect(plan.rows[3].endingCreditBalance).toBe(0);
    });

    it('Scenario 5: M0 real overpayment + higher planned payment avoids double-counting', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 1000000, 1000000),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 1000000, 1000000),
          ],
          cashPayments: [{ date: '2027-01-03', amount: 1200000 }],
          persistedPlanItems: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 1500000 }],
        }),
      );

      expect(plan.rows[0].forecastOutflowNative).toBe(300000);
      expect(plan.rows[0].endingCreditBalance).toBe(500000);
      expect(plan.rows[1].debtOfMonth).toBe(500000);
      expect(plan.rows[1].forecastOutflowNative).toBe(500000);
    });

    it('Scenario 6: permanent surplus over 12 months triggers UNAPPLIED_CREDIT_BALANCE', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0)],
          persistedPlanItems: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 5000000 }],
        }),
      );

      expect(plan.rows[0].forecastOutflowNative).toBe(5000000);
      expect(plan.rows[11].endingCreditBalance).toBe(5000000);
      expect(plan.summary.endingCreditBalanceNative).toBe(5000000);
      expect(plan.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'UNAPPLIED_CREDIT_BALANCE',
            duePeriod: plan.rows[11].duePeriod,
            severity: 'warning',
          }),
        ]),
      );
    });

    it('Scenario 7: advance covering minimumPayment suppresses BELOW_MINIMUM_PAYMENT', () => {
      const plan = computeCreditCardPaymentPlan(
        basePlanInput({
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 1000000, 1000000, 300000),
          ],
          persistedPlanItems: [
            { duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 400000 },
            { duePeriod: '2027-02', plannedUsage: 0, plannedPayment: 0 },
          ],
        }),
      );

      expect(plan.rows[1].creditApplied).toBe(400000);
      expect(plan.rows[1].endingFinanced).toBe(600000);
      expect(plan.rows[1].statusLabel).toBe('FINANCED');
      expect(plan.rows[1].warnings.find((w) => w.code === 'BELOW_MINIMUM_PAYMENT')).toBeUndefined();
    });

    it('recalculateCreditCardPaymentPlanPreview matches computeCreditCardPaymentPlan bit-for-bit', () => {
      const items = [
        { duePeriod: '2027-01', plannedUsage: 500000, plannedPayment: 9001977 },
        { duePeriod: '2027-02', plannedUsage: 200000, plannedPayment: 0 },
      ];
      const base = computeCreditCardPaymentPlan(
        basePlanInput({
          creditLimit: 12000000,
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 9001977, 9001977, 500000),
          ],
          cashPayments: [{ date: '2027-01-03', amount: 100000 }],
          calendarMonthNetPurchases: { '2027-01': 150000 },
          persistedPlanItems: [],
        }),
      );
      const fullWithItems = computeCreditCardPaymentPlan(
        basePlanInput({
          creditLimit: 12000000,
          cycles: [
            buildBaseCycle('2026-12', '2026-12-18', '2027-01-06', 0, 0),
            buildBaseCycle('2027-01', '2027-01-18', '2027-02-06', 9001977, 9001977, 500000),
          ],
          cashPayments: [{ date: '2027-01-03', amount: 100000 }],
          calendarMonthNetPurchases: { '2027-01': 150000 },
          persistedPlanItems: items,
        }),
      );
      const preview = recalculateCreditCardPaymentPlanPreview(base, items);
      expect(preview).toEqual(fullWithItems);
    });
  });

  describe('Spec 03C: buildCreditCardDeleteBlockReason', () => {
    it('returns null when card has no closed statements, interests, plans, or extra movements', () => {
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 0,
        }),
      ).toBeNull();
    });

    it('reports closed statements when hasClosedStatements or postedPlanInterests is true', () => {
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: true,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 2,
          additionalMovementsCount: 3,
        }),
      ).toBe(
        'Tiene extractos cerrados y no se puede eliminar. Puedes archivarla cuando su deuda sea 0.',
      );
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: true,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 0,
        }),
      ).toBe(
        'Tiene extractos cerrados y no se puede eliminar. Puedes archivarla cuando su deuda sea 0.',
      );
    });

    it('formats singular and plural messages accurately', () => {
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 1,
        }),
      ).toBe(
        'Tiene 1 movimiento registrado. Elimínalo primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      );
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 1,
          additionalMovementsCount: 0,
        }),
      ).toBe(
        'Tiene 1 compra en cuotas registrada. Elimínala primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      );
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 2,
          additionalMovementsCount: 3,
        }),
      ).toBe(
        'Tiene 2 compras en cuotas y 3 movimientos registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      );
    });
  });
});
