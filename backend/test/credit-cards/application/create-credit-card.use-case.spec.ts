import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('CreateCreditCardUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates EXISTING card with opening balance + 2 preexisting installment plans and auto-closes passed opening period', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(h.userId, {
      name: 'Mastercard Ueno',
      currencyId: h.pygId,
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 10000000,
      openingMode: 'EXISTING',
      openingDate: '2025-01-15',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Heladera',
          startInstallmentNumber: 4,
          installmentsCount: 12,
          principalPerInstallment: 200000,
          withInterest: true,
          interestPerInstallment: 20000,
        },
        {
          description: 'TV',
          startInstallmentNumber: 2,
          installmentsCount: 4,
          principalPerInstallment: 300000,
          withInterest: false,
          interestPerInstallment: 0,
        },
      ],
    });

    // Invariant 2.8: Opening balance (1.5M) + Heladera (9 * 200k = 1.8M) + TV (3 * 300k = 900k) = 4.2M
    // Unposted A1 interest (9 * 20k = 180k) is tracked separately and NEVER inflates totalDebt.
    expect(detail.card.liabilityAccountName).toBe('Mastercard Ueno');
    expect(detail.card.totalDebt).toBe(4200000);
    expect(detail.selectedCycle.unpostedInstallmentInterest).toBe(180000);
    expect(detail.installmentPlans).toHaveLength(2);
    // Opening period 2025-01 was in the past vs today => auto-closed!
    const openingCycle = detail.cycles.find((c) => c.period === '2025-01');
    expect(openingCycle?.derivedStatus).toBe('CLOSED');
    expect(openingCycle?.totalStatement).toBe(1500000);
  });

  it('creates NEW card with CREDIT_CARD control account and zero debt', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(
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

    expect(detail.card.name).toBe('Visa Itaú');
    expect(detail.card.totalDebt).toBe(0);
    expect(detail.card.availableCredit).toBe(8000000);
    expect(detail.card.canDelete).toBe(true);
    expect(h.accounts.get(detail.card.liabilityAccountId)?.controlType).toBe('CREDIT_CARD');
  });

  it('keeps pure Ledger totalDebt separate from unposted A1 interest (Invariant 2.8) and sets nextPaymentDue on closed opening statement', async () => {
    jest.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(h.userId, {
      name: 'Visa Itaú',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      creditLimit: 10000000,
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [],
    });

    const dec = detail.cycles.find((c) => c.period === '2026-12')!;
    expect(dec.derivedStatus).toBe('CLOSED');
    expect(dec.dueDate).toBe('2027-01-06');
    expect(dec.totalStatement).toBe(1500000);
    expect(detail.card.nextPaymentDue).toMatchObject({
      period: '2026-12',
      dueDate: '2027-01-06',
      amount: 1500000,
      paidAmount: 0,
    });
    expect(detail.card.canDelete).toBe(true);
    expect(detail.card.openingBalanceRemaining).toBe(1500000);
    // Opening entry is posted on today (2026-12-19), never polluting prior months
    const openingTx = h.transactions.get(detail.card.openingTransactionId!);
    expect(openingTx?.accountingDate).toBe('2026-12-19');
  });

  it('carves out preexisting installments from Deuda total hoy (mixed, 100% closed, 100% open, and rejects excess)', async () => {
    jest.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );

    // Case A: 100% installments (1.5M) starting in closed 2026-12 with A1 interest -> absorbedByCatchup = true, openingTransactionId = null
    const allInClosed = await createUc.execute(h.userId, {
      name: 'Card A',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Heladera',
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: true,
          interestPerInstallment: 0,
          firstStatementPeriod: '2026-12',
          installments: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2026-12',
              principalAmount: 500000,
              interestAmount: 25000,
            },
            {
              installmentNumber: 2,
              targetStatementPeriod: '2027-01',
              principalAmount: 500000,
              interestAmount: 25000,
            },
            {
              installmentNumber: 3,
              targetStatementPeriod: '2027-02',
              principalAmount: 500000,
              interestAmount: 25000,
            },
          ],
        },
      ],
    });
    expect(allInClosed.card.openingTransactionId).toBeNull();
    expect(allInClosed.card.totalDebt).toBe(1500000);
    const decA = allInClosed.cycles.find((c) => c.period === '2026-12')!;
    expect(decA.derivedStatus).toBe('CLOSED');
    expect(decA.lastClosedTotal).toBe(500000);
    expect(allInClosed.installmentPlans[0].installments[0].absorbedByCatchup).toBe(true);
    expect(allInClosed.installmentPlans[0].installments[1].absorbedByCatchup).toBe(false);

    // Case B: Mixed debt 2.5M = 1.0M normal + 1.5M in 3 installments starting 2026-12 -> dec = 1.5M
    const mixed = await createUc.execute(h.userId, {
      name: 'Card B',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 2500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'TV',
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: false,
          interestPerInstallment: 0,
          firstStatementPeriod: '2026-12',
          installments: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2026-12',
              principalAmount: 500000,
              interestAmount: 0,
            },
            {
              installmentNumber: 2,
              targetStatementPeriod: '2027-01',
              principalAmount: 500000,
              interestAmount: 0,
            },
            {
              installmentNumber: 3,
              targetStatementPeriod: '2027-02',
              principalAmount: 500000,
              interestAmount: 0,
            },
          ],
        },
      ],
    });
    expect(mixed.card.totalDebt).toBe(2500000);
    expect(mixed.card.openingBalanceRemaining).toBe(1000000);
    const decB = mixed.cycles.find((c) => c.period === '2026-12')!;
    expect(decB.lastClosedTotal).toBe(1500000);

    // Case C: 100% installments starting in open 2027-01 -> no empty closed 2026-12 statement
    const allInOpen = await createUc.execute(h.userId, {
      name: 'Card C',
      currencyId: h.pygId,
      nextClosingDate: '2027-01-18',
      nextDueDate: '2027-01-06',
      openingMode: 'EXISTING',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Notebook',
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: false,
          interestPerInstallment: 0,
          firstStatementPeriod: '2027-01',
          installments: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2027-01',
              principalAmount: 500000,
              interestAmount: 0,
            },
            {
              installmentNumber: 2,
              targetStatementPeriod: '2027-02',
              principalAmount: 500000,
              interestAmount: 0,
            },
            {
              installmentNumber: 3,
              targetStatementPeriod: '2027-03',
              principalAmount: 500000,
              interestAmount: 0,
            },
          ],
        },
      ],
    });
    expect(allInOpen.card.openingTransactionId).toBeNull();
    expect(allInOpen.cycles.find((c) => c.period === '2026-12')).toBeUndefined();
    const persistedOpenSt = await h.creditCardRepository.findStatement(
      allInOpen.card.id,
      '2027-01',
    );
    expect(persistedOpenSt).not.toBeNull();
    expect(persistedOpenSt?.closedAt).toBeNull();
    expect(persistedOpenSt?.closingDate).toBe('2027-01-18');
    expect(persistedOpenSt?.dueDate).toBe('2027-02-06');

    // Excess capital > Deuda total hoy rejected
    await expect(
      createUc.execute(h.userId, {
        name: 'Card Fail',
        currencyId: h.pygId,
        nextClosingDate: '2027-01-18',
        nextDueDate: '2027-01-06',
        openingMode: 'EXISTING',
        openingBalance: 1000000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
        preexistingInstallments: [
          {
            description: 'Exceso',
            startInstallmentNumber: 1,
            installmentsCount: 2,
            principalPerInstallment: 600000,
            withInterest: false,
            interestPerInstallment: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
