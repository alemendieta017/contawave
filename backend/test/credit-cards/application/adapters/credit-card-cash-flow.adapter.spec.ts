import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreditCardCashFlowAdapter } from '@/credit-cards/application/adapters/credit-card-cash-flow.adapter';
import { RecordCreditCardPaymentUseCase } from '@/credit-cards/application/use-cases/record-credit-card-payment.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '@/credit-cards/application/use-cases/upsert-credit-card-payment-plan.use-case';
import {
  CreateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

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

  it('emits OUTFLOW in Jan 2027 for Dec 19 post-closing onboarding and clears to 0 when paid on Jan 4', async () => {
    jest.setSystemTime(new Date('2026-12-19T12:00:00Z'));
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
    const payUc = new RecordCreditCardPaymentUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const card = await createUc.execute(h.userId, {
      name: 'Visa Itaú',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-19',
    );
    const janOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-01:outflow`);
    const febOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-02:outflow`);
    expect(janOutflow?.amount).toBe(1500000);
    expect(janOutflow?.dueDate).toBe('2027-01-06');
    expect(febOutflow).toBeUndefined();

    // Pay in full on 2027-01-04
    jest.setSystemTime(new Date('2027-01-04T12:00:00Z'));
    const afterPay = await payUc.execute(h.userId, card.card.id, {
      cashAccountId: h.bankAccId,
      amount: 1500000,
      paidAt: '2027-01-04',
    });
    expect(afterPay.card.nextPaymentDue).toBeNull();

    const itemsAfterPay = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2027-01-01',
      '2027-12-31',
      '2027-01-04',
    );
    expect(
      itemsAfterPay.find((i) => i.sourceId === `${card.card.id}:2027-01:outflow`),
    ).toBeUndefined();
  });

  it('emits OUTFLOW in Dec 2026 for Dec 3 pre-due onboarding (not Jan 2027)', async () => {
    jest.setSystemTime(new Date('2026-12-03T12:00:00Z'));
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
    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const card = await createUc.execute(h.userId, {
      name: 'Mastercard Ueno',
      currencyId: h.pygId,
      nextClosingDate: '2026-12-24',
      nextDueDate: '2026-12-10',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-03',
    );
    const decOutflow = items.find((i) => i.sourceId === `${card.card.id}:2026-12:outflow`);
    const janOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-01:outflow`);
    expect(decOutflow?.amount).toBe(1500000);
    expect(decOutflow?.dueDate).toBe('2026-12-10');
    expect(janOutflow).toBeUndefined();
  });

  it('emits OUTFLOW only in Jan 2027 when planning an advance of 9,001,977 against Feb 2027 debt', async () => {
    jest.setSystemTime(new Date('2027-01-05T12:00:00Z'));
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
    const adapter = new CreditCardCashFlowAdapter(
      h.creditCardRepository,
      h.userCurrencyService,
      h.budgetQuery,
    );

    const card = await createUc.execute(h.userId, {
      name: 'Visa Adelanto',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // Post a Jan purchase that falls in the Jan closing -> due Feb 2027
    await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2027-01-04',
      description: 'Compra enero',
      debitAccountId: h.expAccId,
      creditAccountId: card.card.liabilityAccountId,
      amountBase: 9001977,
      originModule: 'MANUAL',
      originEntityId: null,
    });

    await upsertPlanUc.execute(
      h.userId,
      card.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({
        items: [{ duePeriod: '2027-01', plannedUsage: 0, plannedPayment: 9001977 }],
      }),
      { referenceDate: '2027-01-05' },
    );

    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2027-01-01',
      '2027-12-31',
      '2027-01-05',
    );
    const janOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-01:outflow`);
    const febOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-02:outflow`);
    const marOutflow = items.find((i) => i.sourceId === `${card.card.id}:2027-03:outflow`);

    expect(janOutflow?.amount).toBe(9001977);
    expect(febOutflow).toBeUndefined();
    expect(marOutflow).toBeUndefined();
  });
});
