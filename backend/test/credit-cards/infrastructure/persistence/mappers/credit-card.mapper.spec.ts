import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';
import { CreditCardInstallmentPlanEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card-installment.entity';
import { CreditCardPaymentPlanEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card-payment-plan.entity';
import { CreditCardStatementEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardEntity } from '@/credit-cards/infrastructure/persistence/entities/credit-card.entity';
import { CreditCardMapper } from '@/credit-cards/infrastructure/persistence/mappers/credit-card.mapper';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';
import { JournalEntryEntity } from '@/ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '@/ledger/infrastructure/persistence/entities/transaction.entity';

describe('CreditCardMapper (Persistence -> Domain)', () => {
  it('maps CreditCardStatementEntity with numeric casts and nullable fields', () => {
    const closedAt = new Date('2026-10-25T10:00:00.000Z');
    const entity = Object.assign(new CreditCardStatementEntity(), {
      id: 'st-1',
      creditCardId: 'cc-1',
      statementPeriod: '2026-10',
      closingDate: '2026-10-24',
      dueDate: '2026-11-10',
      nextClosingDate: '2026-11-24',
      nextDueDate: null,
      minimumPayment: '125000.0000' as unknown as number,
      closingChargesJson: [
        { id: 'chg-1', concept: 'Cargo', expenseAccountId: 'exp-1', amount: 5000 },
      ],
      closingChargesTransactionId: 'tx-chg',
      balanceAdjustmentMetaJson: {
        bankTotal: 950000,
        calculatedTotal: 949900,
        delta: 100,
        counterpartType: 'CATEGORY',
        counterpartAccountId: 'exp-1',
      },
      balanceAdjustmentTransactionId: null,
      closedAt,
      closedByCatchup: true,
      needsReview: false,
      lastClosedTotal: '950000.0000' as unknown as number,
    });

    const mapped = CreditCardMapper.statementToDomain(entity);
    expect(mapped).toEqual({
      id: 'st-1',
      creditCardId: 'cc-1',
      statementPeriod: '2026-10',
      closingDate: '2026-10-24',
      dueDate: '2026-11-10',
      nextClosingDate: '2026-11-24',
      nextDueDate: null,
      minimumPayment: 125000,
      closingChargesJson: [
        { id: 'chg-1', concept: 'Cargo', expenseAccountId: 'exp-1', amount: 5000 },
      ],
      closingChargesTransactionId: 'tx-chg',
      balanceAdjustmentMetaJson: {
        bankTotal: 950000,
        calculatedTotal: 949900,
        delta: 100,
        counterpartType: 'CATEGORY',
        counterpartAccountId: 'exp-1',
      },
      balanceAdjustmentTransactionId: null,
      closedAt,
      closedByCatchup: true,
      needsReview: false,
      lastClosedTotal: 950000,
    });

    const minimal = Object.assign(new CreditCardStatementEntity(), {
      id: 'st-2',
      creditCardId: 'cc-1',
      statementPeriod: '2026-11',
      closingDate: '2026-11-24',
      dueDate: '2026-12-10',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: undefined,
      closingChargesTransactionId: undefined,
      balanceAdjustmentMetaJson: undefined,
      balanceAdjustmentTransactionId: undefined,
      closedAt: undefined,
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: null,
    });
    const mappedMinimal = CreditCardMapper.statementToDomain(minimal);
    expect(mappedMinimal.minimumPayment).toBeNull();
    expect(mappedMinimal.lastClosedTotal).toBeNull();
    expect(mappedMinimal.closingChargesJson).toEqual([]);
    expect(mappedMinimal.closedAt).toBeNull();
  });

  it('maps CreditCardInstallmentEntity and CreditCardInstallmentPlanEntity', () => {
    const instEntity = Object.assign(new CreditCardInstallmentEntity(), {
      id: 'inst-1',
      planId: 'plan-1',
      installmentNumber: '1' as unknown as number,
      targetStatementPeriod: '2026-10',
      principalAmount: '250000.0000' as unknown as number,
      interestAmount: '15000.0000' as unknown as number,
      interestTransactionId: 'tx-int',
      absorbedByCatchup: true,
      status: 'SCHEDULED',
    });

    expect(CreditCardMapper.installmentToDomain(instEntity)).toEqual({
      id: 'inst-1',
      planId: 'plan-1',
      installmentNumber: 1,
      targetStatementPeriod: '2026-10',
      principalAmount: 250000,
      interestAmount: 15000,
      interestTransactionId: 'tx-int',
      absorbedByCatchup: true,
      status: 'SCHEDULED',
    });

    const planEntity = Object.assign(new CreditCardInstallmentPlanEntity(), {
      id: 'plan-1',
      creditCardId: 'cc-1',
      purchaseTransactionId: 'tx-p',
      description: 'TV 4K',
      categoryAccountId: 'exp-1',
      categoryAccount: Object.assign(new AccountEntity(), { name: 'Hogar' }),
      interestExpenseAccountId: 'exp-int',
      interestExpenseAccount: Object.assign(new AccountEntity(), { name: 'Intereses' }),
      purchaseDate: '2026-10-01',
      totalCapital: '500000.0000' as unknown as number,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      withInterest: true,
      isPreexisting: false,
      status: 'DECAYED',
      terminatedAtDate: '2026-10-15',
      terminatedStatementPeriod: '2026-10',
      acceleratedCapitalAmount: '250000.0000' as unknown as number,
      refundedBilledCapital: null,
      decayFeeTransactionId: 'tx-fee',
      refundTransactionId: null,
      terminationSnapshotJson: {
        affectedInstallments: [{ id: 'inst-2', installmentNumber: 2, previousStatus: 'SCHEDULED' }],
      },
      installments: [instEntity],
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
    });

    const mappedPlan = CreditCardMapper.planToDomain(planEntity);
    expect(mappedPlan.categoryAccountName).toBe('Hogar');
    expect(mappedPlan.interestExpenseAccountName).toBe('Intereses');
    expect(mappedPlan.totalCapital).toBe(500000);
    expect(mappedPlan.acceleratedCapitalAmount).toBe(250000);
    expect(mappedPlan.refundedBilledCapital).toBeNull();
    expect(mappedPlan.installments).toHaveLength(1);
  });

  it('maps override, payment plan item, full CreditCardEntity, and TransactionEntity input', () => {
    const ovEntity = Object.assign(new CreditCardTransactionCycleOverrideEntity(), {
      id: 'ov-1',
      creditCardId: 'cc-1',
      transactionId: 'tx-1',
      targetStatementPeriod: '2026-11',
      createdAt: new Date('2026-10-15T00:00:00.000Z'),
    });
    expect(CreditCardMapper.overrideToDomain(ovEntity)).toEqual({
      id: 'ov-1',
      creditCardId: 'cc-1',
      transactionId: 'tx-1',
      targetStatementPeriod: '2026-11',
      createdAt: ovEntity.createdAt,
    });

    const ppEntity = Object.assign(new CreditCardPaymentPlanEntity(), {
      id: 'pp-1',
      creditCardId: 'cc-1',
      duePeriod: '2026-11',
      plannedUsage: '100000.0000' as unknown as number,
      plannedPayment: null,
      updatedAt: new Date('2026-10-15T00:00:00.000Z'),
    });
    expect(CreditCardMapper.paymentPlanItemToDomain(ppEntity)).toEqual({
      id: 'pp-1',
      creditCardId: 'cc-1',
      duePeriod: '2026-11',
      plannedUsage: 100000,
      plannedPayment: null,
      updatedAt: ppEntity.updatedAt,
    });

    const cardEntity = Object.assign(new CreditCardEntity(), {
      id: 'cc-1',
      userId: 'user-1',
      name: 'Visa Gold',
      currencyId: 'usd',
      liabilityAccountId: 'liab-1',
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: '5000.0000' as unknown as number,
      openingDate: '2026-09-01',
      openingTransactionId: 'tx-open',
      status: 'ACTIVE',
      currency: Object.assign(new CurrencyEntity(), {
        id: 'usd',
        code: 'USD',
        symbol: '$',
        decimalPlaces: 2,
        rateToBase: '7500.0000' as unknown as number,
      }),
      liabilityAccount: Object.assign(new AccountEntity(), {
        id: 'liab-1',
        name: 'Visa Gold',
        status: 'ACTIVE',
      }),
      statements: [],
      installmentPlans: [],
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
      updatedAt: new Date('2026-09-01T00:00:00.000Z'),
    });

    const domainCard = CreditCardMapper.toDomain(cardEntity);
    expect(domainCard.creditLimit).toBe(5000);
    expect(domainCard.currency?.rateToBase).toBe(7500);
    expect(domainCard.liabilityAccount?.name).toBe('Visa Gold');
    expect(domainCard.statements).toEqual([]);
    expect(domainCard.installmentPlans).toEqual([]);

    const txEntity = Object.assign(new TransactionEntity(), {
      id: 'tx-1',
      userId: 'user-1',
      accountingDate: '2026-10-15',
      description: 'Compra',
      originModule: 'MANUAL',
      entries: [
        Object.assign(new JournalEntryEntity(), {
          accountId: 'liab-1',
          entryType: 'CREDIT',
          amount: '150.0000' as unknown as number,
          account: Object.assign(new AccountEntity(), { name: 'Visa Gold', isCashOrBank: false }),
        }),
        Object.assign(new JournalEntryEntity(), {
          accountId: 'exp-1',
          entryType: 'DEBIT',
          amount: 150,
          account: null,
        }),
      ],
    });
    const txInput = CreditCardMapper.transactionToInput(txEntity);
    expect(txInput.originEntityId).toBeNull();
    expect(txInput.entries).toEqual([
      {
        accountId: 'liab-1',
        entryType: 'CREDIT',
        amount: 150,
        account: { name: 'Visa Gold', isCashOrBank: false, systemRole: null },
      },
      {
        accountId: 'exp-1',
        entryType: 'DEBIT',
        amount: 150,
        account: null,
      },
    ]);
  });
});
