import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { DecayInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/decay-installment-plan.use-case';
import {
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
  DecayInstallmentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('DecayInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('decays active installment plan with decay fee and accelerates future installments', async () => {
    const h = createInMemoryCardHarness();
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
    );
    const decayUc = new DecayInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Planes',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    const withPlan1 = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Decaer',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 900000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2026-12',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 20000,
      }),
    );
    const planId1 = withPlan1.installmentPlans[0].id;

    const decayed = await decayUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      DecayInstallmentPlanRequestSchema.parse({
        decayDate: '2026-12-10',
        decayFee: 15000,
      }),
    );

    expect(decayed.installmentPlans[0].status).toBe('DECAYED');
    expect(decayed.selectedCycle.totalStatement).toBe(935000); // 900k cap + 20k inst1 int + 15k fee
    expect(decayed.card.futureInstallments).toBe(0);
    expect(decayed.installmentPlans[0].canUndoTermination).toBe(true);
  });
});
