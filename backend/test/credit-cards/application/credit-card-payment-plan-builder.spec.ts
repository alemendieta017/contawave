import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { buildCreditCardPaymentPlanForCard } from '@/credit-cards/application/credit-card-payment-plan-builder';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('credit-card-payment-plan-builder', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds 12-month payment plan using CreditCardBudgetQueryPort for Q2 warnings', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa PYG',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 5000000,
        openingMode: 'EXISTING',
        openingDate: '2026-11-01',
        openingBalance: 1000000,
      }),
    );

    await h.creditCardRepository.savePaymentPlanItem({
      creditCardId: cardRes.card.id,
      duePeriod: '2026-12',
      plannedUsage: 3000000,
      plannedPayment: null,
    });
    h.setQ2Outflows({ '2026-12': 1500000 });

    const plan = await buildCreditCardPaymentPlanForCard(
      h.creditCardRepository,
      h.budgetQuery,
      h.userId,
      cardRes.card.id,
      {
        referenceDate: '2026-12-10',
        userCurrencyService: h.userCurrencyService,
      },
    );

    expect(h.budgetQuery.loadQ2BudgetOutflowsByPeriod).toHaveBeenCalledWith(
      h.userId,
      '2026-12',
      12,
    );
    expect(plan.rows).toHaveLength(12);
    expect(plan.warnings.some((w) => w.code === 'USAGE_EXCEEDS_Q2_BUDGET')).toBe(true);
  });

  it('throws EntityNotFoundException when card ID does not exist', async () => {
    const h = createInMemoryCardHarness();

    await expect(
      buildCreditCardPaymentPlanForCard(
        h.creditCardRepository,
        h.budgetQuery,
        h.userId,
        '00000000-0000-4000-8000-000000000000',
        { referenceDate: '2026-12-10' },
      ),
    ).rejects.toThrow(EntityNotFoundException);
  });
});
