import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { GetCreditCardPaymentPlanUseCase } from '@/credit-cards/application/use-cases/get-credit-card-payment-plan.use-case';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('GetCreditCardPaymentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('fetches 12-month payment plan defaulting to Totalero', async () => {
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
    const getPlanUc = new GetCreditCardPaymentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa PYG',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-10-01',
        openingBalance: 500000,
      }),
    );

    const fetched = await getPlanUc.execute(h.userId, cardRes.card.id, {
      referenceDate: '2026-12-10',
    });

    expect(fetched.rows).toHaveLength(12);
    expect(fetched.rows.every((r) => r.isTotalero)).toBe(true);
    expect(fetched.rows[0].duePeriod).toBe('2026-12');
  });
});
