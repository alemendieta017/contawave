import { Account } from '@/accounts/domain/models/account.model';
import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { CancelPendingInstallmentsUseCase } from '@/credit-cards/application/use-cases/cancel-pending-installments.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import {
  CancelPendingInstallmentsRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

function computeLedgerBalance(
  transactions: Iterable<{
    entries?: Array<{ accountId: string; entryType: string; amount: number }>;
  }>,
  liabilityAccountId: string,
): number {
  let balance = 0;
  for (const tx of transactions) {
    for (const e of tx.entries || []) {
      if (e.accountId === liabilityAccountId) {
        balance += e.entryType === 'CREDIT' ? Number(e.amount) : -Number(e.amount);
      }
    }
  }
  return balance;
}

describe('CancelPendingInstallmentsUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function setupWithPlan() {
    const h = createInMemoryCardHarness();
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const createCardUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const createPlanUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const cancelUc = new CancelPendingInstallmentsUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );

    const cardRes = await createCardUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Cuotas',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
        openingDate: '2026-12-01',
      }),
      0,
    );
    const detail = await createPlanUc.execute(
      h.userId,
      cardRes.card.id,
      {
        description: 'Heladera',
        purchaseDate: '2026-12-05',
        categoryAccountId: h.expAccId,
        totalCapital: 3000000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2026-12',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 25000,
        interestExpenseAccountId: h.intExpAccId,
        isPreexisting: false,
        reclassifyFromOpeningBalance: false,
      },
      0,
    );

    return {
      h,
      cancelUc,
      cardId: cardRes.card.id,
      liabilityId: cardRes.card.liabilityAccountId,
      planId: detail.installmentPlans[0].id,
    };
  }

  it('REFUND future-only cancels future installments, marks plan FINISHED, and keeps totalDebt === Ledger balance', async () => {
    const { h, cancelUc, cardId, liabilityId, planId } = await setupWithPlan();

    const updated = await cancelUc.execute(
      h.userId,
      cardId,
      planId,
      CancelPendingInstallmentsRequestSchema.parse({
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        counterpartAccountId: h.expAccId,
      }),
      0,
    );

    const plan = updated.installmentPlans[0];
    expect(plan.status).toBe('FINISHED');
    expect(plan.installments.filter((i) => i.status === 'SCHEDULED')).toHaveLength(1);
    expect(plan.installments.filter((i) => i.status === 'CANCELLED')).toHaveLength(2);
    expect(
      plan.installments
        .filter((i) => i.status === 'CANCELLED')
        .every((i) => i.interestPostingState === 'SKIPPED'),
    ).toBe(true);
    expect(updated.card.totalDebt).toBe(1000000);
    expect(updated.card.totalDebt).toBe(computeLedgerBalance(h.transactions.values(), liabilityId));
  });

  it('REFUND with includeBilledCapital = true zeroes out totalDebt === Ledger balance', async () => {
    const { h, cancelUc, cardId, liabilityId, planId } = await setupWithPlan();

    const updated = await cancelUc.execute(
      h.userId,
      cardId,
      planId,
      CancelPendingInstallmentsRequestSchema.parse({
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: true,
        counterpartAccountId: h.capitalAccId,
      }),
      0,
    );

    expect(updated.installmentPlans[0].status).toBe('FINISHED');
    expect(updated.installmentPlans[0].refundedBilledCapital).toBe(1000000);
    expect(updated.card.totalDebt).toBe(0);
    expect(updated.card.totalDebt).toBe(computeLedgerBalance(h.transactions.values(), liabilityId));
  });

  it('ACCELERATE without fee moves future capital into current cycle and keeps totalDebt === Ledger balance', async () => {
    const { h, cancelUc, cardId, liabilityId, planId } = await setupWithPlan();

    const updated = await cancelUc.execute(
      h.userId,
      cardId,
      planId,
      CancelPendingInstallmentsRequestSchema.parse({
        mode: 'ACCELERATE',
        effectiveDate: '2026-12-10',
        feeAmount: 0,
      }),
      0,
    );

    expect(updated.installmentPlans[0].status).toBe('FINISHED');
    expect(updated.installmentPlans[0].acceleratedCapitalAmount).toBe(2000000);
    expect(updated.card.futureInstallments).toBe(0);
    expect(updated.card.totalDebt).toBe(3000000);
    expect(updated.card.totalDebt).toBe(computeLedgerBalance(h.transactions.values(), liabilityId));
  });

  it('ACCELERATE with fee posts fee expense (explicit and default) and keeps totalDebt === Ledger balance', async () => {
    const { h, cancelUc, cardId, liabilityId, planId } = await setupWithPlan();

    const updated = await cancelUc.execute(
      h.userId,
      cardId,
      planId,
      CancelPendingInstallmentsRequestSchema.parse({
        mode: 'ACCELERATE',
        effectiveDate: '2026-12-10',
        feeAmount: 50000,
        feeExpenseAccountId: h.intExpAccId,
      }),
      0,
    );

    expect(updated.installmentPlans[0].decayFeeTransactionId).toBeTruthy();
    expect(updated.selectedCycle.financialCharges).toBe(75000);
    expect(updated.card.futureInstallments).toBe(0);
    expect(updated.card.totalDebt).toBe(3050000);
    expect(updated.card.totalDebt).toBe(computeLedgerBalance(h.transactions.values(), liabilityId));
  });

  it('validates card/plan state, missing future installments, and invalid accounts', async () => {
    const { h, cancelUc, cardId, planId } = await setupWithPlan();

    await expect(
      cancelUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', planId, {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        feeAmount: 0,
      }),
    ).rejects.toThrow(EntityNotFoundException);

    await expect(
      cancelUc.execute(h.userId, cardId, '00000000-0000-4000-8000-000000000000', {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        feeAmount: 0,
      }),
    ).rejects.toThrow(EntityNotFoundException);

    // Invalid cash counterpart for REFUND
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        counterpartAccountId: h.bankAccId,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Invalid non-expense fee account for ACCELERATE
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'ACCELERATE',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        feeAmount: 10000,
        feeExpenseAccountId: h.bankAccId,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Control account rejected for REFUND when not CAPITAL
    const ctrlAcc = new Account(
      '77777777-7777-4777-8777-777777777777',
      h.userId,
      'Control',
      'LIABILITY',
      h.pygId,
      null,
      'ACTIVE',
      false,
      null,
      null,
      true,
      'CREDIT_CARD',
    );
    h.accounts.set(ctrlAcc.id!, ctrlAcc);
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        counterpartAccountId: ctrlAcc.id,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Future date past all installments fails for ACCELERATE and REFUND without includeBilledCapital
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'ACCELERATE',
        effectiveDate: '2027-03-10',
        includeBilledCapital: false,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'REFUND',
        effectiveDate: '2027-03-10',
        includeBilledCapital: false,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Default fee account works when omitted
    await cancelUc.execute(h.userId, cardId, planId, {
      mode: 'ACCELERATE',
      effectiveDate: '2026-12-10',
      includeBilledCapital: false,
      feeAmount: 5000,
    });

    // Already finished plan rejected
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: true,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Archived card rejected
    const card = h.cards.get(cardId)!;
    h.cards.set(cardId, { ...card, status: 'INACTIVE' });
    await expect(
      cancelUc.execute(h.userId, cardId, planId, {
        mode: 'REFUND',
        effectiveDate: '2026-12-10',
        includeBilledCapital: false,
        feeAmount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
