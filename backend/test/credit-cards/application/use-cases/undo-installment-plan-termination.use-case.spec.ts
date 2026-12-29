import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { DecayInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/decay-installment-plan.use-case';
import { RefundInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/refund-installment-plan.use-case';
import { UndoInstallmentPlanTerminationUseCase } from '@/credit-cards/application/use-cases/undo-installment-plan-termination.use-case';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
  DecayInstallmentPlanRequestSchema,
  RefundInstallmentPlanRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('UndoInstallmentPlanTerminationUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('cleanly undoes DECAYED, partial REFUNDED, and 0-billed grace REFUNDED installment plan terminations', async () => {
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
    const decayUc = new DecayInstallmentPlanUseCase(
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
    const undoUc = new UndoInstallmentPlanTerminationUseCase(
      h.txManager,
      h.creditCardRepository,
      h.systemAccountService,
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
        description: 'Plan Decaer',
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

    await decayUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      DecayInstallmentPlanRequestSchema.parse({
        decayDate: '2026-12-10',
        decayFee: 15000,
      }),
    );

    const undoneDecay = await undoUc.execute(h.userId, cardRes.card.id, planId1);
    expect(undoneDecay.installmentPlans[0].status).toBe('ACTIVE');
    expect(undoneDecay.card.futureInstallments).toBe(600000);

    // Partial refund then undo
    await refundUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-12',
      }),
    );

    const undoneRefund = await undoUc.execute(h.userId, cardRes.card.id, planId1);
    expect(undoneRefund.installmentPlans[0].status).toBe('ACTIVE');
    expect(undoneRefund.card.futureInstallments).toBe(600000);

    // 0-billed grace period plan refund + undo preserves closed 2026-12 status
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
    await refundUc.execute(
      h.userId,
      cardRes.card.id,
      gracePlan.id,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-15',
      }),
    );

    const undoneGrace = await undoUc.execute(h.userId, cardRes.card.id, gracePlan.id);
    const decAfterUndoGrace = undoneGrace.cycles.find((c) => c.period === '2026-12');
    expect(decAfterUndoGrace?.derivedStatus).toBe('CLOSED');
  });
});
