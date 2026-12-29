import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { RefundInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/refund-installment-plan.use-case';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
  RefundInstallmentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('RefundInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refunds partial-billed and 0-billed grace plans without counting as cash payment or falsely flagging closed statements', async () => {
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
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const refundUc = new RefundInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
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

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Planes',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    const withPlan1 = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Parcial',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 900000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2026-12',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 20000,
      }),
    );
    const planId1 = withPlan1.installmentPlans[0].id;

    // Partial refund in 2026-12 (inst 1 billed = 300k, inst 2 & 3 future = 600k)
    const refunded = await refundUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-12',
      }),
    );
    expect(refunded.installmentPlans[0].status).toBe('REFUNDED');
    expect(refunded.selectedCycle.paymentsRealized).toBe(0); // Never in Pagos!
    expect(refunded.selectedCycle.refundsAndCredits).toBe(-300000); // Only billedCapital!
    expect(refunded.card.futureInstallments).toBe(0);
    // Only unposted inst1 interest (20k) remains if statement unclosed
    expect(refunded.selectedCycle.totalStatement).toBe(20000);

    // 0-billed grace period plan refund
    const withGrace = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Gracia',
        purchaseDate: '2026-12-05',
        categoryAccountId: h.expAccId,
        totalCapital: 1000000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2027-01',
        withInterest: false,
      }),
    );

    // Close 2026-12 statement first, then refund the 0-billed 2027-01 grace plan
    await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-12',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-12-24',
        dueDate: '2027-01-10',
        catchUpOlderPending: false,
      }),
    );

    const gracePlan = withGrace.installmentPlans.find((p) => p.description === 'Plan Gracia')!;
    const refundedGrace = await refundUc.execute(
      h.userId,
      cardRes.card.id,
      gracePlan.id,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-15',
      }),
    );
    expect(
      refundedGrace.installmentPlans.find((p) => p.id === gracePlan.id)?.refundedBilledCapital,
    ).toBe(0);
    // 0-billed grace refund must NOT trigger Revisar cambios on already-closed 2026-12
    const decAfterGraceRefund = refundedGrace.cycles.find((c) => c.period === '2026-12');
    expect(decAfterGraceRefund?.derivedStatus).toBe('CLOSED');
  });
});
