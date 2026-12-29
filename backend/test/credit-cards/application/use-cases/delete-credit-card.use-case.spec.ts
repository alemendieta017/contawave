import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { DeleteCreditCardUseCase } from '@/credit-cards/application/use-cases/delete-credit-card.use-case';
import { RecordCreditCardPaymentUseCase } from '@/credit-cards/application/use-cases/record-credit-card-payment.use-case';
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

  it('deletes clean card with 0 extra movements and blocks deleting card with purchase/payment/refund movements', async () => {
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
    const payUc = new RecordCreditCardPaymentUseCase(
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

    // Card with bank payment cannot be deleted
    const paidCard = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Pagada',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingBalance: 300000,
      }),
    );
    await payUc.execute(h.userId, paidCard.card.id, {
      cashAccountId: h.bankAccId,
      amount: 100000,
      paidAt: paidCard.card.openingDate,
    });
    await expect(deleteCardUc.execute(h.userId, paidCard.card.id)).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('deletes onboarded card with opening balance, preexisting plans, and posted preexisting interests regardless of elapsed time', async () => {
    jest.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    const h = createInMemoryCardHarness();
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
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
      name: 'Mastercard Preexistente',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Notebook',
          startInstallmentNumber: 1,
          installmentsCount: 2,
          withInterest: true,
          principalPerInstallment: 250000,
          interestPerInstallment: 15000,
          firstStatementPeriod: '2026-12',
        },
      ],
    });

    // Jump 2 months later so the pending preexisting interest in 2027-01 materializes automatically
    jest.setSystemTime(new Date('2027-02-20T12:00:00Z'));
    const materialized = await dueInterestService.ensureUpToDateForUser(h.userId, 0);
    expect(materialized).toBe(1);
    expect(h.transactions.size).toBe(3); // opening + preexisting purchase + posted preexisting interest

    // Still cleanly deletable because all transactions belong to onboarding/preexisting plans
    const res = await deleteCardUc.execute(h.userId, card.card.id, 0);
    expect(res).toEqual({ success: true, action: 'DELETED' });
    expect(h.cards.has(card.card.id)).toBe(false);
    expect(h.transactions.size).toBe(0);
  });
});
