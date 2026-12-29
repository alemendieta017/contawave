import { Account } from '@/accounts/domain/models/account.model';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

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
      h.creditCardReadService,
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
      h.creditCardReadService,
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
      h.creditCardReadService,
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
      h.creditCardReadService,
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

  it('handles missing currency, default base currency, zero existing balance, explicit interest account, and counterpart validations', async () => {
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

    const inactiveId = '77777777-7777-4777-8777-777777777777';
    const controlId = '88888888-8888-4888-8888-888888888888';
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

    // Missing currency
    await expect(
      createUc.execute(
        h.userId,
        CreateCreditCardRequestSchema.parse({
          name: 'No Currency',
          currencyId: '12121212-1212-4121-8121-121212121212',
          defaultClosingDay: 24,
          defaultDueDay: 10,
          openingMode: 'NEW',
        }),
      ),
    ).rejects.toThrow(EntityNotFoundException);

    // Invalid counterpart checks
    await expect(
      createUc.execute(
        h.userId,
        CreateCreditCardRequestSchema.parse({
          name: 'Bad Counterpart Not Found',
          currencyId: h.pygId,
          defaultClosingDay: 24,
          defaultDueDay: 10,
          openingMode: 'EXISTING',
          openingBalance: 100000,
          counterpartType: 'CASH_TRANSFER',
          counterpartAccountId: '13131313-1313-4131-8131-131313131313',
        }),
      ),
    ).rejects.toThrow(EntityNotFoundException);

    for (const bad of [
      { counterpartType: 'CASH_TRANSFER' as const, counterpartAccountId: inactiveId },
      { counterpartType: 'CASH_TRANSFER' as const, counterpartAccountId: controlId },
      { counterpartType: 'CASH_TRANSFER' as const, counterpartAccountId: h.expAccId },
      { counterpartType: 'CATEGORY' as const, counterpartAccountId: h.bankAccId },
    ]) {
      await expect(
        createUc.execute(
          h.userId,
          CreateCreditCardRequestSchema.parse({
            name: 'Bad Counterpart',
            currencyId: h.pygId,
            defaultClosingDay: 24,
            defaultDueDay: 10,
            openingMode: 'EXISTING',
            openingBalance: 100000,
            ...bad,
          }),
        ),
      ).rejects.toThrow(DomainValidationException);
    }

    // Valid CASH_TRANSFER + omitted currencyId falls back to base currency
    const cashCard = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Card Cash',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: null,
        openingMode: 'EXISTING',
        openingDate: '2026-12-01',
        openingBalance: 200000,
        counterpartType: 'CASH_TRANSFER',
        counterpartAccountId: h.bankAccId,
      }),
    );
    expect(cashCard.card.totalDebt).toBe(200000);

    // Valid CATEGORY + preexisting plan with explicit categoryAccountId & interestExpenseAccountId & inferred withInterest
    const catCard = await createUc.execute(h.userId, {
      name: 'Card Cat',
      currencyId: h.pygId,
      defaultClosingDay: 24,
      defaultDueDay: 10,
      openingMode: 'EXISTING',
      openingDate: '2026-12-01',
      openingBalance: 100000,
      counterpartType: 'CATEGORY',
      counterpartAccountId: h.expAccId,
      preexistingInstallments: [
        {
          description: 'Plan Explicit',
          categoryAccountId: h.expAccId,
          interestExpenseAccountId: h.intExpAccId,
          startInstallmentNumber: 1,
          installmentsCount: 1,
          withInterest: false,
          interestPerInstallment: 0,
          installments: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2026-12',
              principalAmount: 300000,
              interestAmount: 15000,
            },
          ],
        },
      ],
    });
    expect(catCard.installmentPlans[0].withInterest).toBe(true);
    expect(catCard.installmentPlans[0].interestExpenseAccountId).toBe(h.intExpAccId);

    // EXISTING mode with 0 balance and no preexisting plans creates no opening tx
    const zeroExisting = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Card Zero Existing',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingBalance: 0,
      }),
    );
    expect(zeroExisting.card.openingTransactionId).toBeNull();
  });
});
