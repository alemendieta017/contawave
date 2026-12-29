import { Account } from '@/accounts/domain/models/account.model';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import {
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

function makePlanUseCases(h: ReturnType<typeof createInMemoryCardHarness>) {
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
  };
}

describe('CreateInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates N-installment plan with grace & A1 interest (does NOT post interest on purchase day)', async () => {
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

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Itaú',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 8000000,
        openingMode: 'NEW',
      }),
    );

    const afterPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Notebook Pro',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 3000000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2027-01', // +30d grace
        withInterest: true,
        interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
        totalInstallmentAmount: 1100000,
        isPreexisting: false,
      }),
    );

    expect(afterPlan.installmentPlans).toHaveLength(1);
    const plan = afterPlan.installmentPlans[0];
    expect(plan.installments.every((i) => i.interestTransactionId === null)).toBe(true);
    expect(plan.installments[0].interestAmount).toBe(100000);
    // Only 1 purchase transaction was posted (for capital 3M, zero interest posted yet)
    expect(h.transactions.size).toBe(1);
    expect(afterPlan.card.availableCredit).toBe(5000000);
  });

  it('reclassifies USD opening balance atomically after FX rate change and month jump preserving original date and historical base amount', async () => {
    const h = createInMemoryCardHarness();
    const usdId = '99999999-9999-4999-8999-999999999999';
    h.currencies.set(usdId, {
      id: usdId,
      code: 'USD',
      name: 'Dólar',
      symbol: 'u$s',
      rateToBase: 7500,
      defaultRateToUsd: 1,
      isBase: false,
      decimalPlaces: 2,
    });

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

    jest.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    const cardRes = await createUc.execute(h.userId, {
      name: 'Visa USD',
      currencyId: usdId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1000, // 1000 USD @ 7500 = 7,500,000 PYG
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    const liabId = cardRes.card.liabilityAccountId;
    const sumLiabBase = () =>
      Array.from(h.transactions.values()).reduce((sum, tx) => {
        for (const e of tx.entries) {
          if (e.accountId === liabId) {
            sum += e.entryType === 'CREDIT' ? Number(e.amountBase) : -Number(e.amountBase);
          }
        }
        return sum;
      }, 0);
    const sumLiabNative = () =>
      Array.from(h.transactions.values()).reduce((sum, tx) => {
        for (const e of tx.entries) {
          if (e.accountId === liabId) {
            sum += e.entryType === 'CREDIT' ? Number(e.amount) : -Number(e.amount);
          }
        }
        return sum;
      }, 0);

    expect(sumLiabNative()).toBe(1000);
    expect(sumLiabBase()).toBe(7500000);

    // Jump to January 2027 and change FX rate to 8000 PYG/USD
    jest.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    h.currencies.get(usdId)!.rateToBase = 8000;

    // Reclassify 400 USD (200 in 2026-12 + 200 in 2027-01)
    const afterReclass = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Vuelo',
        purchaseDate: '2027-01-10',
        totalCapital: 400,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-12',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
        installments: [
          {
            installmentNumber: 1,
            targetStatementPeriod: '2026-12',
            principalAmount: 200,
            interestAmount: 0,
          },
          {
            installmentNumber: 2,
            targetStatementPeriod: '2027-01',
            principalAmount: 200,
            interestAmount: 0,
          },
        ],
      }),
    );

    // Net liability in BOTH native USD and base PYG MUST be 100% unchanged!
    expect(sumLiabNative()).toBe(1000);
    expect(sumLiabBase()).toBe(7500000);
    expect(afterReclass.card.openingBalanceRemaining).toBe(600);
    expect(afterReclass.installmentPlans[0].purchaseDate).toBe('2026-12-19');
    expect(afterReclass.installmentPlans[0].installments[0].absorbedByCatchup).toBe(true);

    // Reject excess reclassification > 600 USD
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          description: 'Exceso',
          purchaseDate: '2027-01-10',
          totalCapital: 700,
          startInstallmentNumber: 1,
          installmentsCount: 1, // single remaining installment allowed for preexisting!
          firstStatementPeriod: '2027-01',
          isPreexisting: true,
          reclassifyFromOpeningBalance: true,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Full remaining reclassification of 600 USD in 1 single installment clears openingTransactionId
    const afterFull = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Última cuota',
        purchaseDate: '2027-01-10',
        totalCapital: 600,
        startInstallmentNumber: 3,
        installmentsCount: 3,
        firstStatementPeriod: '2027-01',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );
    expect(afterFull.card.openingTransactionId).toBeNull();
    expect(sumLiabNative()).toBe(1000);
    expect(sumLiabBase()).toBe(7500000);
  });

  it('uses cycle windows when checking hasOtherTx on full opening balance reclassification', async () => {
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

    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    const cardRes = await createUc.execute(h.userId, {
      name: 'Visa Ciclo',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1000000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // Purchase dated 2026-12-20 belongs to open cycle 2027-01 (after closed 2026-12-18 closing date)
    await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-12-20',
      description: 'Compra posterior al cierre',
      debitAccountId: h.expAccId,
      creditAccountId: cardRes.card.liabilityAccountId,
      amountBase: 250000,
      originModule: 'MANUAL',
      originEntityId: null,
    });

    // Reclassify 100% of opening balance into open cycle 2027-01
    const afterFull = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Reclasif completa',
        purchaseDate: '2026-12-28',
        totalCapital: 1000000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2027-01',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );

    // Closed opening statement 2026-12 had NO other tx in its cycle window, so it must be deleted cleanly
    expect(afterFull.cycles.find((c) => c.period === '2026-12')).toBeUndefined();
    expect(afterFull.card.openingTransactionId).toBeNull();
  });

  it('resolves openingPeriod via cycle windows when no cycleOverride exists (Branch B2 closed manually)', async () => {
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

    // Branch B2: nextClosingDate 2027-01-18 >= today (2026-12-28) and <= nextDueDate (2027-02-06)
    const cardRes = await createUc.execute(h.userId, {
      name: 'Visa B2',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'EXISTING',
      openingBalance: 1000000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // Simulate manual close of cycle 2027-01 (which owns opening date 2026-12-28)
    const janSt = await h.creditCardRepository.findStatement(cardRes.card.id, '2027-01');
    expect(janSt).not.toBeNull();
    janSt!.closedAt = new Date('2027-01-18T15:00:00Z');
    await h.creditCardRepository.saveStatement(janSt!);

    // Partial reclassification without cycleOverride on opening tx
    const afterReclass = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Cuota reclasificada',
        purchaseDate: '2027-01-20',
        totalCapital: 400000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2027-02',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );

    // 2027-01 stays CLOSED and recalculates its totalStatement automatically
    const updatedJanCycle = afterReclass.cycles.find((c) => c.period === '2027-01');
    expect(updatedJanCycle?.derivedStatus).toBe('CLOSED');
    expect(updatedJanCycle?.totalStatement).toBe(600000);
  });

  it('validates card status, missing card, interest amount mode, and category account restrictions', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, planUc } = makePlanUseCases(h);
    const basePlan = {
      description: 'Compra',
      purchaseDate: '2026-12-01',
      categoryAccountId: h.expAccId,
      totalCapital: 1000000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      firstStatementPeriod: '2026-12',
    };

    await expect(
      planUc.execute(h.userId, '00000000-0000-4000-8000-000000000000', {
        ...basePlan,
        withInterest: false,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 0,
        isPreexisting: false,
        reclassifyFromOpeningBalance: false,
      }),
    ).rejects.toThrow(EntityNotFoundException);

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Valid',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    // TOTAL_INSTALLMENT_AMOUNT missing amount
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          ...basePlan,
          withInterest: true,
          interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // TOTAL_INSTALLMENT_AMOUNT less than avgPrincipal (500k)
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          ...basePlan,
          withInterest: true,
          interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
          totalInstallmentAmount: 400000,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Category not found / inactive / cash / INCOME
    const inactiveId = '77777777-7777-4777-8777-777777777777';
    const incomeId = '88888888-8888-4888-8888-888888888888';
    h.accounts.set(
      inactiveId,
      new Account(inactiveId, h.userId, 'Inactiva', 'EXPENSE', h.pygId, null, 'INACTIVE', false),
    );
    h.accounts.set(
      incomeId,
      new Account(incomeId, h.userId, 'Ingreso', 'INCOME', h.pygId, null, 'ACTIVE', false),
    );

    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          ...basePlan,
          categoryAccountId: '12121212-1212-4121-8121-121212121212',
        }),
      ),
    ).rejects.toThrow(EntityNotFoundException);

    for (const badId of [inactiveId, h.bankAccId, incomeId]) {
      await expect(
        planUc.execute(
          h.userId,
          cardRes.card.id,
          CreateCreditCardInstallmentPlanRequestSchema.parse({
            ...basePlan,
            categoryAccountId: badId,
          }),
        ),
      ).rejects.toThrow(DomainValidationException);
    }

    // Reclassify fails when card has no openingTransactionId
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          ...basePlan,
          isPreexisting: true,
          reclassifyFromOpeningBalance: true,
          installmentsCount: 1,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);

    // Inactive card rejects new plan
    const stored = h.cards.get(cardRes.card.id)!;
    h.cards.set(cardRes.card.id, { ...stored, status: 'INACTIVE' });
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse(basePlan),
      ),
    ).rejects.toThrow(DomainValidationException);
  });

  it('handles missing original opening tx, untouched reclass in opening period, non-untouched full reclass, other tx in opening period, and closed statement flagging', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, planUc } = makePlanUseCases(h);
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));

    const cardRes = await createUc.execute(h.userId, {
      name: 'Visa Reclass Edge',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1000000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // Missing originalOpeningTx throws
    const origOpeningId = cardRes.card.openingTransactionId!;
    const savedOpeningTx = h.transactions.get(origOpeningId)!;
    h.transactions.delete(origOpeningId);
    await expect(
      planUc.execute(
        h.userId,
        cardRes.card.id,
        CreateCreditCardInstallmentPlanRequestSchema.parse({
          description: 'Fail tx',
          purchaseDate: '2026-12-28',
          totalCapital: 200000,
          startInstallmentNumber: 1,
          installmentsCount: 1,
          firstStatementPeriod: '2027-01',
          isPreexisting: true,
          reclassifyFromOpeningBalance: true,
        }),
      ),
    ).rejects.toThrow(DomainValidationException);
    h.transactions.set(origOpeningId, savedOpeningTx);

    // Non-reclassifying plan hitting closed 2026-12 keeps it CLOSED and recalculates silently
    const afterNormalPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Normal',
        purchaseDate: '2026-12-28',
        categoryAccountId: h.expAccId,
        totalCapital: 300000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-12',
      }),
    );
    const decAfterNormal = afterNormalPlan.cycles.find((c) => c.period === '2026-12');
    expect(decAfterNormal?.derivedStatus).toBe('CLOSED');
    expect(decAfterNormal?.totalStatement).toBe(1150000);

    // Make opening statement look non-untouched via closingChargesJson and do full reclass -> stays CLOSED (not deleted)
    const stDec = await h.creditCardRepository.findStatement(cardRes.card.id, '2026-12');
    await h.creditCardRepository.saveStatement({
      ...stDec!,
      closingChargesJson: [
        {
          id: 'c1',
          concept: 'Fee',
          expenseAccountId: h.expAccId,
          expenseAccountName: 'G',
          amount: 1000,
        },
      ],
    });
    const afterFullReclass = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Full Reclass NonUntouched',
        purchaseDate: '2026-12-28',
        totalCapital: 1000000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2027-01',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );
    expect(await h.creditCardRepository.findStatement(cardRes.card.id, '2026-12')).not.toBeNull();
    expect(afterFullReclass.cycles.find((c) => c.period === '2026-12')?.derivedStatus).toBe(
      'CLOSED',
    );
  });

  it('keeps untouched closed opening statement when full reclass lands in opening period or another tx exists in that period', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, planUc } = makePlanUseCases(h);
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));

    const card1 = await createUc.execute(h.userId, {
      name: 'Visa Full Same Period',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    const res1 = await planUc.execute(
      h.userId,
      card1.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Reclass in 2026-12',
        purchaseDate: '2026-12-28',
        totalCapital: 500000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2026-12',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );
    const st1 = await h.creditCardRepository.findStatement(card1.card.id, '2026-12');
    expect(st1).not.toBeNull();
    expect(res1.cycles.find((c) => c.period === '2026-12')?.totalStatement).toBe(500000);

    const card2 = await createUc.execute(h.userId, {
      name: 'Visa Full Other Tx',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-12-10',
      description: 'Compra en ciclo 2026-12',
      debitAccountId: h.expAccId,
      creditAccountId: card2.card.liabilityAccountId,
      amountBase: 100000,
      originModule: 'MANUAL',
    });
    const res2 = await planUc.execute(
      h.userId,
      card2.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Reclass in 2027-01',
        purchaseDate: '2026-12-28',
        totalCapital: 500000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2027-01',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );
    const st2 = await h.creditCardRepository.findStatement(card2.card.id, '2026-12');
    expect(st2).not.toBeNull();
    expect(res2.cycles.find((c) => c.period === '2026-12')?.derivedStatus).toBe('CLOSED');
    expect(res2.cycles.find((c) => c.period === '2026-12')?.totalStatement).toBe(100000);
  });

  it('deletes untouched onboarding opening statement when 100% of opening balance is reclassified into future installments', async () => {
    const h = createInMemoryCardHarness();
    const { createUc, planUc } = makePlanUseCases(h);
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));

    const card = await createUc.execute(h.userId, {
      name: 'Visa Full Future Reclass',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    const openingSt = await h.creditCardRepository.findStatement(card.card.id, '2026-12');
    expect(openingSt).not.toBeNull();

    await planUc.execute(
      h.userId,
      card.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Reclass 100% future',
        purchaseDate: '2026-12-28',
        totalCapital: 500000,
        startInstallmentNumber: 1,
        installmentsCount: 1,
        firstStatementPeriod: '2027-01',
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      }),
    );

    expect(h.creditCardRepository.deleteStatement).toHaveBeenCalledWith(openingSt!.id);
    expect(await h.creditCardRepository.findStatement(card.card.id, '2026-12')).toBeNull();
  });
});
