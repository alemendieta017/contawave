import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { RecordCreditCardRefundUseCase } from '@/credit-cards/application/use-cases/record-credit-card-refund.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('RecordCreditCardRefundUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('records Refund (touchesCash = false) separately from paymentsRealized', async () => {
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

    const afterRefund = await refUc.execute(h.userId, active.card.id, {
      counterpartAccountId: h.expAccId,
      amount: 100000,
      refundedAt: active.card.openingDate,
      description: 'Descuento comercio',
    });

    expect(afterRefund.selectedCycle.refundsAndCredits).toBe(-100000);
    expect(afterRefund.selectedCycle.paymentsRealized).toBe(0);
    expect(afterRefund.card.totalDebt).toBe(400000);
  });

  it('rejects liquid cash/bank accounts as refund counterpart', async () => {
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

    const active = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Mastercard',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    await expect(
      refUc.execute(h.userId, active.card.id, {
        counterpartAccountId: h.bankAccId,
        amount: 100000,
        refundedAt: active.card.openingDate,
        description: 'Reintegro inválido',
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
