import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceRepository } from '@/periods/domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('EnsurePeriodService', () => {
  const userId = 'user-1';
  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let balanceRepoMock: jest.Mocked<AccountPeriodBalanceRepository>;
  let queryPortMock: jest.Mocked<PeriodBalanceQueryPort>;
  let service: EnsurePeriodService;

  beforeEach(() => {
    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn(
        async (p: Period) =>
          new Period(`id-${p.name}`, p.userId, p.name, p.startDate, p.endDate, p.status),
      ),
      saveMany: jest.fn(),
    };

    balanceRepoMock = {
      findOneByAccountAndPeriod: jest.fn(),
      findByPeriod: jest.fn().mockResolvedValue([]),
      findByAccountsAndPeriods: jest.fn(),
      save: jest.fn(),
      saveMany: jest.fn(async (bs: AccountPeriodBalance[]) => bs),
    };

    queryPortMock = {
      findUserAccounts: jest.fn().mockResolvedValue([]),
      ensureDefaultBudget: jest.fn().mockResolvedValue(undefined),
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };

    service = new EnsurePeriodService(periodRepoMock, balanceRepoMock, queryPortMock);
  });

  describe('ensurePeriod', () => {
    it.each(['', '2026', '2026-00', '2026-13', 'abcd-01'])(
      'throws DomainValidationException for invalid period %j',
      async (badInput) => {
        await expect(service.ensurePeriod(userId, badInput)).rejects.toThrow(
          DomainValidationException,
        );
      },
    );

    it('normalizes YYYY-MM-DD to YYYY-MM and returns existing period immediately', async () => {
      const existing = new Period('p-aug', userId, '2026-08', '2026-08-01', '2026-08-31', 'OPEN');
      periodRepoMock.findByUserAndName.mockResolvedValue(existing);

      const result = await service.ensurePeriod(userId, '2026-08-19');

      expect(periodRepoMock.findByUserAndName).toHaveBeenCalledWith(userId, '2026-08');
      expect(result).toBe(existing);
      expect(periodRepoMock.save).not.toHaveBeenCalled();
    });

    it('creates a single period with default budget and initial account balances when no prior period exists', async () => {
      periodRepoMock.findByUserAndName.mockResolvedValue(null);
      periodRepoMock.findLatestPriorByName.mockResolvedValue(null);
      periodRepoMock.findLatestBeforeStartDate.mockResolvedValue(null);
      queryPortMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-1', userId, type: 'ASSET' },
        { id: 'acc-2', userId, type: 'INCOME' },
      ]);

      const result = await service.ensurePeriod(userId, '2026-02');

      expect(result.name).toBe('2026-02');
      expect(result.startDate).toBe('2026-02-01');
      expect(result.endDate).toBe('2026-02-28');
      expect(queryPortMock.ensureDefaultBudget).toHaveBeenCalledWith(
        userId,
        'id-2026-02',
        'Febrero 2026',
      );
      expect(balanceRepoMock.saveMany).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: 'acc-1',
          periodId: 'id-2026-02',
          openingBalance: 0,
          closingBalance: 0,
        }),
        expect.objectContaining({
          accountId: 'acc-2',
          periodId: 'id-2026-02',
          openingBalance: 0,
          closingBalance: 0,
        }),
      ]);
    });

    it('fills intermediate gap months across year boundary and inherits permanent balances only', async () => {
      const novPeriod = new Period(
        'id-2026-11',
        userId,
        '2026-11',
        '2026-11-01',
        '2026-11-30',
        'CLOSED',
      );
      const createdByMonth = new Map<string, Period>([['2026-11', novPeriod]]);

      periodRepoMock.findByUserAndName.mockImplementation(
        async (_uid, name) => createdByMonth.get(name) ?? null,
      );
      periodRepoMock.findLatestPriorByName.mockResolvedValue(novPeriod);
      periodRepoMock.findLatestBeforeStartDate.mockImplementation(async (_uid, startDate) => {
        if (startDate === '2026-12-01') return novPeriod;
        if (startDate === '2027-01-01') return createdByMonth.get('2026-12') ?? null;
        if (startDate === '2027-02-01') return createdByMonth.get('2027-01') ?? null;
        return null;
      });
      periodRepoMock.save.mockImplementation(async (p) => {
        const saved = new Period(
          `id-${p.name}`,
          p.userId,
          p.name,
          p.startDate,
          p.endDate,
          p.status,
        );
        createdByMonth.set(p.name, saved);
        return saved;
      });

      queryPortMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-asset', userId, type: 'ASSET' },
        { id: 'acc-exp', userId, type: 'EXPENSE' },
      ]);

      balanceRepoMock.findByPeriod.mockImplementation(async (periodId) => {
        if (periodId === 'id-2026-11') {
          return [
            new AccountPeriodBalance('b1', 'acc-asset', 'id-2026-11', 0, 1500, 0, 1500),
            new AccountPeriodBalance('b2', 'acc-exp', 'id-2026-11', 0, 300, 0, 300),
          ];
        }
        return [];
      });

      const target = await service.ensurePeriod(userId, '2027-02');

      expect(target.name).toBe('2027-02');
      expect(periodRepoMock.save).toHaveBeenCalledTimes(3);
      expect(periodRepoMock.save.mock.calls.map((c) => c[0].name)).toEqual([
        '2026-12',
        '2027-01',
        '2027-02',
      ]);
      expect(queryPortMock.ensureDefaultBudget).toHaveBeenCalledWith(
        userId,
        'id-2026-12',
        'Diciembre 2026',
      );
      expect(queryPortMock.ensureDefaultBudget).toHaveBeenCalledWith(
        userId,
        'id-2027-01',
        'Enero 2027',
      );
      expect(queryPortMock.ensureDefaultBudget).toHaveBeenCalledWith(
        userId,
        'id-2027-02',
        'Febrero 2027',
      );
      // First created month (2026-12) inherits 1500 for ASSET and 0 for EXPENSE
      expect(balanceRepoMock.saveMany.mock.calls[0][0]).toEqual([
        expect.objectContaining({
          accountId: 'acc-asset',
          periodId: 'id-2026-12',
          openingBalance: 1500,
          closingBalance: 1500,
        }),
        expect.objectContaining({
          accountId: 'acc-exp',
          periodId: 'id-2026-12',
          openingBalance: 0,
          closingBalance: 0,
        }),
      ]);
    });
  });

  describe('execute', () => {
    it('validates DTO via EnsurePeriodRequestSchema and returns EnsurePeriodResponse', async () => {
      const existing = new Period('p-1', userId, '2026-08', '2026-08-01', '2026-08-31', 'OPEN');
      periodRepoMock.findByUserAndName.mockResolvedValue(existing);

      const response = await service.execute(userId, { period: '2026-08' });

      expect(response).toEqual({
        id: 'p-1',
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
        userId,
        created: true,
      });
    });

    it('rejects malformed DTO input via Zod schema', async () => {
      await expect(service.execute(userId, { period: 'bad' })).rejects.toThrow();
    });
  });
});
