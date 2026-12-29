import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { DeleteInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/delete-installment-plan.use-case';
import {
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('DeleteInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('cleanly deletes installment plan and reverts its ledger transactions', async () => {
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
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const deletePlanUc = new DeleteInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.systemAccountService,
      h.creditCardReadService,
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
        firstStatementPeriod: '2027-01',
        withInterest: true,
        interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
        totalInstallmentAmount: 1100000,
        isPreexisting: false,
      }),
    );

    expect(afterPlan.installmentPlans).toHaveLength(1);
    expect(h.transactions.size).toBe(1);

    const afterDelete = await deletePlanUc.execute(
      h.userId,
      cardRes.card.id,
      afterPlan.installmentPlans[0].id,
    );
    expect(afterDelete.installmentPlans).toHaveLength(0);
    expect(h.transactions.size).toBe(0);
  });
});
