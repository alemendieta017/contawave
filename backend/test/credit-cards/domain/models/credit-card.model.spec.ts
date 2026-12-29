import { extractLedgerMovementsForCard } from '@/credit-cards/domain/calculators/credit-card-calculator';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
  CreditCardPaymentPlanItem,
  CreditCardStatement,
  CreditCardTransactionCycleOverride,
} from '@/credit-cards/domain/models/credit-card.model';

describe('CreditCard Domain Model Contracts', () => {
  it('models CreditCard, statements, installment plans, cycle overrides, and payment plan items', () => {
    const statement: CreditCardStatement = {
      id: 'st-1',
      creditCardId: 'cc-1',
      statementPeriod: '2026-10',
      closingDate: '2026-10-24',
      dueDate: '2026-11-10',
      nextClosingDate: '2026-11-24',
      nextDueDate: '2026-12-10',
      minimumPayment: 150000,
      closingChargesJson: [
        { id: 'chg-1', concept: 'Seguro', expenseAccountId: 'exp-1', amount: 25000 },
      ],
      closingChargesTransactionId: 'tx-chg',
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: null,
      closedAt: new Date('2026-10-25T10:00:00.000Z'),
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: 1000000,
    };

    const installment: CreditCardInstallment = {
      id: 'inst-1',
      planId: 'plan-1',
      installmentNumber: 1,
      targetStatementPeriod: '2026-10',
      principalAmount: 500000,
      interestAmount: 10000,
      interestTransactionId: null,
      absorbedByCatchup: false,
      status: 'SCHEDULED',
    };

    const plan: CreditCardInstallmentPlan = {
      id: 'plan-1',
      creditCardId: 'cc-1',
      purchaseTransactionId: 'tx-plan',
      description: 'Notebook',
      categoryAccountId: 'exp-tech',
      categoryAccountName: 'Tecnología',
      interestExpenseAccountId: 'exp-int',
      interestExpenseAccountName: 'Intereses',
      purchaseDate: '2026-10-01',
      totalCapital: 1000000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      withInterest: true,
      isPreexisting: false,
      status: 'ACTIVE',
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
      terminationSnapshotJson: null,
      installments: [installment],
    };

    const card: CreditCard = {
      id: 'cc-1',
      userId: 'user-1',
      name: 'Visa Itaú',
      currencyId: 'pyg',
      liabilityAccountId: 'liab-1',
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 5000000,
      openingDate: '2026-09-01',
      openingTransactionId: 'tx-open',
      status: 'ACTIVE',
      currency: { id: 'pyg', code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
      liabilityAccount: { id: 'liab-1', name: 'Visa Itaú', status: 'ACTIVE' },
      statements: [statement],
      installmentPlans: [plan],
    };

    const override: CreditCardTransactionCycleOverride = {
      id: 'ov-1',
      creditCardId: card.id,
      transactionId: 'tx-1',
      targetStatementPeriod: '2026-11',
    };

    const paymentPlanItem: CreditCardPaymentPlanItem = {
      id: 'pp-1',
      creditCardId: card.id,
      duePeriod: '2026-11',
      plannedUsage: 200000,
      plannedPayment: 600000,
    };

    const txInput: CardLedgerTransactionInput = {
      id: 'tx-1',
      accountingDate: '2026-10-12',
      description: 'Compra',
      entries: [
        { accountId: 'liab-1', entryType: 'CREDIT', amount: 120000 },
        {
          accountId: 'exp-1',
          entryType: 'DEBIT',
          amount: 120000,
          account: { name: 'Supermercado', isCashOrBank: false },
        },
      ],
    };

    expect(card.statements).toHaveLength(1);
    expect(override.targetStatementPeriod).toBe('2026-11');
    expect(paymentPlanItem.plannedPayment).toBe(600000);

    const movements = extractLedgerMovementsForCard({
      liabilityAccountId: card.liabilityAccountId,
      openingTransactionId: card.openingTransactionId,
      excludedTransactionIds: new Set(),
      transactions: [txInput],
      decimalPlaces: 0,
    });
    expect(movements).toHaveLength(1);
    expect(movements[0].kind).toBe('PURCHASE');
    expect(movements[0].amount).toBe(120000);
  });
});
