import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { RecordCreditCardPaymentUseCase } from '@/credit-cards/application/use-cases/record-credit-card-payment.use-case';
import { ToggleArchiveCreditCardUseCase } from '@/credit-cards/application/use-cases/toggle-archive-credit-card.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('ToggleArchiveCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('blocks archive while debt > 0, succeeds at 0 debt, and reactivates back to ACTIVE', async () => {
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
    const archiveUc = new ToggleArchiveCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.creditCardReadService,
    );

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

    // Archive blocked while debt > 0
    await expect(archiveUc.archive(h.userId, active.card.id)).rejects.toThrow(
      DomainValidationException,
    );

    // Pay full debt
    await payUc.execute(h.userId, active.card.id, {
      cashAccountId: h.bankAccId,
      amount: 500000,
      paidAt: active.card.openingDate,
    });

    // Archive succeeds at 0 debt, and reactivate restores ACTIVE
    const archived = await archiveUc.archive(h.userId, active.card.id);
    expect(archived.card.status).toBe('INACTIVE');
    expect(h.accounts.get(active.card.liabilityAccountId)?.status).toBe('INACTIVE');

    const reactivated = await archiveUc.reactivate(h.userId, active.card.id);
    expect(reactivated.card.status).toBe('ACTIVE');
    expect(h.accounts.get(active.card.liabilityAccountId)?.status).toBe('ACTIVE');
  });
});
