import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { buildCreditCardPaymentPlanForCard } from '@/credit-cards/application/helpers/credit-card-payment-plan-builder.helper';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('credit-card-payment-plan-builder', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds 12-month payment plan using CreditCardBudgetQueryPort for Q2 warnings', async () => {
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

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa PYG',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 5000000,
        openingMode: 'EXISTING',
        openingDate: '2026-11-01',
        openingBalance: 1000000,
      }),
    );

    await h.creditCardRepository.savePaymentPlanItem({
      creditCardId: cardRes.card.id,
      duePeriod: '2026-12',
      plannedUsage: 3000000,
      plannedPayment: null,
    });
    h.setQ2Outflows({ '2026-12': 1500000 });

    const plan = await buildCreditCardPaymentPlanForCard(
      h.creditCardRepository,
      h.budgetQuery,
      h.userId,
      cardRes.card.id,
      {
        referenceDate: '2026-12-10',
        userCurrencyService: h.userCurrencyService,
      },
    );

    expect(h.budgetQuery.loadQ2BudgetOutflowsByPeriod).toHaveBeenCalledWith(
      h.userId,
      '2026-12',
      12,
    );
    expect(plan.rows).toHaveLength(12);
    expect(plan.warnings.some((w) => w.code === 'USAGE_EXCEEDS_Q2_BUDGET')).toBe(true);
  });

  it('throws EntityNotFoundException when card ID does not exist', async () => {
    const h = createInMemoryCardHarness();

    await expect(
      buildCreditCardPaymentPlanForCard(
        h.creditCardRepository,
        h.budgetQuery,
        h.userId,
        '00000000-0000-4000-8000-000000000000',
        { referenceDate: '2026-12-10' },
      ),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('accepts hydrated card directly with explicit rateToBase and excludes structural/cash/adjustment transactions', async () => {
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

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Direct',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: null,
        openingMode: 'EXISTING',
        openingDate: '2026-10-01',
        openingBalance: 500000,
      }),
    );

    const liabId = cardRes.card.liabilityAccountId;
    const txPurchase = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-10',
      description: 'Compra 1 pago',
      debitAccountId: h.expAccId,
      creditAccountId: liabId,
      amountBase: 200000,
      originModule: 'MANUAL',
    });
    const txRefund = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-12',
      description: 'Devolución',
      debitAccountId: liabId,
      creditAccountId: h.expAccId,
      amountBase: 50000,
      originModule: 'MANUAL',
    });
    await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-15',
      description: 'Pago tarjeta',
      debitAccountId: liabId,
      creditAccountId: h.bankAccId,
      amountBase: 100000,
      originModule: 'MANUAL',
    });
    await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-16',
      description: 'Ajuste saldo',
      debitAccountId: h.capitalAccId,
      creditAccountId: liabId,
      amountBase: 25000,
      originModule: 'BALANCE_ADJUSTMENT',
    });
    const txCharge = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-24',
      description: 'Cargo cierre',
      debitAccountId: h.expAccId,
      creditAccountId: liabId,
      amountBase: 15000,
      originModule: 'CREDIT_CARD',
    });
    const txAdj = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-24',
      description: 'Ajuste cierre',
      debitAccountId: h.capitalAccId,
      creditAccountId: liabId,
      amountBase: 5000,
      originModule: 'CREDIT_CARD',
    });
    const txPlanPurchase = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-10-05',
      description: 'Plan preexistente',
      debitAccountId: h.expAccId,
      creditAccountId: liabId,
      amountBase: 300000,
      originModule: 'CREDIT_CARD',
    });
    const txInterest = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-24',
      description: 'Interés cuota',
      debitAccountId: h.intExpAccId,
      creditAccountId: liabId,
      amountBase: 10000,
      originModule: 'CREDIT_CARD',
    });
    const txDecayFee = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-20',
      description: 'Comisión decaimiento',
      debitAccountId: h.intExpAccId,
      creditAccountId: liabId,
      amountBase: 8000,
      originModule: 'CREDIT_CARD',
    });
    const txPlanRefund = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-11-20',
      description: 'Reintegro plan',
      debitAccountId: liabId,
      creditAccountId: h.expAccId,
      amountBase: 10000,
      originModule: 'CREDIT_CARD',
    });

    await h.creditCardRepository.saveStatement({
      creditCardId: cardRes.card.id,
      statementPeriod: '2026-11',
      closingDate: '2026-11-24',
      dueDate: '2026-12-10',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: [],
      closingChargesTransactionId: txCharge.transaction.id!,
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: txAdj.transaction.id!,
      closedAt: new Date('2026-11-24T12:00:00Z'),
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: 500000,
    });

    const savedPlan = await h.creditCardRepository.saveInstallmentPlan({
      creditCardId: cardRes.card.id,
      purchaseTransactionId: txPlanPurchase.transaction.id!,
      description: 'Plan Largo',
      categoryAccountId: h.expAccId,
      interestExpenseAccountId: h.intExpAccId,
      purchaseDate: '2026-10-05',
      totalCapital: 300000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      withInterest: true,
      isPreexisting: true,
      status: 'ACTIVE',
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: txDecayFee.transaction.id!,
      refundTransactionId: txPlanRefund.transaction.id!,
      terminationSnapshotJson: null,
    });

    await h.creditCardRepository.saveInstallments([
      {
        planId: savedPlan.id,
        installmentNumber: 1,
        targetStatementPeriod: '2026-11',
        principalAmount: 150000,
        interestAmount: 10000,
        interestTransactionId: txInterest.transaction.id!,
        absorbedByCatchup: false,
        status: 'SCHEDULED',
      },
      {
        planId: savedPlan.id,
        installmentNumber: 2,
        targetStatementPeriod: '2027-06',
        principalAmount: 150000,
        interestAmount: 0,
        interestTransactionId: null,
        absorbedByCatchup: false,
        status: 'SCHEDULED',
      },
    ]);

    await h.creditCardRepository.savePaymentPlanItem({
      creditCardId: cardRes.card.id,
      duePeriod: '2026-12',
      plannedUsage: 0,
      plannedPayment: 200000,
    });

    // Ensure transactions are present and add a zero-amount entry to test tolerance branch
    h.transactions.set('tx-zero', {
      id: 'tx-zero',
      userId: h.userId,
      accountingDate: '2026-11-18',
      description: 'Movimiento cero',
      originModule: 'MANUAL',
      entries: [
        { accountId: liabId, entryType: 'CREDIT', amount: 0, amountBase: 0, rateAtDate: 1 },
        { accountId: h.expAccId, entryType: 'DEBIT', amount: 0, amountBase: 0, rateAtDate: 1 },
      ],
    });
    expect(txPurchase.transaction.id).toBeDefined();
    expect(txRefund.transaction.id).toBeDefined();

    const hydratedCard = await h.creditCardRepository.findById(cardRes.card.id, h.userId);
    const plan = await buildCreditCardPaymentPlanForCard(
      h.creditCardRepository,
      h.budgetQuery,
      h.userId,
      hydratedCard!,
      {
        monthsCount: 3,
        rateToBase: 1,
        referenceDate: '2026-12-10',
      },
    );

    expect(plan.rows).toHaveLength(3);
    expect(plan.creditLimit).toBeNull();
    expect(plan.rows[0].plannedPayment).toBe(200000);
    expect(plan.summary.totalPlannedPaymentsNative).toBeGreaterThan(0);
  });

  it('uses default options and handles card missing optional currency, statements and plans', async () => {
    const h = createInMemoryCardHarness();
    const cardRes = await new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    ).execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Minimal',
        currencyId: h.pygId,
        defaultClosingDay: 20,
        defaultDueDay: 5,
        openingMode: 'NEW',
      }),
    );

    const rawCard = await h.creditCardRepository.findById(cardRes.card.id, h.userId);
    const minimalCard = {
      ...rawCard!,
      currency: undefined,
      statements: undefined,
      installmentPlans: undefined,
    };

    const plan = await buildCreditCardPaymentPlanForCard(
      h.creditCardRepository,
      h.budgetQuery,
      h.userId,
      minimalCard,
    );

    expect(plan.currencyCode).toBe('PYG');
    expect(plan.rows).toHaveLength(12);
  });
});
