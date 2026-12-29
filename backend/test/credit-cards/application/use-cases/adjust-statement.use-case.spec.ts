import { Account } from '@/accounts/domain/models/account.model';
import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { AdjustStatementUseCase } from '@/credit-cards/application/use-cases/adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import {
  AdjustStatementRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('AdjustStatementUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function setup() {
    const h = createInMemoryCardHarness();
    const incomeAccId = '88888888-8888-4888-8888-888888888888';
    h.accounts.set(
      incomeAccId,
      new Account(incomeAccId, h.userId, 'Reintegros', 'INCOME', h.pygId, null, 'ACTIVE', false),
    );
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const createCardUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const createPlanUc = new CreateInstallmentPlanUseCase(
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

    const cardRes = await createCardUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Ajuste',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
        openingDate: '2026-11-01',
      }),
      0,
    );

    return { h, incomeAccId, createPlanUc, adjustUc, cardId: cardRes.card.id };
  }

  it('updates dates, closing charges (positive/negative), and bank balance adjustment, and replaces them cleanly on re-adjust', async () => {
    const { h, incomeAccId, adjustUc, cardId } = await setup();

    const first = await adjustUc.execute(
      h.userId,
      cardId,
      '2026-12',
      AdjustStatementRequestSchema.parse({
        closingDate: '2026-12-22',
        dueDate: '2027-01-08',
        nextClosingDate: '2027-01-24',
        nextDueDate: '2027-02-10',
        minimumPayment: 50000,
        closingCharges: [
          { concept: 'Mantenimiento', expenseAccountId: h.intExpAccId, amount: 45000 },
          { concept: 'Bonificación', expenseAccountId: h.intExpAccId, amount: -5000 },
        ],
        balanceAdjustment: {
          bankTotal: 60000,
          counterpartType: 'CATEGORY',
          counterpartAccountId: h.expAccId,
        },
      }),
      0,
    );

    expect(first.selectedCycle.closingDate).toBe('2026-12-22');
    expect(first.selectedCycle.minimumPayment).toBe(50000);
    expect(first.selectedCycle.totalStatement).toBe(60000);
    expect(first.selectedCycle.balanceAdjustment).toBe(20000);

    // Re-adjust replacing charges and lowering total via income/capital/cash
    const second = await adjustUc.execute(
      h.userId,
      cardId,
      '2026-12',
      AdjustStatementRequestSchema.parse({
        closingDate: '2026-12-22',
        dueDate: '2027-01-08',
        minimumPayment: null,
        closingCharges: [{ concept: 'Seguro', expenseAccountId: h.intExpAccId, amount: 30000 }],
        balanceAdjustment: {
          bankTotal: 20000,
          counterpartType: 'CATEGORY',
          counterpartAccountId: incomeAccId,
        },
      }),
      0,
    );
    expect(second.selectedCycle.totalStatement).toBe(20000);
    expect(second.selectedCycle.balanceAdjustment).toBe(-10000);

    // Clear charges and adjustment completely
    const third = await adjustUc.execute(
      h.userId,
      cardId,
      '2026-12',
      AdjustStatementRequestSchema.parse({
        closingDate: '2026-12-22',
        dueDate: '2027-01-08',
        closingCharges: [],
        balanceAdjustment: null,
      }),
      0,
    );
    expect(third.selectedCycle.totalStatement).toBe(0);
    expect(third.selectedCycle.closingCharges).toHaveLength(0);
  });

  it('materializes due installment interests when advancing closingDate <= todayIso without duplicating already POSTED interests', async () => {
    const { h, createPlanUc, adjustUc, cardId } = await setup();

    // Today is 2026-12-20, default closingDate is 2026-12-24 -> interest stays PENDING
    const created = await createPlanUc.execute(
      h.userId,
      cardId,
      {
        description: 'Monitor',
        purchaseDate: '2026-12-05',
        categoryAccountId: h.expAccId,
        totalCapital: 1000000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-12',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 20000,
        interestExpenseAccountId: h.intExpAccId,
        isPreexisting: false,
        reclassifyFromOpeningBalance: false,
      },
      0,
    );
    const inst1Before = created.installmentPlans[0].installments[0];
    expect(inst1Before.interestPostingState).toBe('PENDING');

    // Advance closingDate to 2026-12-18 (<= todayIso 2026-12-20)
    const adjusted = await adjustUc.execute(
      h.userId,
      cardId,
      '2026-12',
      AdjustStatementRequestSchema.parse({
        closingDate: '2026-12-18',
        dueDate: '2027-01-05',
        closingCharges: [],
      }),
      0,
    );

    const inst1After = adjusted.installmentPlans[0].installments[0];
    expect(inst1After.interestPostingState).toBe('POSTED');
    const postedTxId = inst1After.interestTransactionId!;
    expect(postedTxId).toBeTruthy();

    // Re-adjust closingDate to 2026-12-19 -> MUST NOT duplicate posted interest
    const adjustedAgain = await adjustUc.execute(
      h.userId,
      cardId,
      '2026-12',
      AdjustStatementRequestSchema.parse({
        closingDate: '2026-12-19',
        dueDate: '2027-01-06',
        closingCharges: [],
      }),
      0,
    );
    expect(adjustedAgain.installmentPlans[0].installments[0].interestTransactionId).toBe(
      postedTxId,
    );
    const interestTxs = Array.from(h.transactions.values()).filter((t) =>
      t.description.includes('Interés cuota 1/2'),
    );
    expect(interestTxs).toHaveLength(1);
  });

  it('validates period format, card existence/status, closing date order, and invalid accounts', async () => {
    const { h, adjustUc, cardId } = await setup();

    await expect(
      adjustUc.execute(h.userId, cardId, 'invalid', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [],
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      adjustUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', '2026-12', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [],
      }),
    ).rejects.toThrow(EntityNotFoundException);

    // Invalid charge expense account (cash bank instead of expense)
    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [{ concept: 'Cargo', expenseAccountId: h.bankAccId, amount: 1000 }],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Invalid balance adjustment counterparts
    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [],
        balanceAdjustment: {
          bankTotal: 10000,
          counterpartType: 'CASH_TRANSFER',
          counterpartAccountId: h.expAccId,
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [],
        balanceAdjustment: {
          bankTotal: 10000,
          counterpartType: 'CATEGORY',
          counterpartAccountId: h.bankAccId,
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // Persist November statement and reject closingDate <= November closingDate
    await adjustUc.execute(h.userId, cardId, '2026-11', {
      closingDate: '2026-11-24',
      dueDate: '2026-12-10',
      closingCharges: [],
    });
    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2026-11-20',
        dueDate: '2026-12-15',
        closingCharges: [],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Reject closingDate >= next statement closingDate
    await adjustUc.execute(h.userId, cardId, '2027-01', {
      closingDate: '2027-01-24',
      dueDate: '2027-02-10',
      closingCharges: [],
    });
    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2027-01-26',
        dueDate: '2027-02-10',
        closingCharges: [],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Archived card rejected
    const card = h.cards.get(cardId)!;
    h.cards.set(cardId, { ...card, status: 'INACTIVE' });
    await expect(
      adjustUc.execute(h.userId, cardId, '2026-12', {
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        closingCharges: [],
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
