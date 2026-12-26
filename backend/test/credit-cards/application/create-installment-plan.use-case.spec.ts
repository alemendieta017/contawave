import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/create-installment-plan.use-case';
import {
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('CreateInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates N-installment plan with grace & A1 interest (does NOT post interest on purchase day)', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Itaú',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 8000000,
        openingMode: 'NEW',
      }),
    );

    const afterPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Notebook Pro',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 3000000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2027-01', // +30d grace
        withInterest: true,
        interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
        totalInstallmentAmount: 1100000,
        isPreexisting: false,
      }),
    );

    expect(afterPlan.installmentPlans).toHaveLength(1);
    const plan = afterPlan.installmentPlans[0];
    expect(plan.installments.every((i) => i.interestTransactionId === null)).toBe(true);
    expect(plan.installments[0].interestAmount).toBe(100000);
    // Only 1 purchase transaction was posted (for capital 3M, zero interest posted yet)
    expect(h.transactions.size).toBe(1);
    expect(afterPlan.card.availableCredit).toBe(5000000);
  });
});
