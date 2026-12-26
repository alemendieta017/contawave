import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/create-installment-plan.use-case';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('CloseOrAdjustStatementUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('closes statement with A1 interest override, compound closing charges & balance adjustment, then cascades needsReview on re-edit', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Itaú',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-09-01',
        openingBalance: 0,
      }),
    );

    const withPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Laptop',
        purchaseDate: '2026-09-10',
        categoryAccountId: h.expAccId,
        totalCapital: 2000000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-09',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 50000,
      }),
    );
    const inst1 = withPlan.installmentPlans[0].installments[0];

    // Close Sep 2026: override A1 interest to 60,000 + dynamic charge 20,000 + nextClosingDate
    const closedSep = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-25',
        dueDate: '2026-10-12',
        nextClosingDate: '2026-10-26',
        nextDueDate: '2026-11-11',
        minimumPayment: 250000,
        closingCharges: [{ concept: 'Mantenimiento', expenseAccountId: h.expAccId, amount: 20000 }],
        installmentInterestOverrides: [{ installmentId: inst1.id, interestAmount: 60000 }],
        catchUpOlderPending: false,
      }),
    );

    expect(closedSep.selectedCycle.derivedStatus).toBe('CLOSED');
    // 1M capital + 60k interest + 20k closing charge = 1,080,000
    expect(closedSep.selectedCycle.totalStatement).toBe(1080000);
    expect(closedSep.selectedCycle.unpostedInstallmentInterest).toBe(0);
    const octWin = closedSep.cycles.find((c) => c.period === '2026-10');
    expect(octWin?.closingDate).toBe('2026-10-26');

    // Close Oct 2026 with balance adjustment matching bankTotal 2,150,000
    const closedOct = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-10',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-10-26',
        dueDate: '2026-11-11',
        balanceAdjustment: {
          bankTotal: 2150000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
        },
        catchUpOlderPending: false,
      }),
    );
    expect(closedOct.selectedCycle.totalStatement).toBe(2150000);
    expect(closedOct.selectedCycle.balanceAdjustment).toBe(20000); // 1.08M + 1M + 50k = 2.13M -> +20k adj

    // Re-edit Sep 2026 changing closing charge from 20k to 30k => Oct must become NEEDS_REVIEW!
    const reeditedSep = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-25',
        dueDate: '2026-10-12',
        closingCharges: [{ concept: 'Mantenimiento', expenseAccountId: h.expAccId, amount: 30000 }],
        catchUpOlderPending: false,
      }),
    );
    expect(reeditedSep.selectedCycle.totalStatement).toBe(1090000);
    const octAfterReedit = reeditedSep.cycles.find((c) => c.period === '2026-10');
    expect(octAfterReedit?.derivedStatus).toBe('NEEDS_REVIEW');
  });

  it('catches up multiple pending statements in Case A (bankTotal absorbs A1) and Case B (posts skipped A1 interests)', async () => {
    // Case A: bankTotal absorbs skipped A1
    const hA = createInMemoryCardHarness();
    const createA = new CreateCreditCardUseCase(
      hA.txManager,
      hA.creditCardRepository,
      hA.accountRepository,
      hA.currencyRepository,
      hA.systemAccountService,
      hA.userCurrencyService,
    );
    const planA = new CreateInstallmentPlanUseCase(
      hA.txManager,
      hA.creditCardRepository,
      hA.accountRepository,
      hA.systemAccountService,
      hA.userCurrencyService,
    );
    const closeA = new CloseOrAdjustStatementUseCase(
      hA.txManager,
      hA.creditCardRepository,
      hA.accountRepository,
      hA.systemAccountService,
      hA.userCurrencyService,
    );

    const cardA = await createA.execute(
      hA.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa CatchUp A',
        currencyId: hA.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2025-05-01',
        openingBalance: 100000,
      }),
    );
    await planA.execute(
      hA.userId,
      cardA.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan A',
        purchaseDate: '2025-05-10',
        categoryAccountId: hA.expAccId,
        totalCapital: 600000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2025-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 25000,
      }),
    );

    const afterCatchupA = await closeA.execute(
      hA.userId,
      cardA.card.id,
      '2025-08',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2025-08-24',
        dueDate: '2025-09-10',
        balanceAdjustment: {
          bankTotal: 750000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
        },
        catchUpOlderPending: true,
      }),
    );
    const junA = afterCatchupA.cycles.find((c) => c.period === '2025-06');
    const julA = afterCatchupA.cycles.find((c) => c.period === '2025-07');
    expect(junA?.derivedStatus).toBe('CLOSED_BY_CATCHUP');
    expect(julA?.derivedStatus).toBe('CLOSED_BY_CATCHUP');
    expect(afterCatchupA.selectedCycle.totalStatement).toBe(750000);
    expect(afterCatchupA.selectedCycle.unpostedInstallmentInterest).toBe(0);
    const instsA = afterCatchupA.installmentPlans[0].installments;
    expect(
      instsA.filter((i) => i.targetStatementPeriod < '2025-08').every((i) => i.absorbedByCatchup),
    ).toBe(true);
    expect(
      Boolean(instsA.find((i) => i.targetStatementPeriod === '2025-08')?.interestTransactionId),
    ).toBe(true);

    // Case B: NO bankTotal posts skipped A1 interests automatically on skipped closing dates
    const hB = createInMemoryCardHarness();
    const createB = new CreateCreditCardUseCase(
      hB.txManager,
      hB.creditCardRepository,
      hB.accountRepository,
      hB.currencyRepository,
      hB.systemAccountService,
      hB.userCurrencyService,
    );
    const planB = new CreateInstallmentPlanUseCase(
      hB.txManager,
      hB.creditCardRepository,
      hB.accountRepository,
      hB.systemAccountService,
      hB.userCurrencyService,
    );
    const closeB = new CloseOrAdjustStatementUseCase(
      hB.txManager,
      hB.creditCardRepository,
      hB.accountRepository,
      hB.systemAccountService,
      hB.userCurrencyService,
    );

    const cardB = await createB.execute(
      hB.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa CatchUp B',
        currencyId: hB.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2025-05-01',
        openingBalance: 100000,
      }),
    );
    await planB.execute(
      hB.userId,
      cardB.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan B',
        purchaseDate: '2025-05-10',
        categoryAccountId: hB.expAccId,
        totalCapital: 600000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2025-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 25000,
      }),
    );

    const afterCatchupB = await closeB.execute(
      hB.userId,
      cardB.card.id,
      '2025-08',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2025-08-24',
        dueDate: '2025-09-10',
        catchUpOlderPending: true,
      }),
    );
    expect(afterCatchupB.selectedCycle.unpostedInstallmentInterest).toBe(0);
    // 100k opening + 600k capital + 3 * 25k A1 interests posted = 775,000
    expect(afterCatchupB.selectedCycle.totalStatement).toBe(775000);
    expect(
      afterCatchupB.installmentPlans[0].installments.every(
        (i) => Boolean(i.interestTransactionId) && !i.absorbedByCatchup,
      ),
    ).toBe(true);
  });
});
