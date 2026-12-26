import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { DeleteCreditCardUseCase } from '@/credit-cards/application/delete-credit-card.use-case';
import { RecordCreditCardRefundUseCase } from '@/credit-cards/application/record-credit-card-refund.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('DeleteCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('deletes clean card with 0 extra movements and blocks deleting card with movements', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const refUc = new RecordCreditCardRefundUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const deleteCardUc = new DeleteCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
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

    // Clean card with 0 extra movements can be deleted
    const deletedRes = await deleteCardUc.execute(h.userId, created.card.id);
    expect(deletedRes).toEqual({ success: true, action: 'DELETED' });
    expect(h.cards.has(created.card.id)).toBe(false);
    expect(h.accounts.has(created.card.liabilityAccountId)).toBe(false);

    // Create another card with opening balance and record a refund movement
    const active = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Mastercard',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingBalance: 500000,
      }),
    );

    await refUc.execute(h.userId, active.card.id, {
      counterpartAccountId: h.expAccId,
      amount: 100000,
      refundedAt: active.card.openingDate,
      description: 'Descuento comercio',
    });

    // Cannot physically delete card with refund movement
    await expect(deleteCardUc.execute(h.userId, active.card.id)).rejects.toThrow(
      DomainValidationException,
    );
  });
});
