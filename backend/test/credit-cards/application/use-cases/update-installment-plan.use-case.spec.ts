import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { AdjustStatementUseCase } from '@/credit-cards/application/use-cases/adjust-statement.use-case';
import { CancelPendingInstallmentsUseCase } from '@/credit-cards/application/use-cases/cancel-pending-installments.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { UpdateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/update-installment-plan.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('UpdateInstallmentPlanUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const setup = () => {
    const h = createInMemoryCardHarness();
    const dueInterestService = new CreditCardDueInterestService(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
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
      dueInterestService,
    );
    const adjustUc = new AdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
      dueInterestService,
    );
    const updatePlanUc = new UpdateInstallmentPlanUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const cancelUc = new CancelPendingInstallmentsUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    return { h, createUc, planUc, adjustUc, updatePlanUc, cancelUc };
  };

  it('preserves installmentsCount = 12 for preexisting plan (start=4, 0 locked), allows skipping months, and keeps locked rows immutable', async () => {
    const { h, createUc, planUc, adjustUc, updatePlanUc } = setup();
    const card = await createUc.execute(h.userId, {
      name: 'Visa Itaú',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    // Preexisting plan 4/12 (9 pending installments x 200k = 1.8M)
    const created = await planUc.execute(h.userId, card.card.id, {
      description: 'Heladera',
      purchaseDate: '2026-12-20',
      totalCapital: 1800000,
      startInstallmentNumber: 4,
      installmentsCount: 12,
      firstStatementPeriod: '2027-01',
      withInterest: false,
      interestInputMode: 'PER_INSTALLMENT',
      interestAmountPerInstallment: 0,
      isPreexisting: true,
      reclassifyFromOpeningBalance: false,
    });
    const planId = created.installmentPlans[0].id;

    // Edit with 0 locked rows, skipping 2027-03 (2027-02 -> 2027-04), keeping same 1.8M pending principal
    const updatedPre = await updatePlanUc.execute(h.userId, card.card.id, planId, {
      description: 'Heladera Samsung',
      pendingInstallments: [
        {
          installmentNumber: 4,
          targetStatementPeriod: '2027-01',
          principalAmount: 300000,
          interestAmount: 0,
        },
        {
          installmentNumber: 5,
          targetStatementPeriod: '2027-02',
          principalAmount: 300000,
          interestAmount: 0,
        },
        {
          installmentNumber: 6,
          targetStatementPeriod: '2027-04',
          principalAmount: 300000,
          interestAmount: 15000,
        },
        {
          installmentNumber: 7,
          targetStatementPeriod: '2027-05',
          principalAmount: 300000,
          interestAmount: 15000,
        },
        {
          installmentNumber: 8,
          targetStatementPeriod: '2027-06',
          principalAmount: 300000,
          interestAmount: 15000,
        },
        {
          installmentNumber: 9,
          targetStatementPeriod: '2027-07',
          principalAmount: 300000,
          interestAmount: 15000,
        },
      ],
    });
    const p1 = updatedPre.installmentPlans[0];
    expect(p1.description).toBe('Heladera Samsung');
    expect(p1.installmentsCount).toBe(9);
    expect(p1.installments[0].installmentNumber).toBe(4);
    expect(p1.installments[2].targetStatementPeriod).toBe('2027-04');
    expect(p1.withInterest).toBe(true);

    // Move 2027-01 closingDate before todayIso (2026-12-20) -> locks installment #4
    await adjustUc.execute(h.userId, card.card.id, '2027-01', {
      closingDate: '2026-12-19',
      dueDate: '2027-02-06',
      closingCharges: [],
    });

    // Reject assigning to closed period 2027-01
    await expect(
      updatePlanUc.execute(h.userId, card.card.id, planId, {
        pendingInstallments: [
          {
            installmentNumber: 5,
            targetStatementPeriod: '2027-01',
            principalAmount: 1500000,
            interestAmount: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Reject principal mismatch
    await expect(
      updatePlanUc.execute(h.userId, card.card.id, planId, {
        pendingInstallments: [
          {
            installmentNumber: 5,
            targetStatementPeriod: '2027-02',
            principalAmount: 1000000,
            interestAmount: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Reject non-ascending periods
    await expect(
      updatePlanUc.execute(h.userId, card.card.id, planId, {
        pendingInstallments: [
          {
            installmentNumber: 5,
            targetStatementPeriod: '2027-05',
            principalAmount: 750000,
            interestAmount: 0,
          },
          {
            installmentNumber: 6,
            targetStatementPeriod: '2027-04',
            principalAmount: 750000,
            interestAmount: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Valid edit preserving locked #4 and condensing remaining 1.5M into 2 rows (#5 and #6)
    const afterLockedEdit = await updatePlanUc.execute(h.userId, card.card.id, planId, {
      pendingInstallments: [
        {
          installmentNumber: 5,
          targetStatementPeriod: '2027-02',
          principalAmount: 750000,
          interestAmount: 0,
        },
        {
          installmentNumber: 6,
          targetStatementPeriod: '2027-04',
          principalAmount: 750000,
          interestAmount: 0,
        },
      ],
    });
    const p2 = afterLockedEdit.installmentPlans[0];
    expect(p2.installments).toHaveLength(3);
    expect(p2.installments[0]).toMatchObject({
      installmentNumber: 4,
      targetStatementPeriod: '2027-01',
      principalAmount: 300000,
      isLocked: true,
    });
    expect(p2.installmentsCount).toBe(6);
  });

  it('keeps installmentsCount = 12 when editing a 4/12 preexisting plan with 9 rows and 0 locked', async () => {
    const { h, createUc, planUc, updatePlanUc } = setup();
    const card = await createUc.execute(h.userId, {
      name: 'Mastercard',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    const created = await planUc.execute(h.userId, card.card.id, {
      description: 'Mueble',
      purchaseDate: '2026-12-20',
      totalCapital: 900000,
      startInstallmentNumber: 4,
      installmentsCount: 12,
      firstStatementPeriod: '2027-01',
      withInterest: false,
      interestInputMode: 'PER_INSTALLMENT',
      interestAmountPerInstallment: 0,
      isPreexisting: true,
      reclassifyFromOpeningBalance: false,
    });
    const plan = created.installmentPlans[0];
    const updated = await updatePlanUc.execute(h.userId, card.card.id, plan.id, {
      pendingInstallments: plan.installments.map((i) => ({
        installmentNumber: i.installmentNumber,
        targetStatementPeriod: i.targetStatementPeriod,
        principalAmount: i.principalAmount,
        interestAmount: 5000,
      })),
    });
    expect(updated.installmentPlans[0].installmentsCount).toBe(12);
    expect(updated.installmentPlans[0].installments[8].installmentNumber).toBe(12);
  });

  it('rejects editing a FINISHED plan', async () => {
    const { h, createUc, planUc, updatePlanUc, cancelUc } = setup();
    const card = await createUc.execute(h.userId, {
      name: 'Visa',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-02-06',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    const created = await planUc.execute(h.userId, card.card.id, {
      description: 'Celular',
      purchaseDate: '2026-12-20',
      categoryAccountId: h.expAccId,
      totalCapital: 1000000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      firstStatementPeriod: '2027-01',
      withInterest: false,
      interestInputMode: 'PER_INSTALLMENT',
      interestAmountPerInstallment: 0,
      isPreexisting: false,
      reclassifyFromOpeningBalance: false,
    });
    const planId = created.installmentPlans[0].id;
    await cancelUc.execute(h.userId, card.card.id, planId, {
      mode: 'ACCELERATE',
      effectiveDate: '2026-12-21',
      includeBilledCapital: false,
      feeAmount: 0,
    });

    await expect(
      updatePlanUc.execute(h.userId, card.card.id, planId, {
        pendingInstallments: [
          {
            installmentNumber: 1,
            targetStatementPeriod: '2027-01',
            principalAmount: 1000000,
            interestAmount: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('allows capital correction on estimated plan by replacing purchase transaction cleanly', async () => {
    const { h, createUc, planUc, updatePlanUc } = setup();
    const card = await createUc.execute(h.userId, {
      name: 'Visa',
      currencyId: h.pygId,
      nextClosingDate: '2026-12-20',
      nextDueDate: '2027-01-05',
      openingMode: 'NEW',
      openingBalance: 0,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });
    const created = await planUc.execute(h.userId, card.card.id, {
      description: 'Celular estimado',
      purchaseDate: '2026-11-10',
      categoryAccountId: h.expAccId,
      totalCapital: 1000000,
      startInstallmentNumber: 1,
      installmentsCount: 2,
      firstStatementPeriod: '2027-01',
      withInterest: false,
      isEstimated: true,
      interestInputMode: 'PER_INSTALLMENT',
      interestAmountPerInstallment: 0,
      isPreexisting: false,
      reclassifyFromOpeningBalance: false,
    });
    const planId = created.installmentPlans[0].id;
    const oldTxId = created.installmentPlans[0].purchaseTransactionId;

    const updated = await updatePlanUc.execute(h.userId, card.card.id, planId, {
      description: 'Celular corregido',
      isEstimated: false,
      allowCapitalCorrection: true,
      pendingInstallments: [
        {
          installmentNumber: 1,
          targetStatementPeriod: '2027-01',
          principalAmount: 420000,
          interestAmount: 80000,
        },
        {
          installmentNumber: 2,
          targetStatementPeriod: '2027-02',
          principalAmount: 430000,
          interestAmount: 70000,
        },
      ],
    });

    const updatedPlan = updated.installmentPlans.find((p) => p.id === planId)!;
    expect(updatedPlan.totalCapital).toBe(850000);
    expect(updatedPlan.isEstimated).toBe(false);
    expect(updatedPlan.purchaseTransactionId).not.toBe(oldTxId);
  });
});
