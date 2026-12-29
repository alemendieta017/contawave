import { Account } from '@/accounts/domain/models/account.model';
import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { AdjustStatementUseCase } from '@/credit-cards/application/use-cases/adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreditCardCashFlowAdapter } from '@/credit-cards/application/adapters/credit-card-cash-flow.adapter';
import { buildCreditCardPaymentPlanForCard } from '@/credit-cards/application/helpers/credit-card-payment-plan-builder.helper';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { ToggleArchiveCreditCardUseCase } from '@/credit-cards/application/use-cases/toggle-archive-credit-card.use-case';
import { UpdateCreditCardUseCase } from '@/credit-cards/application/use-cases/update-credit-card.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('UpdateCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('updates card name, creditLimit, closing/due days and renames linked liability account', async () => {
    const h = createInMemoryCardHarness();
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const updateCardUc = new UpdateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );

    const created = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Clásica',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    const updated = await updateCardUc.execute(h.userId, created.card.id, {
      name: 'Visa Gold',
      creditLimit: 5000000,
      defaultClosingDay: 20,
      defaultDueDay: 5,
    });

    expect(updated.card.name).toBe('Visa Gold');
    expect(updated.card.creditLimit).toBe(5000000);
    expect(updated.card.defaultClosingDay).toBe(20);
    expect(updated.card.defaultDueDay).toBe(5);
    expect(h.accounts.get(created.card.liabilityAccountId)?.name).toBe('Visa Gold');
  });

  it('throws EntityNotFoundException when card does not exist', async () => {
    const h = createInMemoryCardHarness();
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const updateCardUc = new UpdateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );

    await expect(
      updateCardUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', {
        name: 'Missing',
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('handles balanceAdjustment (increase/decrease, normal payment CASH_TRANSFER, A1 separation, plannedUsage isolation) and openCycleDates', async () => {
    const h = createInMemoryCardHarness();
    const incomeAccId = '77777777-7777-4777-8777-777777777777';
    h.accounts.set(
      incomeAccId,
      new Account(incomeAccId, h.userId, 'Descuentos', 'INCOME', h.pygId, null, 'ACTIVE', false),
    );
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const updateCardUc = new UpdateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const adjustUc = new AdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const archiveUc = new ToggleArchiveCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.creditCardReadService,
    );
    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const created = await createUc.execute(h.userId, {
      name: 'Visa Itaú',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // 1. Metadata & openCycleDates only -> zero new transactions, canDelete remains true!
    const txCountBefore = h.transactions.size;
    const afterDates = await updateCardUc.execute(h.userId, created.card.id, {
      openCycleDates: { closingDate: '2027-01-20', dueDate: '2027-02-08' },
      balanceAdjustment: {
        targetTotalDebt: 1500000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
      },
    });
    expect(h.transactions.size).toBe(txCountBefore);
    expect(afterDates.card.canDelete).toBe(true);
    expect(afterDates.card.defaultClosingDay).toBe(20);
    expect(afterDates.card.defaultDueDay).toBe(8);
    expect(afterDates.cycles.find((c) => c.period === '2027-01')?.closingDate).toBe('2027-01-20');

    // 2. Reject openCycleDates <= latestClosedClosingDate
    await expect(
      updateCardUc.execute(h.userId, created.card.id, {
        openCycleDates: { closingDate: '2026-12-18', dueDate: '2027-01-06' },
      }),
    ).rejects.toThrow(DomainValidationException);

    // 3. Increase debt with CAPITAL_ADJUSTMENT -> MANUAL transaction (excluded from plannedUsage!)
    const txCountBeforeInc = h.transactions.size;
    const afterInc = await updateCardUc.execute(h.userId, created.card.id, {
      balanceAdjustment: {
        targetTotalDebt: 1700000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
        note: 'Comisión olvidada',
      },
    });
    expect(afterInc.card.totalDebt).toBe(1700000);
    expect(h.transactions.size).toBe(txCountBeforeInc + 1);
    const capAdjTx = Array.from(h.transactions.values()).find(
      (t) => t.description === 'Comisión olvidada',
    );
    expect(capAdjTx).toMatchObject({ originModule: 'MANUAL', originEntityId: null });
    const planSnapshot = await buildCreditCardPaymentPlanForCard(
      h.creditCardRepository,
      h.budgetQuery,
      h.userId,
      created.card.id,
      { referenceDate: '2026-12-20' },
    );
    expect(planSnapshot.rows[0].realCardPurchasesInMonth).toBe(0);

    // 4. Reject CATEGORY with inverted sign
    await expect(
      updateCardUc.execute(h.userId, created.card.id, {
        balanceAdjustment: {
          targetTotalDebt: 1900000, // increase requires EXPENSE
          counterpartType: 'CATEGORY',
          counterpartAccountId: incomeAccId,
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      updateCardUc.execute(h.userId, created.card.id, {
        balanceAdjustment: {
          targetTotalDebt: 1500000, // decrease requires INCOME
          counterpartType: 'CATEGORY',
          counterpartAccountId: h.expAccId,
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // 5. Decrease debt with CASH_TRANSFER ("Pagué desde mi cuenta") -> normal PAYMENT settles 2026-12 (1.5M)
    // and advances nextPaymentDue to open cycle 2027-01 (200k due 2027-02-08), clearing Jan outflow to 0!
    const txIdsBeforePay = new Set(h.transactions.keys());
    const afterPayAdj = await updateCardUc.execute(h.userId, created.card.id, {
      balanceAdjustment: {
        targetTotalDebt: 200000,
        counterpartType: 'CASH_TRANSFER',
        counterpartAccountId: h.bankAccId,
      },
    });
    const cashAdjTx = Array.from(h.transactions.values()).find((t) => !txIdsBeforePay.has(t.id));
    expect(cashAdjTx).toMatchObject({ originModule: 'MANUAL', originEntityId: null });
    expect(afterPayAdj.card.totalDebt).toBe(200000);
    expect(afterPayAdj.card.nextPaymentDue).toMatchObject({
      period: '2027-01',
      dueDate: '2027-02-08',
      amount: 200000,
      derivedStatus: 'OPEN',
    });
    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-20',
    );
    expect(items.find((i) => i.sourceId === `${created.card.id}:2027-01:outflow`)).toBeUndefined();

    // 6. Decrease to negative (saldo a favor) with INCOME category works
    const txIdsBeforeCredit = new Set(h.transactions.keys());
    const afterCredit = await updateCardUc.execute(h.userId, created.card.id, {
      balanceAdjustment: {
        targetTotalDebt: -50000,
        counterpartType: 'CATEGORY',
        counterpartAccountId: incomeAccId,
      },
    });
    const categoryAdjTx = Array.from(h.transactions.values()).find(
      (t) => !txIdsBeforeCredit.has(t.id),
    );
    expect(categoryAdjTx).toMatchObject({ originModule: 'MANUAL', originEntityId: null });
    expect(afterCredit.card.totalDebt).toBe(-50000);

    // 7. Reject explicit adjustmentDate <= latestClosedClosingDate
    await expect(
      updateCardUc.execute(h.userId, created.card.id, {
        balanceAdjustment: {
          targetTotalDebt: 0,
          counterpartType: 'CAPITAL_ADJUSTMENT',
          adjustmentDate: '2026-12-10',
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // 8. A1 interest separation: unposted interest does NOT trigger phantom delta
    await planUc.execute(h.userId, created.card.id, {
      description: 'Compra cuotas',
      purchaseDate: '2026-12-20',
      categoryAccountId: h.expAccId,
      totalCapital: 500000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      firstStatementPeriod: '2027-01',
      withInterest: true,
      interestInputMode: 'PER_INSTALLMENT',
      interestAmountPerInstallment: 25000,
      isPreexisting: false,
      reclassifyFromOpeningBalance: false,
    });
    const txCountBeforeNoop = h.transactions.size;
    await updateCardUc.execute(h.userId, created.card.id, {
      balanceAdjustment: {
        targetTotalDebt: 450000, // -50k + 500k real Ledger debt (unposted 25k A1 excluded!)
        counterpartType: 'CAPITAL_ADJUSTMENT',
      },
    });
    expect(h.transactions.size).toBe(txCountBeforeNoop);

    // 9. Calendar close boundary: moving 2027-01 closingDate to 2026-12-19 (< todayIso 2026-12-20) closes 2027-01
    // so a default-date adjustment on 2026-12-20 lands in open 2027-02 leaving 2027-01 totalStatement unchanged
    const closedJan = await adjustUc.execute(h.userId, created.card.id, '2027-01', {
      closingDate: '2026-12-19',
      dueDate: '2027-02-08',
      closingCharges: [],
    });
    const janTotalBeforeAdj = closedJan.cycles.find((c) => c.period === '2027-01')?.totalStatement;
    const afterSameDayAdj = await updateCardUc.execute(h.userId, created.card.id, {
      balanceAdjustment: {
        targetTotalDebt: 550000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
      },
    });
    expect(afterSameDayAdj.cycles.find((c) => c.period === '2027-01')?.derivedStatus).toBe(
      'CLOSED',
    );
    expect(afterSameDayAdj.cycles.find((c) => c.period === '2027-01')?.totalStatement).toBe(
      janTotalBeforeAdj,
    );
    expect(
      afterSameDayAdj.cycles.find((c) => c.period === '2027-02')?.balanceAdjustment,
    ).toBeGreaterThan(0);
    expect(afterSameDayAdj.card.totalDebt).toBe(550000);

    // 10. Reject balanceAdjustment on archived card
    const cleanCard = await createUc.execute(h.userId, {
      name: 'Archivable',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    await archiveUc.archive(h.userId, cleanCard.card.id);
    await expect(
      updateCardUc.execute(h.userId, cleanCard.card.id, {
        balanceAdjustment: { targetTotalDebt: 10000, counterpartType: 'CAPITAL_ADJUSTMENT' },
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
