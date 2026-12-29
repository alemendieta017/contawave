import {
  AccountStatus,
  AccountType,
  AuthErrorCode,
  DEFAULT_STARTER_ACCOUNTS,
  ONBOARDING_DEFAULT_CATEGORIES,
} from '@sistema-contable/shared';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/models/user.model';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { Currency } from '@/currencies/domain/models/currency.model';
import { CurrencyRepository } from '@/currencies/domain/repositories/currency.repository';
import { JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { CompleteOnboardingUseCase } from '@/onboarding/application/use-cases/complete-onboarding.use-case';
import { OnboardingLedgerPort } from '@/onboarding/application/ports/onboarding-ledger.port';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { Period } from '@/periods/domain/models/period.model';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainConflictException,
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

interface StoredBudget {
  id: string;
  userId: string;
  periodId: string;
  name: string;
}

interface OnboardingTestState {
  users: Map<string, User>;
  currencies: Map<string, Currency>;
  accounts: Account[];
  transactions: Transaction[];
  journalEntries: JournalEntry[];
  periods: Period[];
  budgets: StoredBudget[];
  ratesByCurrencyId: Map<string, number>;
}

function createOnboardingHarness() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const pygId = '22222222-2222-4222-8222-222222222222';
  const usdId = '33333333-3333-4333-8333-333333333333';
  const arsId = '44444444-4444-4444-8444-444444444444';

  const pygCurrency: Currency = {
    id: pygId,
    code: 'PYG',
    name: 'Guaraní Paraguayo',
    symbol: '₲',
    decimalPlaces: 0,
    defaultRateToUsd: 7500,
    isBase: true,
    rateToBase: 1,
  };

  const usdCurrency: Currency = {
    id: usdId,
    code: 'USD',
    name: 'Dólar Estadounidense',
    symbol: 'u$s',
    decimalPlaces: 2,
    defaultRateToUsd: 1,
    isBase: false,
    rateToBase: 7500,
  };

  const arsCurrency: Currency = {
    id: arsId,
    code: 'ARS',
    name: 'Peso Argentino',
    symbol: '$',
    decimalPlaces: 2,
    defaultRateToUsd: 1150,
    isBase: false,
    rateToBase: 1,
  };

  const initialUser: User = {
    id: userId,
    fullName: 'Test Onboarding User',
    email: 'onboarding@example.com',
    passwordHash: '$2b$10$hashed',
    googleId: null,
    avatarUrl: null,
    isOnboarded: false,
    baseCurrencyId: null,
    isActive: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  };

  let committedState: OnboardingTestState = {
    users: new Map([[userId, { ...initialUser }]]),
    currencies: new Map([
      [pygId, pygCurrency],
      [usdId, usdCurrency],
      [arsId, arsCurrency],
    ]),
    accounts: [],
    transactions: [],
    journalEntries: [],
    periods: [],
    budgets: [],
    ratesByCurrencyId: new Map(),
  };

  let activeState: OnboardingTestState | null = null;
  const currentState = () => activeState ?? committedState;

  let idSeq = 1;
  const nextUuid = () => {
    const hex = String(idSeq++).padStart(12, '0');
    return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
  };

  const cloneState = (s: OnboardingTestState): OnboardingTestState => ({
    users: new Map(Array.from(s.users.entries()).map(([k, v]) => [k, { ...v }])),
    currencies: new Map(s.currencies),
    accounts: s.accounts.map(
      (a) =>
        new Account(
          a.id,
          a.userId,
          a.name,
          a.type,
          a.currencyId,
          a.parentId,
          a.status,
          a.isCashOrBank,
          a.metadata,
          a.systemRole,
          a.isControlAccount,
          a.controlType,
        ),
    ),
    transactions: s.transactions.map((t) => ({ ...t }) as Transaction),
    journalEntries: s.journalEntries.map((j) => ({ ...j }) as JournalEntry),
    periods: s.periods.map(
      (p) => new Period(p.id, p.userId, p.name, p.startDate, p.endDate, p.status),
    ),
    budgets: s.budgets.map((b) => ({ ...b })),
    ratesByCurrencyId: new Map(s.ratesByCurrencyId),
  });

  const txManager: TransactionManager = {
    runInTransaction: jest.fn(async <T>(work: () => Promise<T>): Promise<T> => {
      if (activeState) {
        return work();
      }
      const workingState = cloneState(committedState);
      activeState = workingState;
      try {
        const result = await work();
        committedState = workingState;
        return result;
      } finally {
        activeState = null;
      }
    }),
  };

  const onboardingLedgerPort: OnboardingLedgerPort = {
    findUserForUpdate: jest.fn(async (uid: string) => {
      const user = currentState().users.get(uid);
      return user ? { ...user } : null;
    }),
    saveAccounts: jest.fn(async (accounts: Account[]) => {
      const state = currentState();
      return accounts.map((acc) => {
        const id = acc.id || nextUuid();
        const saved = new Account(
          id,
          acc.userId,
          acc.name,
          acc.type,
          acc.currencyId,
          acc.parentId,
          acc.status,
          acc.isCashOrBank,
          acc.metadata,
          acc.systemRole,
          acc.isControlAccount,
          acc.controlType,
        );
        const idx = state.accounts.findIndex((a) => a.id === id);
        if (idx >= 0) state.accounts[idx] = saved;
        else state.accounts.push(saved);
        return saved;
      });
    }),
  };

  const userRepository = {
    save: jest.fn(async (user: User) => {
      const saved = { ...user };
      currentState().users.set(saved.id, saved);
      return saved;
    }),
  } as unknown as UserRepository;

  const currencyRepository = {
    findById: jest.fn(async (id: string) => {
      return currentState().currencies.get(id) ?? null;
    }),
  } as unknown as CurrencyRepository;

  const accountRepository = {
    findByUser: jest.fn(async (uid: string) => {
      return currentState().accounts.filter((a) => a.userId === uid);
    }),
    countJournalEntries: jest.fn(async (accountId: string) => {
      return currentState().journalEntries.filter((je) => je.accountId === accountId).length;
    }),
    save: jest.fn(async (acc: Account) => {
      const state = currentState();
      const id = acc.id || nextUuid();
      const saved = new Account(
        id,
        acc.userId,
        acc.name,
        acc.type,
        acc.currencyId,
        acc.parentId,
        acc.status,
        acc.isCashOrBank,
        acc.metadata,
        acc.systemRole,
        acc.isControlAccount,
        acc.controlType,
      );
      const idx = state.accounts.findIndex((a) => a.id === id);
      if (idx >= 0) state.accounts[idx] = saved;
      else state.accounts.push(saved);
      return saved;
    }),
  } as unknown as AccountRepository;

  const ledgerRepository = {
    saveTransaction: jest.fn(async (tx: Transaction) => {
      const state = currentState();
      const txId = tx.id || nextUuid();
      const savedEntries = tx.entries.map(
        (entry) =>
          new JournalEntry(
            entry.id || nextUuid(),
            entry.accountId,
            entry.entryType,
            entry.amount,
            entry.amountBase,
            entry.rateAtDate,
          ),
      );
      const savedTx = new Transaction(
        txId,
        tx.userId,
        tx.accountingDate,
        tx.description,
        savedEntries,
        tx.createdAt,
        tx.originModule,
        tx.originEntityId,
      );
      state.transactions.push(savedTx);
      state.journalEntries.push(...savedEntries);
      return savedTx;
    }),
  } as unknown as LedgerRepository;

  const periodRepository = {
    findAllByUserOrdered: jest.fn(async (uid: string) => {
      return currentState().periods.filter((p) => p.userId === uid);
    }),
    saveMany: jest.fn(async (periods: Period[]) => {
      const state = currentState();
      return periods.map((p) => {
        const id = p.id || nextUuid();
        const saved = new Period(id, p.userId, p.name, p.startDate, p.endDate, p.status);
        const idx = state.periods.findIndex((existing) => existing.id === id);
        if (idx >= 0) state.periods[idx] = saved;
        else state.periods.push(saved);
        return saved;
      });
    }),
  } as unknown as PeriodRepository;

  const periodBalanceQuery = {
    ensureDefaultBudgets: jest.fn(
      async (uid: string, entries: Array<{ periodId: string; name: string }>) => {
        const state = currentState();
        const existingPeriodIds = new Set(
          state.budgets.filter((b) => b.userId === uid).map((b) => b.periodId),
        );
        for (const entry of entries) {
          if (!existingPeriodIds.has(entry.periodId)) {
            state.budgets.push({
              id: nextUuid(),
              userId: uid,
              periodId: entry.periodId,
              name: entry.name,
            });
          }
        }
      },
    ),
  } as unknown as PeriodBalanceQueryPort;

  const userCurrencyService = {
    getRateToBase: jest.fn(async (uid: string, currencyId: string) => {
      const state = currentState();
      const user = state.users.get(uid);
      const baseId = user?.baseCurrencyId || pygId;
      if (currencyId === baseId) return 1;
      const customRate = state.ratesByCurrencyId.get(currencyId);
      if (customRate) return customRate;
      const baseCurr = state.currencies.get(baseId)!;
      const targetCurr = state.currencies.get(currencyId)!;
      return Number(
        (Number(baseCurr.defaultRateToUsd) / Number(targetCurr.defaultRateToUsd)).toFixed(6),
      );
    }),
  } as unknown as UserCurrencyService;

  const ensurePeriodService = {
    ensurePeriod: jest.fn(async (uid: string, periodName: string) => {
      const state = currentState();
      const existing = state.periods.find((p) => p.userId === uid && p.name === periodName);
      if (existing) return existing;
      const [y, m] = periodName.split('-').map(Number);
      const startDate = `${periodName}-01`;
      const endDate = new Date(Date.UTC(y, m, 0)).toISOString().split('T')[0];
      const created = new Period(nextUuid(), uid, periodName, startDate, endDate, 'OPEN');
      state.periods.push(created);
      return created;
    }),
  } as unknown as EnsurePeriodService;

  const balanceUpdateService = {
    updateBalances: jest.fn().mockResolvedValue(undefined),
  } as unknown as BalanceUpdateService;

  const createCreditCardUseCase = {
    createCard: jest.fn(async (_uid: string, dto: { name: string }) => {
      return `card-for-${dto.name}`;
    }),
  } as unknown as CreateCreditCardUseCase;

  const useCase = new CompleteOnboardingUseCase(
    txManager,
    onboardingLedgerPort,
    userRepository,
    currencyRepository,
    accountRepository,
    ledgerRepository,
    periodRepository,
    periodBalanceQuery,
    userCurrencyService,
    ensurePeriodService,
    balanceUpdateService,
    createCreditCardUseCase,
  );

  return {
    userId,
    pygId,
    usdId,
    arsId,
    getState: () => committedState,
    setState: (updater: (s: OnboardingTestState) => void) => updater(committedState),
    txManager,
    userCurrencyService,
    ensurePeriodService,
    balanceUpdateService,
    createCreditCardUseCase,
    useCase,
  };
}

describe('CompleteOnboardingUseCase', () => {
  it('handles multi-currency opening balances, skips $0 accounts from opening entry, enforces Debit=Credit, and seeds 12 periods/categories', async () => {
    const h = createOnboardingHarness();

    h.setState((s) => {
      for (const def of DEFAULT_STARTER_ACCOUNTS) {
        s.accounts.push(
          new Account(
            `starter-${def.name}`,
            s.users.get(h.userId)!.id,
            def.name,
            def.type,
            h.arsId,
            null,
            AccountStatus.INACTIVE,
            Boolean(def.isCashOrBank),
            null,
            def.systemRole ?? null,
            Boolean(def.isControlAccount),
            def.controlType ?? null,
          ),
        );
      }
    });

    const result = await h.useCase.execute(h.userId, {
      baseCurrencyId: h.pygId,
      accounts: [
        { name: 'Efectivo PYG', currencyId: h.pygId, initialBalance: 100000 },
        { name: 'Cuenta Dólares', currencyId: h.usdId, initialBalance: 10 },
        { name: 'Billetera Vacía', currencyId: h.pygId, initialBalance: 0 },
      ],
      creditCards: [],
    });

    expect(result.success).toBe(true);
    expect(result.initialAssets).toBe(175000);
    expect(result.initialLiabilities).toBe(0);
    expect(result.initialNetWorth).toBe(175000);
    expect(result.openingTransactionId).toBeTruthy();
    expect(result.accountsCreated).toBe(3);
    expect(result.creditCardsCreated).toBe(0);
    expect(result.user.isOnboarded).toBe(true);
    expect(result.user.baseCurrencyId).toBe(h.pygId);
    expect(result.user.baseCurrency?.code).toBe('PYG');
    expect(result.user.hasPassword).toBe(true);

    const state = h.getState();

    for (const def of DEFAULT_STARTER_ACCOUNTS) {
      const starter = state.accounts.find((a) => a.name === def.name);
      expect(starter).toBeDefined();
      expect(starter!.status).toBe(AccountStatus.ACTIVE);
      expect(starter!.currencyId).toBe(h.pygId);
    }

    for (const cat of ONBOARDING_DEFAULT_CATEGORIES) {
      const createdCat = state.accounts.find((a) => a.name === cat.name && a.type === cat.type);
      expect(createdCat).toBeDefined();
      expect(createdCat!.currencyId).toBe(h.pygId);
      expect(createdCat!.isCashOrBank).toBe(false);
    }

    const liquidAccounts = state.accounts.filter((a) => a.isCashOrBank);
    expect(liquidAccounts).toHaveLength(3);

    const currentYear = new Date().getFullYear();
    const yearPeriods = state.periods.filter((p) => p.name.startsWith(`${currentYear}-`));
    expect(yearPeriods).toHaveLength(12);
    expect(state.budgets).toHaveLength(12);

    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].description).toBe('Saldos iniciales de onboarding');
    expect(state.transactions[0].originModule).toBe('MANUAL');

    expect(state.journalEntries).toHaveLength(3);
    const debits = state.journalEntries.filter((e) => e.entryType === 'DEBIT');
    const credits = state.journalEntries.filter((e) => e.entryType === 'CREDIT');
    expect(debits).toHaveLength(2);
    expect(credits).toHaveLength(1);

    const totalDebitsBase = debits.reduce((sum, e) => sum + Number(e.amountBase), 0);
    const totalCreditsBase = credits.reduce((sum, e) => sum + Number(e.amountBase), 0);
    expect(Math.abs(totalDebitsBase - totalCreditsBase)).toBeLessThan(0.0001);
    expect(totalDebitsBase).toBe(175000);

    const usdEntry = debits.find((e) => Number(e.amount) === 10);
    expect(usdEntry).toBeDefined();
    expect(Number(usdEntry!.rateAtDate)).toBe(7500);
    expect(Number(usdEntry!.amountBase)).toBe(75000);

    const zeroAcc = liquidAccounts.find((a) => a.name === 'Billetera Vacía')!;
    expect(state.journalEntries.some((e) => e.accountId === zeroAcc.id)).toBe(false);

    expect(h.balanceUpdateService.updateBalances).toHaveBeenCalledTimes(1);
  });

  it('skips opening transaction when all liquid accounts have $0 initial balance', async () => {
    const h = createOnboardingHarness();

    const result = await h.useCase.execute(h.userId, {
      baseCurrencyId: h.usdId,
      accounts: [{ name: 'Checking USD', currencyId: h.usdId, initialBalance: 0 }],
      creditCards: [],
    });

    expect(result.openingTransactionId).toBeNull();
    expect(result.initialAssets).toBe(0);
    expect(result.initialLiabilities).toBe(0);
    expect(result.initialNetWorth).toBe(0);
    expect(result.accountsCreated).toBe(1);
    expect(h.getState().transactions).toHaveLength(0);
    expect(h.getState().journalEntries).toHaveLength(0);
    expect(h.balanceUpdateService.updateBalances).not.toHaveBeenCalled();
  });

  it('creates credit cards inside the same transaction and reduces initialNetWorth by converted liabilities', async () => {
    const h = createOnboardingHarness();

    const result = await h.useCase.execute(h.userId, {
      baseCurrencyId: h.arsId,
      accounts: [{ name: 'Efectivo', currencyId: h.arsId, initialBalance: 25000 }],
      creditCards: [
        {
          name: 'Visa Santander',
          currencyId: h.arsId,
          defaultClosingDay: 20,
          defaultDueDay: 5,
          creditLimit: 500000,
          openingBalance: 10000,
        },
        {
          name: 'Card USD',
          currencyId: h.usdId,
          defaultClosingDay: 15,
          defaultDueDay: 28,
          openingBalance: 2,
        },
      ],
    });

    expect(result.initialAssets).toBe(25000);
    expect(result.initialLiabilities).toBe(12300);
    expect(result.initialNetWorth).toBe(12700);
    expect(result.creditCardsCreated).toBe(2);
    expect(h.createCreditCardUseCase.createCard).toHaveBeenCalledTimes(2);
    expect(h.createCreditCardUseCase.createCard).toHaveBeenNthCalledWith(
      1,
      h.userId,
      expect.objectContaining({
        name: 'Visa Santander',
        openingMode: 'EXISTING',
        openingBalance: 10000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
      }),
      undefined,
    );
  });

  it('throws DomainConflictException with ONBOARDING_ALREADY_COMPLETED when user is already onboarded', async () => {
    const h = createOnboardingHarness();
    h.setState((s) => {
      s.users.get(h.userId)!.isOnboarded = true;
    });

    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [],
        creditCards: [],
      }),
    ).rejects.toThrow(DomainConflictException);

    try {
      await h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [],
        creditCards: [],
      });
    } catch (err) {
      expect((err as DomainConflictException).code).toBe(
        AuthErrorCode.ONBOARDING_ALREADY_COMPLETED,
      );
    }
  });

  it('throws EntityNotFoundException if user does not exist', async () => {
    const h = createOnboardingHarness();

    await expect(
      h.useCase.execute('99999999-9999-4999-8999-999999999999', {
        baseCurrencyId: h.pygId,
        accounts: [],
        creditCards: [],
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('rolls back completely on failure (invalid currency, duplicate names, or credit card error)', async () => {
    const h = createOnboardingHarness();

    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: '99999999-9999-4999-8999-999999999999',
        accounts: [{ name: 'Cash', currencyId: h.pygId, initialBalance: 1000 }],
        creditCards: [],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().users.get(h.userId)!.isOnboarded).toBe(false);

    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [
          { name: 'Efectivo', currencyId: h.pygId, initialBalance: 1000 },
          { name: ' efectivo ', currencyId: h.pygId, initialBalance: 500 },
        ],
        creditCards: [],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().transactions).toHaveLength(0);

    (h.createCreditCardUseCase.createCard as jest.Mock).mockRejectedValueOnce(
      new Error('Simulated DB failure'),
    );
    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [{ name: 'Efectivo', currencyId: h.pygId, initialBalance: 50000 }],
        creditCards: [
          {
            name: 'Visa Fail',
            currencyId: h.pygId,
            defaultClosingDay: 15,
            defaultDueDay: 25,
            openingBalance: 10000,
          },
        ],
      }),
    ).rejects.toThrow('Simulated DB failure');

    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().transactions).toHaveLength(0);
    expect(h.getState().periods).toHaveLength(0);
    expect(h.getState().users.get(h.userId)!.isOnboarded).toBe(false);
    expect(h.getState().users.get(h.userId)!.baseCurrencyId).toBeNull();
  });

  it('is 100% idempotent when 12 periods, budgets, starter accounts, and categories already exist after FactoryReset', async () => {
    const h = createOnboardingHarness();
    const currentYear = Number(new Date().toISOString().substring(0, 4));

    h.setState((s) => {
      for (let m = 0; m < 12; m++) {
        const name = `${currentYear}-${String(m + 1).padStart(2, '0')}`;
        const period = new Period(
          `existing-period-${m + 1}`,
          h.userId,
          name,
          `${name}-01`,
          new Date(Date.UTC(currentYear, m + 1, 0)).toISOString().split('T')[0],
          'OPEN',
        );
        s.periods.push(period);
        s.budgets.push({
          id: `existing-budget-${m + 1}`,
          userId: h.userId,
          periodId: period.id!,
          name: `Mes ${m + 1}`,
        });
      }

      s.accounts.push(
        new Account(
          'existing-salary',
          h.userId,
          'Salario',
          AccountType.INCOME,
          h.usdId,
          null,
          AccountStatus.ACTIVE,
          false,
        ),
      );
    });

    const result = await h.useCase.execute(h.userId, {
      baseCurrencyId: h.usdId,
      accounts: [{ name: 'Main Bank', currencyId: h.usdId, initialBalance: 1000 }],
      creditCards: [],
    });

    expect(result.success).toBe(true);
    expect(h.getState().periods).toHaveLength(12);
    expect(h.getState().budgets).toHaveLength(12);
    const salaryAccounts = h.getState().accounts.filter((a) => a.name === 'Salario');
    expect(salaryAccounts).toHaveLength(1);
  });

  it('rounds liquid account initial balances and card opening balances to native currency decimalPlaces (PYG 0 decimals)', async () => {
    const h = createOnboardingHarness();

    const result = await h.useCase.execute(h.userId, {
      baseCurrencyId: h.pygId,
      accounts: [{ name: 'Efectivo PYG', currencyId: h.pygId, initialBalance: 100000.7 }],
      creditCards: [
        {
          name: 'Visa PYG',
          currencyId: h.pygId,
          defaultClosingDay: 20,
          defaultDueDay: 5,
          openingBalance: 50000.4,
        },
      ],
    });

    expect(result.initialAssets).toBe(100001);
    expect(result.initialLiabilities).toBe(50000);
    expect(result.initialNetWorth).toBe(50001);

    const debitEntry = h.getState().journalEntries.find((e) => e.entryType === 'DEBIT');
    expect(debitEntry).toBeDefined();
    expect(Number(debitEntry!.amount)).toBe(100001);
    expect(Number(debitEntry!.amountBase)).toBe(100001);

    expect(h.createCreditCardUseCase.createCard).toHaveBeenCalledWith(
      h.userId,
      expect.objectContaining({
        name: 'Visa PYG',
        openingBalance: 50000,
      }),
      undefined,
    );
  });

  it('forwards timezoneOffset and real dates so late-night UTC-3 onboarding keeps local date', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-20T01:30:00.000Z')); // 22:30 on 2026-12-19 in UTC-3
    try {
      const h = createOnboardingHarness();

      await h.useCase.execute(
        h.userId,
        {
          baseCurrencyId: h.pygId,
          accounts: [],
          creditCards: [
            {
              name: 'Visa Nocturna',
              currencyId: h.pygId,
              nextClosingDate: '2026-12-19',
              nextDueDate: '2027-01-06',
              creditLimit: 5000000,
              openingBalance: 100000,
            },
          ],
        },
        180,
      );

      expect(h.createCreditCardUseCase.createCard).toHaveBeenCalledWith(
        h.userId,
        expect.objectContaining({
          name: 'Visa Nocturna',
          nextClosingDate: '2026-12-19',
          nextDueDate: '2027-01-06',
          openingBalance: 100000,
        }),
        180,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('passes preexistingInstallments without double-counting initialLiabilities', async () => {
    const h = createOnboardingHarness();
    const res = await h.useCase.execute(
      h.userId,
      {
        baseCurrencyId: h.pygId,
        accounts: [{ name: 'Banco', currencyId: h.pygId, initialBalance: 5000000 }],
        creditCards: [
          {
            name: 'Visa Cuotas',
            currencyId: h.pygId,
            nextClosingDate: '2027-01-18',
            nextDueDate: '2027-01-06',
            openingBalance: 2500000,
            preexistingInstallments: [
              {
                description: 'Heladera',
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
          },
        ],
      },
      180,
    );

    expect(res.initialLiabilities).toBe(2500000);
    expect(res.initialNetWorth).toBe(2500000);
    expect(h.createCreditCardUseCase.createCard).toHaveBeenCalledWith(
      h.userId,
      expect.objectContaining({
        openingBalance: 2500000,
        preexistingInstallments: expect.arrayContaining([
          expect.objectContaining({ description: 'Heladera' }),
        ]),
      }),
      180,
    );
  });

  it('rejects duplicate credit card names (case-insensitive trimmed check) and rolls back', async () => {
    const h = createOnboardingHarness();

    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [{ name: 'Efectivo', currencyId: h.pygId, initialBalance: 10000 }],
        creditCards: [
          {
            name: 'Visa',
            currencyId: h.pygId,
            defaultClosingDay: 15,
            defaultDueDay: 25,
            openingBalance: 0,
          },
          {
            name: ' visa ',
            currencyId: h.pygId,
            defaultClosingDay: 20,
            defaultDueDay: 5,
            openingBalance: 0,
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().transactions).toHaveLength(0);
    expect(h.getState().users.get(h.userId)!.isOnboarded).toBe(false);
  });
});
