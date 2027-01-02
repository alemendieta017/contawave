import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('CreditCardDueInterestService', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-26T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function setup() {
    const h = createInMemoryCardHarness();
    const service = new CreditCardDueInterestService(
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
      service,
    );
    return { h, service, createCardUc, createPlanUc };
  }

  it('fast-paths without opening a transaction or advisory lock when no pending interests exist', async () => {
    const { h, service } = setup();

    const count = await service.ensureUpToDateForUser(h.userId, 0);

    expect(count).toBe(0);
    expect(h.creditCardRepository.hasPendingInstallmentInterestsForUser).toHaveBeenCalledWith(
      h.userId,
    );
    expect(h.txManager.runInTransaction).not.toHaveBeenCalled();
    expect(h.creditCardRepository.acquireDueInterestUserLock).not.toHaveBeenCalled();
  });

  it('materializes 4 past due installments with originModule MANUAL, skips 1 future, and is strictly idempotent even after deleting a posted tx', async () => {
    const { h, service, createCardUc } = setup();

    const cardRes = await createCardUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Ausencia',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
        openingDate: '2026-08-01',
      }),
      0,
    );
    const cardId = cardRes.card.id;

    // Seed a purchase plan with 4 due installments (Sep, Oct, Nov, Dec <= 2026-12-26) and 1 future (Jan 2027)
    const { transaction: purchaseTx } = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-09-05',
      description: 'Compra 5 cuotas',
      debitAccountId: h.expAccId,
      creditAccountId: cardRes.card.liabilityAccountId,
      amountBase: 500000,
      originModule: 'CREDIT_CARD',
      originEntityId: cardId,
    });

    const savedPlan = await h.creditCardRepository.saveInstallmentPlan({
      creditCardId: cardId,
      purchaseTransactionId: purchaseTx.id!,
      description: 'Laptop',
      categoryAccountId: h.expAccId,
      interestExpenseAccountId: h.intExpAccId,
      purchaseDate: '2026-09-05',
      totalCapital: 500000,
      startInstallmentNumber: 1,
      installmentsCount: 5,
      withInterest: true,
      isPreexisting: false,
      status: 'ACTIVE',
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
    });

    await h.creditCardRepository.saveInstallments([
      {
        planId: savedPlan.id,
        installmentNumber: 1,
        targetStatementPeriod: '2026-09',
        principalAmount: 100000,
        interestAmount: 10000,
        interestTransactionId: null,
        interestPostingState: 'PENDING',
        status: 'SCHEDULED',
      },
      {
        planId: savedPlan.id,
        installmentNumber: 2,
        targetStatementPeriod: '2026-10',
        principalAmount: 100000,
        interestAmount: 10000,
        interestTransactionId: null,
        interestPostingState: 'PENDING',
        status: 'SCHEDULED',
      },
      {
        planId: savedPlan.id,
        installmentNumber: 3,
        targetStatementPeriod: '2026-11',
        principalAmount: 100000,
        interestAmount: 10000,
        interestTransactionId: null,
        interestPostingState: 'PENDING',
        status: 'SCHEDULED',
      },
      {
        planId: savedPlan.id,
        installmentNumber: 4,
        targetStatementPeriod: '2026-12',
        principalAmount: 100000,
        interestAmount: 10000,
        interestTransactionId: null,
        interestPostingState: 'PENDING',
        status: 'SCHEDULED',
      },
      {
        planId: savedPlan.id,
        installmentNumber: 5,
        targetStatementPeriod: '2027-01',
        principalAmount: 100000,
        interestAmount: 10000,
        interestTransactionId: null,
        interestPostingState: 'PENDING',
        status: 'SCHEDULED',
      },
    ]);

    const firstRunCount = await service.ensureUpToDateForUser(h.userId, 0);
    expect(firstRunCount).toBe(4);
    expect(h.creditCardRepository.acquireDueInterestUserLock).toHaveBeenCalledWith(h.userId);

    const storedInstallments = Array.from(h.installments.values()).sort(
      (a, b) => a.installmentNumber - b.installmentNumber,
    );
    expect(storedInstallments.slice(0, 4).every((i) => i.interestPostingState === 'POSTED')).toBe(
      true,
    );
    expect(storedInstallments.slice(0, 4).every((i) => Boolean(i.interestTransactionId))).toBe(
      true,
    );
    expect(storedInstallments[4].interestPostingState).toBe('PENDING');
    expect(storedInstallments[4].interestTransactionId).toBeNull();

    // Verify posted transactions have exact closing dates and originModule MANUAL
    const postedDates = storedInstallments
      .slice(0, 4)
      .map((i) => h.transactions.get(i.interestTransactionId!)!);
    expect(postedDates.map((t) => t.accountingDate)).toEqual([
      '2026-09-24',
      '2026-10-24',
      '2026-11-24',
      '2026-12-24',
    ]);
    expect(postedDates.every((t) => t.originModule === 'MANUAL' && t.originEntityId === null)).toBe(
      true,
    );

    // Re-running does not duplicate
    const secondRunCount = await service.ensureUpToDateForUser(h.userId, 0);
    expect(secondRunCount).toBe(0);

    // Deleting one posted interest transaction leaves interestPostingState POSTED and never recreates it
    const deletedTxId = storedInstallments[0].interestTransactionId!;
    await h.systemAccountService.deleteTransactionWithBalances(h.userId, deletedTxId);
    const afterDeleteInst = h.installments.get(storedInstallments[0].id)!;
    expect(afterDeleteInst.interestTransactionId).toBeNull();
    expect(afterDeleteInst.interestPostingState).toBe('POSTED');

    const thirdRunCount = await service.ensureUpToDateForUser(h.userId, 0);
    expect(thirdRunCount).toBe(0);
    expect(h.installments.get(storedInstallments[0].id)!.interestTransactionId).toBeNull();
    expect(h.installments.get(storedInstallments[0].id)!.interestPostingState).toBe('POSTED');
  });

  it('never auto-posts onboarding SKIPPED installments and creates default interest account when plan has none', async () => {
    const { h, service, createCardUc } = setup();

    const cardRes = await createCardUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Onboarding',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-11-01',
        openingBalance: 1000000,
        nextClosingDate: '2026-12-26',
        nextDueDate: '2027-01-10',
        preexistingInstallments: [
          {
            description: 'TV Cuotas',
            startInstallmentNumber: 1,
            installmentsCount: 2,
            withInterest: true,
            principalPerInstallment: 200000,
            interestPerInstallment: 15000,
            firstStatementPeriod: '2026-11',
          },
        ],
      }),
      0,
    );

    const insts = Array.from(h.installments.values()).sort(
      (a, b) => a.installmentNumber - b.installmentNumber,
    );
    expect(insts[0].interestPostingState).toBe('SKIPPED');
    expect(insts[1].interestPostingState).toBe('PENDING');

    // Clear explicit interest account to cover default interest resolver path
    const plan = Array.from(h.plans.values())[0];
    h.plans.set(plan.id, { ...plan, interestExpenseAccountId: null });
    // Remove card explicit rate fallback check coverage
    const count = await service.ensureUpToDateForUser(h.userId, 0);
    expect(count).toBe(1);

    expect(h.installments.get(insts[0].id)!.interestPostingState).toBe('SKIPPED');
    expect(h.installments.get(insts[0].id)!.interestTransactionId).toBeNull();
    expect(h.installments.get(insts[1].id)!.interestPostingState).toBe('POSTED');
    expect(h.installments.get(insts[1].id)!.interestTransactionId).toBeTruthy();

    // Calling materializeDueInterestsForCardInCurrentTx when no candidates remain returns 0
    const refreshedCard = await h.creditCardRepository.findById(cardRes.card.id, h.userId);
    const noopCount = await service.materializeDueInterestsForCardInCurrentTx({
      userId: h.userId,
      card: refreshedCard!,
      todayIso: '2026-12-26',
      rateToBase: 1,
    });
    expect(noopCount).toBe(0);
  });

  it('returns 0 when candidate disappears after acquiring lock', async () => {
    const { h, service } = setup();
    h.creditCardRepository.hasPendingInstallmentInterestsForUser.mockResolvedValueOnce(true);
    h.creditCardRepository.findByUser.mockResolvedValueOnce([]);

    const count = await service.ensureUpToDateForUser(h.userId, 0);

    expect(count).toBe(0);
    expect(h.creditCardRepository.acquireDueInterestUserLock).toHaveBeenCalledWith(h.userId);
  });

  it('materializes pending custom charges idempotently when statement closes', async () => {
    const { h, service, createCardUc } = setup();
    const cardRes = await createCardUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Cargos',
        currencyId: h.pygId,
        defaultClosingDay: 25,
        defaultDueDay: 10,
        openingMode: 'NEW',
        openingDate: '2026-10-01',
        openingBalance: 0,
        nextClosingDate: '2026-10-25',
        nextDueDate: '2026-11-10',
        preexistingInstallments: [],
      }),
      0,
    );

    const planId = 'plan-chg-1';
    const instId = 'inst-chg-1';
    h.plans.set(planId, {
      id: planId,
      creditCardId: cardRes.card.id,
      purchaseTransactionId: 'tx-purch-1',
      description: 'Compra con cargo',
      categoryAccountId: h.expAccId,
      interestExpenseAccountId: h.intExpAccId,
      purchaseDate: '2026-10-05',
      totalCapital: 100000,
      startInstallmentNumber: 1,
      installmentsCount: 1,
      withInterest: false,
      isPreexisting: false,
      status: 'ACTIVE',
      chargeRulesJson: [
        {
          clientKey: 'seg',
          name: 'Seguro',
          kind: 'fixed',
          value: 10000,
          included: true,
          expenseAccountId: h.expAccId,
          sortOrder: 0,
        },
      ],
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
    });
    h.installments.set(instId, {
      id: instId,
      planId,
      installmentNumber: 1,
      targetStatementPeriod: '2026-10',
      principalAmount: 100000,
      interestAmount: 0,
      interestTransactionId: null,
      interestPostingState: 'SKIPPED',
      chargesJson: { seg: 10000 },
      chargesTransactionIdsJson: {},
      manualOverridesJson: [],
      status: 'SCHEDULED',
    });

    const refreshed = await h.creditCardRepository.findById(cardRes.card.id, h.userId);
    const count = await service.materializeDueInterestsForCardInCurrentTx({
      userId: h.userId,
      card: refreshed!,
      todayIso: '2026-10-26',
      rateToBase: 1,
    });
    expect(count).toBe(1);
    const updatedInst = h.installments.get(instId)!;
    expect(updatedInst.chargesTransactionIdsJson?.seg).toBeTruthy();

    // Re-running is idempotent: no duplicate transaction posted
    const secondCount = await service.materializeDueInterestsForCardInCurrentTx({
      userId: h.userId,
      card: (await h.creditCardRepository.findById(cardRes.card.id, h.userId))!,
      todayIso: '2026-10-26',
      rateToBase: 1,
    });
    expect(secondCount).toBe(0);
  });
});
