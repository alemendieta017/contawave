import { Test, TestingModule } from '@nestjs/testing';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import {
  PeriodAccountSummary,
  PeriodBalanceQueryPort,
} from '@/periods/application/ports/period-balance-query.port';
import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceRepository } from '@/periods/domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('EnsurePeriodService Auto-Provisioning & Continuous Gap Filling Tests (US1)', () => {
  let ensurePeriodService: EnsurePeriodService;
  let storedPeriods: Period[] = [];
  let storedBudgets: Array<{ periodId: string; name: string }> = [];
  let storedBalances: AccountPeriodBalance[] = [];

  const mockAccounts: PeriodAccountSummary[] = [
    {
      id: 'acc-asset',
      userId: 'user-1',
      type: 'ASSET',
    },
    {
      id: 'acc-income',
      userId: 'user-1',
      type: 'INCOME',
    },
  ];

  const genId = () => `id-${Math.random().toString(36).substring(2, 11)}`;

  beforeEach(async () => {
    storedPeriods = [];
    storedBudgets = [];
    storedBalances = [];

    const periodRepoMock: jest.Mocked<PeriodRepository> = {
      findByIdAndUser: jest.fn(
        async (periodId: string, userId: string) =>
          storedPeriods.find((p) => p.id === periodId && p.userId === userId) ?? null,
      ),
      findByUserAndName: jest.fn(
        async (userId: string, name: string) =>
          storedPeriods.find((p) => p.userId === userId && p.name === name) ?? null,
      ),
      findLatestPriorByName: jest.fn(async (userId: string, targetMonthName: string) => {
        const matching = storedPeriods
          .filter((p) => p.userId === userId && p.name < targetMonthName)
          .sort((a, b) => b.name.localeCompare(a.name));
        return matching[0] ?? null;
      }),
      findLatestBeforeStartDate: jest.fn(async (userId: string, startDate: string) => {
        const matching = storedPeriods
          .filter((p) => p.userId === userId && p.endDate < startDate)
          .sort((a, b) => b.endDate.localeCompare(a.endDate));
        return matching[0] ?? null;
      }),
      findAllByUserOrdered: jest.fn(async (userId: string) =>
        storedPeriods
          .filter((p) => p.userId === userId)
          .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      ),
      save: jest.fn(async (period: Period) => {
        const saved = new Period(
          period.id ?? genId(),
          period.userId,
          period.name,
          period.startDate,
          period.endDate,
          period.status,
        );
        storedPeriods.push(saved);
        return saved;
      }),
      saveMany: jest.fn(async (periods: Period[]) => {
        const savedList = periods.map(
          (p) => new Period(p.id ?? genId(), p.userId, p.name, p.startDate, p.endDate, p.status),
        );
        storedPeriods.push(...savedList);
        return savedList;
      }),
    };

    const balanceRepoMock: jest.Mocked<AccountPeriodBalanceRepository> = {
      findOneByAccountAndPeriod: jest.fn(
        async (accountId: string, periodId: string) =>
          storedBalances.find((b) => b.accountId === accountId && b.periodId === periodId) ?? null,
      ),
      findByPeriod: jest.fn(async (periodId: string) =>
        storedBalances.filter((b) => b.periodId === periodId),
      ),
      findByAccountsAndPeriods: jest.fn(async (accountIds: string[], periodIds: string[]) =>
        storedBalances.filter(
          (b) => accountIds.includes(b.accountId) && periodIds.includes(b.periodId),
        ),
      ),
      save: jest.fn(async (balance: AccountPeriodBalance) => {
        const saved = new AccountPeriodBalance(
          balance.id ?? genId(),
          balance.accountId,
          balance.periodId,
          balance.openingBalance,
          balance.totalDebits,
          balance.totalCredits,
          balance.closingBalance,
        );
        storedBalances.push(saved);
        return saved;
      }),
      saveMany: jest.fn(async (balances: AccountPeriodBalance[]) => {
        const savedList = balances.map(
          (b) =>
            new AccountPeriodBalance(
              b.id ?? genId(),
              b.accountId,
              b.periodId,
              b.openingBalance,
              b.totalDebits,
              b.totalCredits,
              b.closingBalance,
            ),
        );
        storedBalances.push(...savedList);
        return savedList;
      }),
    };

    const periodBalanceQueryMock: jest.Mocked<PeriodBalanceQueryPort> = {
      findUserAccounts: jest.fn().mockResolvedValue(mockAccounts),
      ensureDefaultBudget: jest.fn(async (_userId: string, periodId: string, name: string) => {
        if (!storedBudgets.some((b) => b.periodId === periodId)) {
          storedBudgets.push({ periodId, name });
        }
      }),
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EnsurePeriodService,
        { provide: PeriodRepository, useValue: periodRepoMock },
        { provide: AccountPeriodBalanceRepository, useValue: balanceRepoMock },
        { provide: PeriodBalanceQueryPort, useValue: periodBalanceQueryMock },
      ],
    }).compile();

    ensurePeriodService = module.get<EnsurePeriodService>(EnsurePeriodService);
  });

  it('should auto-provision a single monthly period when no prior periods exist', async () => {
    const userId = 'user-1';
    const period = await ensurePeriodService.ensurePeriod(userId, '2026-01');

    expect(period.name).toBe('2026-01');
    expect(period.startDate).toBe('2026-01-01');
    expect(period.endDate).toBe('2026-01-31');
    expect(period.status).toBe('OPEN');
    expect(period.userId).toBe(userId);

    // Should create a budget envelope
    expect(storedBudgets).toHaveLength(1);
    expect(storedBudgets[0].periodId).toBe(period.id);
    expect(storedBudgets[0].name).toBe('Enero 2026');

    // Should create initial balances for user accounts
    expect(storedBalances).toHaveLength(2);
    const assetBalance = storedBalances.find((b) => b.accountId === 'acc-asset');
    expect(assetBalance?.openingBalance).toBe(0);
    expect(assetBalance?.closingBalance).toBe(0);
  });

  it('should throw DomainValidationException if period format is invalid', async () => {
    await expect(ensurePeriodService.ensurePeriod('user-1', 'invalid-date')).rejects.toThrow(
      DomainValidationException,
    );
    await expect(ensurePeriodService.ensurePeriod('user-1', '2026-13')).rejects.toThrow(
      DomainValidationException,
    );
    await expect(ensurePeriodService.ensurePeriod('user-1', '')).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('should automatically fill gaps when ensuring a future period', async () => {
    const userId = 'user-1';
    // First, establish period 2025-10
    await ensurePeriodService.ensurePeriod(userId, '2025-10');
    expect(storedPeriods).toHaveLength(1);

    // Now request 2026-02 (gap: 2025-11, 2025-12, 2026-01, 2026-02)
    const targetPeriod = await ensurePeriodService.ensurePeriod(userId, '2026-02');

    expect(targetPeriod.name).toBe('2026-02');
    expect(storedPeriods).toHaveLength(5);
    const periodNames = storedPeriods.map((p) => p.name).sort();
    expect(periodNames).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02']);

    // Check that each gap period got a budget envelope
    expect(storedBudgets).toHaveLength(5);
  });

  it('should reuse existing period without creating duplicates', async () => {
    const userId = 'user-1';
    const firstCall = await ensurePeriodService.ensurePeriod(userId, '2026-05');
    const secondCall = await ensurePeriodService.ensurePeriod(userId, '2026-05');

    expect(firstCall.id).toBe(secondCall.id);
    expect(storedPeriods).toHaveLength(1);
  });

  it('should carry forward closing balances from immediately preceding period for real accounts and 0 for P&L', async () => {
    const userId = 'user-1';
    // Create initial period 2026-01
    const p1 = await ensurePeriodService.ensurePeriod(userId, '2026-01');

    // Simulate journal activity closing balance in 2026-01
    const balAsset = storedBalances.find(
      (b) => b.accountId === 'acc-asset' && b.periodId === p1.id,
    )!;
    balAsset.closingBalance = 5000;
    const balIncome = storedBalances.find(
      (b) => b.accountId === 'acc-income' && b.periodId === p1.id,
    )!;
    balIncome.closingBalance = 3000;

    // Now ensure next month 2026-02
    const p2 = await ensurePeriodService.ensurePeriod(userId, '2026-02');

    const p2AssetBal = storedBalances.find(
      (b) => b.accountId === 'acc-asset' && b.periodId === p2.id,
    )!;
    const p2IncomeBal = storedBalances.find(
      (b) => b.accountId === 'acc-income' && b.periodId === p2.id,
    )!;

    // Real account carries forward closing balance (5000)
    expect(p2AssetBal.openingBalance).toBe(5000);
    expect(p2AssetBal.closingBalance).toBe(5000);

    // Temporary/P&L account resets opening balance to 0
    expect(p2IncomeBal.openingBalance).toBe(0);
    expect(p2IncomeBal.closingBalance).toBe(0);
  });

  it('should support execute() returning EnsurePeriodResponse for API controller', async () => {
    const response = await ensurePeriodService.execute('user-1', { period: '2026-08' });
    expect(response.created).toBe(true);
    expect(response.name).toBe('2026-08');
    expect(response.startDate).toBe('2026-08-01');
    expect(response.endDate).toBe('2026-08-31');
    expect(response.status).toBe('OPEN');
  });
});
