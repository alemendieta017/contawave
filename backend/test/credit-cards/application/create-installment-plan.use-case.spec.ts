import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/create-installment-plan.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import {
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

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
    );
    const planUc = new CreateInstallmentPlanUseCase(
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
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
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
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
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
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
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

    // Simulate manual close of cycle 2027-01 (which owns opening date 2026-12-28) with a custom total
    const janSt = await h.creditCardRepository.findStatement(cardRes.card.id, '2027-01');
    expect(janSt).not.toBeNull();
    janSt!.closedAt = new Date('2027-01-18T15:00:00Z');
    janSt!.lastClosedTotal = 1234567;
    await h.creditCardRepository.saveStatement(janSt!);

    // Partial reclassification without cycleOverride on opening tx
    await planUc.execute(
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

    // Because 2026-12-28 belongs to cycle 2027-01 (closed manually), 2027-01 must be flagged needsReview
    const updatedJanSt = await h.creditCardRepository.findStatement(cardRes.card.id, '2027-01');
    expect(updatedJanSt?.needsReview).toBe(true);
  });
});
