import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '@/credit-cards/application/use-cases/upsert-credit-card-payment-plan.use-case';
import {
  CreateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('UpsertCreditCardPaymentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('upserts 12m payment plan with multi-currency base conversion and resets to Totalero', async () => {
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
    const upsertPlanUc = new UpsertCreditCardPaymentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const usdId = '99999999-9999-4999-8999-999999999999';
    h.currencies.set(usdId, {
      id: usdId,
      code: 'USD',
      name: 'Dólar',
      symbol: 'u$s',
      rateToBase: 7500,
      defaultRateToUsd: 1,
      isBase: false,
      decimalPlaces: 2,
    });

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa USD',
        currencyId: usdId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-10-01',
        openingBalance: 100, // 100 USD = 750,000 PYG
      }),
    );

    const updated = await upsertPlanUc.execute(
      h.userId,
      cardRes.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({
        items: [{ duePeriod: '2026-12', plannedUsage: 50, plannedPayment: 40 }],
      }),
      { referenceDate: '2026-12-10' },
    );

    expect(updated.rows).toHaveLength(12);
    expect(updated.rows[0].plannedUsage).toBe(50);
    expect(updated.rows[0].forecastInflowBase).toBe(375000); // 50 USD * 7500
    expect(updated.rows[0].forecastOutflowBase).toBe(300000); // 40 USD * 7500

    // Reset to Totalero clears rows
    const resetRes = await upsertPlanUc.execute(
      h.userId,
      cardRes.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({ resetToTotalero: true }),
      { referenceDate: '2026-12-10' },
    );
    expect(resetRes.rows.every((r) => r.isTotalero && r.plannedUsage === 0)).toBe(true);
  });
});
