import { Account } from '@/accounts/domain/models/account.model';
import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

function makeUseCases(h: ReturnType<typeof createInMemoryCardHarness>) {
  return {
    createUc: new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    ),
    planUc: new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    ),
    closeUc: new CloseOrAdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    ),
  };
}

describe('CloseOrAdjustStatementUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('closes statement with A1 interest override, compound closing charges & balance adjustment, then recalculates later closed statements on re-edit', async () => {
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

    // Re-edit Sep 2026 changing closing charge from 20k to 30k => Oct stays CLOSED and recalculates silently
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
    expect(octAfterReedit?.derivedStatus).toBe('CLOSED');
    expect(octAfterReedit?.totalStatement).toBe(2160000);
    expect(reeditedSep.card.totalDebt).toBe(2160000);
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
      hA.creditCardReadService,
    );
    const planA = new CreateInstallmentPlanUseCase(
      hA.txManager,
      hA.creditCardRepository,
      hA.accountRepository,
      hA.systemAccountService,
      hA.userCurrencyService,
      hA.creditCardReadService,
    );
    const closeA = new CloseOrAdjustStatementUseCase(
      hA.txManager,
      hA.creditCardRepository,
      hA.accountRepository,
      hA.systemAccountService,
      hA.userCurrencyService,
      hA.creditCardReadService,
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
      hB.creditCardReadService,
    );
    const planB = new CreateInstallmentPlanUseCase(
      hB.txManager,
      hB.creditCardRepository,
      hB.accountRepository,
      hB.systemAccountService,
      hB.userCurrencyService,
      hB.creditCardReadService,
    );
    const closeB = new CloseOrAdjustStatementUseCase(
      hB.txManager,
      hB.creditCardRepository,
      hB.accountRepository,
      hB.systemAccountService,
      hB.userCurrencyService,
      hB.creditCardReadService,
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

  it('validates period format, missing/archived card, and closing date ordering against adjacent closed statements', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, closeUc } = makeUseCases(h);
    const baseDto = CloseOrAdjustStatementRequestSchema.parse({
      closingDate: '2026-10-24',
      dueDate: '2026-11-10',
      catchUpOlderPending: false,
    });

    await expect(
      closeUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', '2026-13', baseDto),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      closeUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', '2026-10', baseDto),
    ).rejects.toThrow(EntityNotFoundException);

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Order',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    // Save an open statement in 2026-08 (must be skipped by validateClosingDateOrder)
    await h.creditCardRepository.saveStatement({
      creditCardId: cardRes.card.id,
      statementPeriod: '2026-08',
      closingDate: '2026-08-24',
      dueDate: '2026-09-10',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: [],
      closingChargesTransactionId: null,
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: null,
      closedAt: null,
      closedByCatchup: false,
    });

    // Close 2026-09 and 2026-11
    await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-24',
        dueDate: '2026-10-10',
        catchUpOlderPending: false,
      }),
    );
    await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-11',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-11-24',
        dueDate: '2026-12-10',
        catchUpOlderPending: false,
      }),
    );

    // Closing 2026-10 on or before 2026-09 closingDate fails
    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-10',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Closing 2026-10 on or after 2026-11 closingDate fails
    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-10',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-11-24',
          dueDate: '2026-12-10',
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Inactive card -> rejects closing
    const stored = h.cards.get(cardRes.card.id)!;
    h.cards.set(cardRes.card.id, { ...stored, status: 'INACTIVE' });
    await expect(closeUc.execute(h.userId, cardRes.card.id, '2026-10', baseDto)).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('handles negative/zero closing charges, invalid charge accounts, and all balance adjustment counterpart validations', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, closeUc } = makeUseCases(h);
    const inactiveId = '77777777-7777-4777-8777-777777777777';
    const controlId = '88888888-8888-4888-8888-888888888888';
    const incomeId = '99999999-9999-4999-8999-999999999999';
    h.accounts.set(
      inactiveId,
      new Account(inactiveId, h.userId, 'Inactiva', 'EXPENSE', h.pygId, null, 'INACTIVE', false),
    );
    h.accounts.set(
      controlId,
      new Account(
        controlId,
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
        'LOAN',
      ),
    );
    h.accounts.set(
      incomeId,
      new Account(incomeId, h.userId, 'Ingresos', 'INCOME', h.pygId, null, 'ACTIVE', false),
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Charges',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-09-01',
        openingBalance: 100000,
      }),
    );

    // Invalid closing charge account (inactive)
    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-09',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          closingCharges: [{ concept: 'Bad', expenseAccountId: inactiveId, amount: 1000 }],
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Negative closing charge (discount) + tiny charge that rounds to 0 on PYG
    const closedWithDiscount = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-24',
        dueDate: '2026-10-10',
        closingCharges: [
          { concept: 'Descuento', expenseAccountId: h.expAccId, amount: -25000 },
          { concept: 'Tiny', expenseAccountId: h.expAccId, amount: 0.0001 },
        ],
        catchUpOlderPending: false,
      }),
    );
    expect(closedWithDiscount.selectedCycle.totalStatement).toBe(75000);

    // Invalid adjustment counterparts
    const missingId = '12121212-1212-4121-8121-121212121212';
    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-09',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          balanceAdjustment: {
            bankTotal: 80000,
            counterpartType: 'CASH_TRANSFER',
            counterpartAccountId: missingId,
          },
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(EntityNotFoundException);

    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-09',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          balanceAdjustment: {
            bankTotal: 80000,
            counterpartType: 'CASH_TRANSFER',
            counterpartAccountId: controlId,
          },
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-09',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          balanceAdjustment: {
            bankTotal: 80000,
            counterpartType: 'CASH_TRANSFER',
            counterpartAccountId: h.expAccId,
          },
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      closeUc.execute(
        h.userId,
        cardRes.card.id,
        '2026-09',
        CloseOrAdjustStatementRequestSchema.parse({
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          balanceAdjustment: {
            bankTotal: 80000,
            counterpartType: 'CATEGORY',
            counterpartAccountId: h.bankAccId,
          },
          catchUpOlderPending: false,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Valid missing counterpartAccountId via bypass schema check
    await expect(
      closeUc.execute(h.userId, cardRes.card.id, '2026-09', {
        closingDate: '2026-09-24',
        dueDate: '2026-10-10',
        catchUpOlderPending: false,
        balanceAdjustment: {
          bankTotal: 80000,
          counterpartType: 'CATEGORY',
        },
      } as never),
    ).rejects.toThrow();

    // Valid CASH_TRANSFER negative delta (bankTotal < calculated)
    const closedNegAdj = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-24',
        dueDate: '2026-10-10',
        balanceAdjustment: {
          bankTotal: 50000,
          counterpartType: 'CASH_TRANSFER',
          counterpartAccountId: h.bankAccId,
        },
        catchUpOlderPending: false,
      }),
    );
    expect(closedNegAdj.selectedCycle.totalStatement).toBe(50000);

    // Re-close with valid CATEGORY (INCOME) deletes previous balanceAdjustmentTransactionId
    const closedCatAdj = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-24',
        dueDate: '2026-10-10',
        balanceAdjustment: {
          bankTotal: 120000,
          counterpartType: 'CATEGORY',
          counterpartAccountId: incomeId,
        },
        catchUpOlderPending: false,
      }),
    );
    expect(closedCatAdj.selectedCycle.totalStatement).toBe(120000);
  });

  it('updates existing open next statement, skips zero interest, uses explicit interest account, and catches up existing open statement', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, planUc, closeUc } = makeUseCases(h);

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Next',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-06-01',
        openingBalance: 100000,
      }),
    );

    // Create two plans: one with explicit interest account, one without (uses default cached across 2 insts)
    await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Explicit',
        purchaseDate: '2026-06-05',
        categoryAccountId: h.expAccId,
        interestExpenseAccountId: h.intExpAccId,
        totalCapital: 200000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 10000,
      }),
    );
    const withZeroPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Zero',
        purchaseDate: '2026-06-06',
        categoryAccountId: h.expAccId,
        totalCapital: 200000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 15000,
      }),
    );
    const zeroInst = withZeroPlan.installmentPlans.find((p) => p.description === 'Plan Zero')!
      .installments[0];

    // Pre-create open statement for 2026-07 so both nextClosingDate update & catch-up existingOldSt branch hit
    await h.creditCardRepository.saveStatement({
      creditCardId: cardRes.card.id,
      statementPeriod: '2026-07',
      closingDate: '2026-07-24',
      dueDate: '2026-08-10',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: [],
      closingChargesTransactionId: null,
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: null,
      closedAt: null,
      closedByCatchup: false,
    });

    // Override zeroInst interest to 0 and set nextClosingDate/nextDueDate
    const closedJun = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-06',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-06-24',
        dueDate: '2026-07-10',
        nextClosingDate: '2026-07-25',
        nextDueDate: '2026-08-11',
        installmentInterestOverrides: [{ installmentId: zeroInst.id, interestAmount: 0 }],
        catchUpOlderPending: false,
      }),
    );
    expect(closedJun.cycles.find((c) => c.period === '2026-07')?.closingDate).toBe('2026-07-25');

    // Close 2026-08 catching up the existing open 2026-07 statement row
    const closedAug = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-08',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-08-24',
        dueDate: '2026-09-10',
        catchUpOlderPending: true,
      }),
    );
    expect(closedAug.cycles.find((c) => c.period === '2026-07')?.derivedStatus).toBe(
      'CLOSED_BY_CATCHUP',
    );
  });
});
