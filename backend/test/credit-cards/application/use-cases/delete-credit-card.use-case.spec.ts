import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { DeleteCreditCardUseCase } from '@/credit-cards/application/use-cases/delete-credit-card.use-case';
import { RecordCreditCardRefundUseCase } from '@/credit-cards/application/use-cases/record-credit-card-refund.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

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
      h.creditCardReadService,
    );
    const refUc = new RecordCreditCardRefundUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const deleteCardUc = new DeleteCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.systemAccountService,
      h.creditCardReadService,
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

  it('allows deleting freshly onboarded card with untouched auto-closed statement and blocks after manual statement edit', async () => {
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
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const deleteCardUc = new DeleteCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.systemAccountService,
      h.creditCardReadService,
    );

    const card = await createUc.execute(h.userId, {
      name: 'Mastercard Auto',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    expect(card.card.canDelete).toBe(true);

    // Manual edit of closed statement blocks deletion
    await closeUc.execute(h.userId, card.card.id, '2026-12', {
      closingDate: '2026-12-18',
      dueDate: '2027-01-06',
      minimumPayment: 200000,
      closingCharges: [],
      installmentInterestOverrides: [],
      catchUpOlderPending: false,
    });

    await expect(deleteCardUc.execute(h.userId, card.card.id)).rejects.toThrow(
      DomainValidationException,
    );

    // Fresh untouched card can still be deleted cleanly
    const cleanCard = await createUc.execute(h.userId, {
      name: 'Mastercard Clean',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 800000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    expect(cleanCard.card.canDelete).toBe(true);
    const res = await deleteCardUc.execute(h.userId, cleanCard.card.id);
    expect(res).toEqual({ success: true, action: 'DELETED' });
    expect(h.transactions.size).toBe(1); // only the first card's opening tx remains
  });
});
