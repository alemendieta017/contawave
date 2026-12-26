import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('CreateCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates EXISTING card with opening balance + 2 preexisting installment plans and auto-closes passed opening period', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(h.userId, {
      name: 'Mastercard Ueno',
      currencyId: h.pygId,
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 10000000,
      openingMode: 'EXISTING',
      openingDate: '2025-01-15',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Heladera',
          startInstallmentNumber: 4,
          installmentsCount: 12,
          principalPerInstallment: 200000,
          withInterest: true,
          interestPerInstallment: 20000,
        },
        {
          description: 'TV',
          startInstallmentNumber: 2,
          installmentsCount: 4,
          principalPerInstallment: 300000,
          withInterest: false,
          interestPerInstallment: 0,
        },
      ],
    });

    // Opening balance (1.5M) + Heladera (9 * 200k = 1.8M + 9 * 20k unposted interest = 180k) + TV (3 * 300k = 900k) = 4.38M
    expect(detail.card.liabilityAccountName).toBe('Mastercard Ueno');
    expect(detail.card.totalDebt).toBe(4380000);
    expect(detail.selectedCycle.unpostedInstallmentInterest).toBe(180000);
    expect(detail.card.totalDebt - detail.selectedCycle.unpostedInstallmentInterest).toBe(4200000);
    expect(detail.installmentPlans).toHaveLength(2);
    // Opening period 2025-01 was in the past vs today => auto-closed!
    const openingCycle = detail.cycles.find((c) => c.period === '2025-01');
    expect(openingCycle?.derivedStatus).toBe('CLOSED');
    expect(openingCycle?.totalStatement).toBe(1500000);
  });

  it('creates NEW card with CREDIT_CARD control account and zero debt', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(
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

    expect(detail.card.name).toBe('Visa Itaú');
    expect(detail.card.totalDebt).toBe(0);
    expect(detail.card.availableCredit).toBe(8000000);
    expect(detail.card.canDelete).toBe(true);
    expect(h.accounts.get(detail.card.liabilityAccountId)?.controlType).toBe('CREDIT_CARD');
  });
});
