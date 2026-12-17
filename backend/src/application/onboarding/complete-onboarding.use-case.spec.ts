import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  AccountStatus,
  AccountType,
  AuthErrorCode,
  DEFAULT_STARTER_ACCOUNTS,
  ONBOARDING_DEFAULT_CATEGORIES,
} from '@sistema-contable/shared';
import { CompleteOnboardingUseCase } from './complete-onboarding.use-case';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { CreateCreditCardUseCase } from '../credit-cards/create-credit-card.use-case';

interface OnboardingTestState {
  users: Map<string, UserEntity>;
  currencies: Map<string, CurrencyEntity>;
  accounts: AccountEntity[];
  transactions: TransactionEntity[];
  journalEntries: JournalEntryEntity[];
  periods: PeriodEntity[];
  budgets: BudgetEntity[];
  ratesByCurrencyId: Map<string, number>;
}

function createOnboardingHarness() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const pygId = '22222222-2222-4222-8222-222222222222';
  const usdId = '33333333-3333-4333-8333-333333333333';
  const arsId = '44444444-4444-4444-8444-444444444444';

  const pygCurrency = {
    id: pygId,
    code: 'PYG',
    name: 'Guaraní Paraguayo',
    symbol: '₲',
    decimalPlaces: 0,
    defaultRateToUsd: 7500,
    isBase: true,
    rateToBase: 1,
  } as CurrencyEntity;

  const usdCurrency = {
    id: usdId,
    code: 'USD',
    name: 'Dólar Estadounidense',
    symbol: 'u$s',
    decimalPlaces: 2,
    defaultRateToUsd: 1,
    isBase: false,
    rateToBase: 7500,
  } as CurrencyEntity;

  const arsCurrency = {
    id: arsId,
    code: 'ARS',
    name: 'Peso Argentino',
    symbol: '$',
    decimalPlaces: 2,
    defaultRateToUsd: 1150,
    isBase: false,
    rateToBase: 1,
  } as CurrencyEntity;

  const initialUser = {
    id: userId,
    fullName: 'Test Onboarding User',
    email: 'onboarding@example.com',
    passwordHash: '$2b$10$hashed',
    avatarUrl: null,
    isOnboarded: false,
    baseCurrencyId: null,
    isActive: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  } as UserEntity;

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

  let idSeq = 1;
  const nextUuid = () => {
    const hex = String(idSeq++).padStart(12, '0');
    return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
  };

  const cloneState = (s: OnboardingTestState): OnboardingTestState => ({
    users: new Map(Array.from(s.users.entries()).map(([k, v]) => [k, { ...v }])),
    currencies: new Map(s.currencies),
    accounts: s.accounts.map((a) => ({ ...a })),
    transactions: s.transactions.map((t) => ({ ...t })),
    journalEntries: s.journalEntries.map((j) => ({ ...j })),
    periods: s.periods.map((p) => ({ ...p })),
    budgets: s.budgets.map((b) => ({ ...b })),
    ratesByCurrencyId: new Map(s.ratesByCurrencyId),
  });

  const buildEntityManager = (state: OnboardingTestState): EntityManager => {
    const em = {
      create: jest.fn((_entity: unknown, data: Record<string, unknown>) => ({ ...data })),
      findOne: jest.fn(async (entity: unknown, opts: { where?: Record<string, unknown> }) => {
        const where = opts?.where || {};
        if (entity === UserEntity) {
          return state.users.get(where.id as string) ?? null;
        }
        if (entity === CurrencyEntity) {
          if (where.id) return state.currencies.get(where.id as string) ?? null;
          if (where.isBase) {
            return Array.from(state.currencies.values()).find((c) => c.isBase) ?? null;
          }
          return null;
        }
        if (entity === PeriodEntity) {
          return (
            state.periods.find(
              (p) =>
                (!where.userId || p.userId === where.userId) &&
                (!where.name || p.name === where.name),
            ) ?? null
          );
        }
        if (entity === AccountEntity) {
          return (
            state.accounts.find(
              (a) =>
                (!where.id || a.id === where.id) &&
                (!where.userId || a.userId === where.userId) &&
                (!where.systemRole || a.systemRole === where.systemRole),
            ) ?? null
          );
        }
        return null;
      }),
      find: jest.fn(async (entity: unknown, opts?: { where?: Record<string, unknown> }) => {
        const where = opts?.where || {};
        if (entity === CurrencyEntity) {
          const idFilter = where.id as { _value?: string[] } | undefined;
          const ids = Array.isArray(idFilter?._value) ? idFilter._value : null;
          const all = Array.from(state.currencies.values());
          return ids ? all.filter((c) => ids.includes(c.id)) : all;
        }
        if (entity === AccountEntity) {
          return state.accounts.filter((a) => !where.userId || a.userId === where.userId);
        }
        if (entity === PeriodEntity) {
          return state.periods.filter((p) => !where.userId || p.userId === where.userId);
        }
        if (entity === BudgetEntity) {
          return state.budgets.filter((b) => !where.userId || b.userId === where.userId);
        }
        return [];
      }),
      count: jest.fn(async (entity: unknown, opts?: { where?: Record<string, unknown> }) => {
        const where = opts?.where || {};
        if (entity === JournalEntryEntity) {
          return state.journalEntries.filter(
            (je) => !where.accountId || je.accountId === where.accountId,
          ).length;
        }
        return 0;
      }),
      save: jest.fn(async (entity: unknown, payload: unknown) => {
        const saveOne = (item: Record<string, unknown>) => {
          const id = (item.id as string) || nextUuid();
          const saved = { ...item, id };
          if (entity === UserEntity) {
            state.users.set(id, saved as unknown as UserEntity);
          } else if (entity === AccountEntity) {
            const idx = state.accounts.findIndex((a) => a.id === id);
            if (idx >= 0) state.accounts[idx] = saved as unknown as AccountEntity;
            else state.accounts.push(saved as unknown as AccountEntity);
          } else if (entity === PeriodEntity) {
            const idx = state.periods.findIndex((p) => p.id === id);
            if (idx >= 0) state.periods[idx] = saved as unknown as PeriodEntity;
            else state.periods.push(saved as unknown as PeriodEntity);
          } else if (entity === BudgetEntity) {
            const idx = state.budgets.findIndex((b) => b.id === id);
            if (idx >= 0) state.budgets[idx] = saved as unknown as BudgetEntity;
            else state.budgets.push(saved as unknown as BudgetEntity);
          } else if (entity === TransactionEntity) {
            state.transactions.push(saved as unknown as TransactionEntity);
          } else if (entity === JournalEntryEntity) {
            state.journalEntries.push(saved as unknown as JournalEntryEntity);
          }
          return saved;
        };

        if (Array.isArray(payload)) {
          return payload.map((item) => saveOne(item as Record<string, unknown>));
        }
        return saveOne(payload as Record<string, unknown>);
      }),
    } as unknown as EntityManager;
    return em;
  };

  const dataSource = {
    transaction: jest.fn(
      async (_isolation: string, cb: (em: EntityManager) => Promise<unknown>) => {
        const workingState = cloneState(committedState);
        const em = buildEntityManager(workingState);
        const result = await cb(em);
        committedState = workingState;
        return result;
      },
    ),
  } as unknown as DataSource;

  const userCurrencyService = {
    getRateToBase: jest.fn(async (uid: string, currencyId: string, em?: EntityManager) => {
      const user = em
        ? await em.findOne(UserEntity, { where: { id: uid } })
        : committedState.users.get(uid);
      const baseId = user?.baseCurrencyId || pygId;
      if (currencyId === baseId) return 1;
      const customRate = committedState.ratesByCurrencyId.get(currencyId);
      if (customRate) return customRate;
      const baseCurr = committedState.currencies.get(baseId)!;
      const targetCurr = committedState.currencies.get(currencyId)!;
      return Number(
        (Number(baseCurr.defaultRateToUsd) / Number(targetCurr.defaultRateToUsd)).toFixed(6),
      );
    }),
  } as unknown as UserCurrencyService;

  const ensurePeriodService = {
    ensurePeriod: jest.fn(async (em: EntityManager, uid: string, periodName: string) => {
      const existing = await em.findOne(PeriodEntity, { where: { userId: uid, name: periodName } });
      if (existing) return existing;
      const [y, m] = periodName.split('-').map(Number);
      const startDate = `${periodName}-01`;
      const endDate = new Date(Date.UTC(y, m, 0)).toISOString().split('T')[0];
      return em.save(PeriodEntity, {
        userId: uid,
        name: periodName,
        startDate,
        endDate,
        status: 'OPEN',
      });
    }),
  } as unknown as EnsurePeriodService;

  const balanceUpdateService = {
    updateBalances: jest.fn().mockResolvedValue(undefined),
  } as unknown as BalanceUpdateService;

  const createCreditCardUseCase = {
    executeInTransaction: jest.fn(
      async (_em: EntityManager, _uid: string, dto: { name: string }) => {
        return `card-for-${dto.name}`;
      },
    ),
  } as unknown as CreateCreditCardUseCase;

  const useCase = new CompleteOnboardingUseCase(
    dataSource,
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
    dataSource,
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

    // Simulate pre-existing starter accounts created at register() in PYG before user chooses ARS or PYG
    // Here user chooses PYG and has Efectivo PYG (100000), Cuenta USD (10 * 7500 = 75000), and Billetera $0
    h.setState((s) => {
      for (const def of DEFAULT_STARTER_ACCOUNTS) {
        s.accounts.push({
          id: `starter-${def.name}`,
          userId: s.users.get(h.userId)!.id,
          name: def.name,
          type: def.type,
          currencyId: h.arsId, // initially different to verify currency sync!
          status: AccountStatus.INACTIVE,
          isCashOrBank: Boolean(def.isCashOrBank),
          systemRole: def.systemRole ?? null,
          isControlAccount: Boolean(def.isControlAccount),
          controlType: def.controlType ?? null,
        } as AccountEntity);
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

    // Starter accounts reactivated & synced to new baseCurrencyId
    for (const def of DEFAULT_STARTER_ACCOUNTS) {
      const starter = state.accounts.find((a) => a.name === def.name);
      expect(starter).toBeDefined();
      expect(starter!.status).toBe(AccountStatus.ACTIVE);
      expect(starter!.currencyId).toBe(h.pygId);
    }

    // Default categories created in baseCurrencyId
    for (const cat of ONBOARDING_DEFAULT_CATEGORIES) {
      const createdCat = state.accounts.find((a) => a.name === cat.name && a.type === cat.type);
      expect(createdCat).toBeDefined();
      expect(createdCat!.currencyId).toBe(h.pygId);
      expect(createdCat!.isCashOrBank).toBe(false);
    }

    // 3 liquid accounts created as ASSET + isCashOrBank = true
    const liquidAccounts = state.accounts.filter((a) => a.isCashOrBank);
    expect(liquidAccounts).toHaveLength(3);

    // 12 periods & 12 empty budgets created for current year
    const currentYear = new Date().getFullYear();
    const yearPeriods = state.periods.filter((p) => p.name.startsWith(`${currentYear}-`));
    expect(yearPeriods).toHaveLength(12);
    expect(state.budgets).toHaveLength(12);

    // ONE single compound opening transaction excluding the $0 account
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].description).toBe('Saldos iniciales de onboarding');
    expect(state.transactions[0].originModule).toBe('MANUAL');

    // 2 DEBIT lines (PYG + USD) + 1 CREDIT line (Capital) = 3 journal entries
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
          openingBalance: 2, // 2 * 1150 = 2300 ARS
        },
      ],
    });

    expect(result.initialAssets).toBe(25000);
    expect(result.initialLiabilities).toBe(12300);
    expect(result.initialNetWorth).toBe(12700);
    expect(result.creditCardsCreated).toBe(2);
    expect(h.createCreditCardUseCase.executeInTransaction).toHaveBeenCalledTimes(2);
    expect(h.createCreditCardUseCase.executeInTransaction).toHaveBeenNthCalledWith(
      1,
      expect.any(Object),
      h.userId,
      expect.objectContaining({
        name: 'Visa Santander',
        openingMode: 'EXISTING',
        openingBalance: 10000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
      }),
    );
  });

  it('throws 409 ConflictException with ONBOARDING_ALREADY_COMPLETED when user is already onboarded', async () => {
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
    ).rejects.toThrow(ConflictException);

    try {
      await h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [],
        creditCards: [],
      });
    } catch (err) {
      expect((err as ConflictException).getResponse()).toMatchObject({
        code: AuthErrorCode.ONBOARDING_ALREADY_COMPLETED,
      });
    }
  });

  it('throws NotFoundException if user does not exist', async () => {
    const h = createOnboardingHarness();

    await expect(
      h.useCase.execute('99999999-9999-4999-8999-999999999999', {
        baseCurrencyId: h.pygId,
        accounts: [],
        creditCards: [],
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rolls back completely on failure (invalid currency, duplicate names, or credit card error)', async () => {
    const h = createOnboardingHarness();

    // 1. Invalid base currency
    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: '99999999-9999-4999-8999-999999999999',
        accounts: [{ name: 'Cash', currencyId: h.pygId, initialBalance: 1000 }],
        creditCards: [],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().users.get(h.userId)!.isOnboarded).toBe(false);

    // 2. Duplicate account names (case-insensitive trimmed)
    await expect(
      h.useCase.execute(h.userId, {
        baseCurrencyId: h.pygId,
        accounts: [
          { name: 'Efectivo', currencyId: h.pygId, initialBalance: 1000 },
          { name: ' efectivo ', currencyId: h.pygId, initialBalance: 500 },
        ],
        creditCards: [],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().transactions).toHaveLength(0);

    // 3. Downstream failure during credit card creation rolls back entire state
    (h.createCreditCardUseCase.executeInTransaction as jest.Mock).mockRejectedValueOnce(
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
        const period = {
          id: `existing-period-${m + 1}`,
          userId: h.userId,
          name,
          startDate: `${name}-01`,
          endDate: new Date(Date.UTC(currentYear, m + 1, 0)).toISOString().split('T')[0],
          status: 'OPEN',
        } as PeriodEntity;
        s.periods.push(period);
        s.budgets.push({
          id: `existing-budget-${m + 1}`,
          userId: h.userId,
          periodId: period.id,
          name: `Mes ${m + 1}`,
        } as BudgetEntity);
      }

      s.accounts.push({
        id: 'existing-salary',
        userId: h.userId,
        name: 'Salario',
        type: AccountType.INCOME,
        currencyId: h.usdId,
        status: AccountStatus.ACTIVE,
        isCashOrBank: false,
      } as AccountEntity);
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

    expect(h.createCreditCardUseCase.executeInTransaction).toHaveBeenCalledWith(
      expect.any(Object),
      h.userId,
      expect.objectContaining({
        name: 'Visa PYG',
        openingBalance: 50000,
      }),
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
    ).rejects.toThrow(BadRequestException);

    expect(h.getState().accounts).toHaveLength(0);
    expect(h.getState().transactions).toHaveLength(0);
    expect(h.getState().users.get(h.userId)!.isOnboarded).toBe(false);
  });
});
