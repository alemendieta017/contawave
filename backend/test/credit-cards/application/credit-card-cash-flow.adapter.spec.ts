import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { CreditCardCashFlowAdapter } from '@/credit-cards/application/credit-card-cash-flow.adapter';
import { UpsertCreditCardPaymentPlanUseCase } from '@/credit-cards/application/upsert-credit-card-payment-plan.use-case';
import {
  CreateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('CreditCardCashFlowAdapter', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('emits base-converted INFLOW and OUTFLOW items across [2026-12-01 .. 2027-11-30]', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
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

    await upsertPlanUc.execute(
      h.userId,
      cardRes.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({
        items: [{ duePeriod: '2026-12', plannedUsage: 50, plannedPayment: 40 }],
      }),
      { referenceDate: '2026-12-10' },
    );

    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );
    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-10',
    );

    const inflow = items.find((i) => i.sourceId === `${cardRes.card.id}:2026-12:usage`);
    const outflow = items.find((i) => i.sourceId === `${cardRes.card.id}:2026-12:outflow`);
    expect(inflow?.direction).toBe('INFLOW');
    expect(inflow?.amount).toBe(375000);
    expect(outflow?.direction).toBe('OUTFLOW');
    expect(outflow?.amount).toBe(300000);
  });

  it('returns empty array when user has no active cards', async () => {
    const h = createInMemoryCardHarness();
    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-10',
    );
    expect(items).toEqual([]);
  });
});
