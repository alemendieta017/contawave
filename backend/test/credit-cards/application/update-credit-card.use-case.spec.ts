import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { UpdateCreditCardUseCase } from '@/credit-cards/application/update-credit-card.use-case';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('UpdateCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('updates card name, creditLimit, closing/due days and renames linked liability account', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const updateCardUc = new UpdateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const created = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Clásica',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    const updated = await updateCardUc.execute(h.userId, created.card.id, {
      name: 'Visa Gold',
      creditLimit: 5000000,
      defaultClosingDay: 20,
      defaultDueDay: 5,
    });

    expect(updated.card.name).toBe('Visa Gold');
    expect(updated.card.creditLimit).toBe(5000000);
    expect(updated.card.defaultClosingDay).toBe(20);
    expect(updated.card.defaultDueDay).toBe(5);
    expect(h.accounts.get(created.card.liabilityAccountId)?.name).toBe('Visa Gold');
  });

  it('throws EntityNotFoundException when card does not exist', async () => {
    const h = createInMemoryCardHarness();
    const updateCardUc = new UpdateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    await expect(
      updateCardUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', {
        name: 'Missing',
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });
});
