import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceRepository } from '@/periods/domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('BalanceUpdateService', () => {
  const userId = 'user-1';
  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let balanceRepoMock: jest.Mocked<AccountPeriodBalanceRepository>;
  let queryPortMock: jest.Mocked<PeriodBalanceQueryPort>;
  let service: BalanceUpdateService;

  const pJan = new Period('p-jan', userId, '2026-01', '2026-01-01', '2026-01-31', 'CLOSED');
  const pFeb = new Period('p-feb', userId, '2026-02', '2026-02-01', '2026-02-28', 'OPEN');
  const pMar = new Period('p-mar', userId, '2026-03', '2026-03-01', '2026-03-31', 'OPEN');

  beforeEach(() => {
    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn(),
      saveMany: jest.fn(),
    };

    balanceRepoMock = {
      findOneByAccountAndPeriod: jest.fn(),
      findByPeriod: jest.fn(),
      findByAccountsAndPeriods: jest.fn(),
      save: jest.fn(async (b: AccountPeriodBalance) => b),
      saveMany: jest.fn(async (bs: AccountPeriodBalance[]) => bs),
    };

    queryPortMock = {
      findUserAccounts: jest.fn(),
      ensureDefaultBudget: jest.fn(),
      ensureDefaultBudgets: jest.fn(),
    };

    service = new BalanceUpdateService(periodRepoMock, balanceRepoMock, queryPortMock);
  });

  describe('updateBalances', () => {
    it('returns early when changes array is empty', async () => {
      await service.updateBalances(userId, '2026-02-15', []);
      expect(periodRepoMock.findAllByUserOrdered).not.toHaveBeenCalled();
    });

    it('throws DomainValidationException when user has no periods', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([]);

      await expect(
        service.updateBalances(userId, '2026-02-15', [
          { accountId: 'acc-1', debitDiff: 100, creditDiff: 0 },
        ]),
      ).rejects.toThrow(DomainValidationException);
    });

    it('throws DomainValidationException when transaction date has no matching period', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan, pFeb]);

      await expect(
        service.updateBalances(userId, '2026-05-01', [
          { accountId: 'acc-1', debitDiff: 100, creditDiff: 0 },
        ]),
      ).rejects.toThrow(DomainValidationException);
    });

    it('throws DomainValidationException when an affected account is not found', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pFeb]);
      queryPortMock.findUserAccounts.mockResolvedValue([]);
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([]);

      await expect(
        service.updateBalances(userId, '2026-02-15', [
          { accountId: 'missing-acc', debitDiff: 100, creditDiff: 0 },
        ]),
      ).rejects.toThrow(DomainValidationException);
    });

    it('creates missing current balance inheriting permanent opening and rolls forward chronologically', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan, pFeb, pMar]);
      queryPortMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-asset', userId, type: 'ASSET' },
        { id: 'acc-income', userId, type: 'INCOME' },
      ]);

      // Future period (March) already has existing balances with activity
      const marAsset = new AccountPeriodBalance(
        'b-mar-asset',
        'acc-asset',
        'p-mar',
        1000,
        200,
        50,
        1150,
      );
      const marIncome = new AccountPeriodBalance(
        'b-mar-inc',
        'acc-income',
        'p-mar',
        0,
        0,
        300,
        300,
      );
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([marAsset, marIncome]);

      // Feb balances missing -> will look up Jan previous balances
      balanceRepoMock.findOneByAccountAndPeriod.mockImplementation(async (accId, pId) => {
        if (accId === 'acc-asset' && pId === 'p-jan') {
          return new AccountPeriodBalance('b-jan-asset', 'acc-asset', 'p-jan', 0, 1000, 0, 1000);
        }
        if (accId === 'acc-income' && pId === 'p-jan') {
          return new AccountPeriodBalance('b-jan-inc', 'acc-income', 'p-jan', 0, 0, 500, 500);
        }
        return null;
      });

      await service.updateBalances(userId, '2026-02-10', [
        { accountId: 'acc-asset', debitDiff: 400, creditDiff: 0 },
        { accountId: 'acc-asset', debitDiff: 100, creditDiff: 50 },
        { accountId: 'acc-income', debitDiff: 0, creditDiff: 450 },
      ]);

      // Saved Feb balances for asset (opening 1000 + 500 - 50 = 1450) and income (opening 0 + 450 = 450)
      expect(balanceRepoMock.save).toHaveBeenCalledTimes(2);
      expect(balanceRepoMock.save).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acc-asset',
          periodId: 'p-feb',
          openingBalance: 1000,
          totalDebits: 500,
          totalCredits: 50,
          closingBalance: 1450,
        }),
      );
      expect(balanceRepoMock.save).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acc-income',
          periodId: 'p-feb',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 450,
          closingBalance: 450,
        }),
      );

      // Propagated March balances: asset opening becomes 1450 -> closing 1450 + 200 - 50 = 1600; income stays opening 0 -> closing 300
      expect(balanceRepoMock.saveMany).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: 'acc-asset',
          periodId: 'p-mar',
          openingBalance: 1450,
          closingBalance: 1600,
        }),
        expect.objectContaining({
          accountId: 'acc-income',
          periodId: 'p-mar',
          openingBalance: 0,
          closingBalance: 300,
        }),
      ]);
    });

    it('creates missing future balance snapshots when rolling forward', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pFeb, pMar]);
      queryPortMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-liab', userId, type: 'LIABILITY' },
      ]);
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([]);
      balanceRepoMock.findOneByAccountAndPeriod.mockResolvedValue(
        new AccountPeriodBalance('b-feb-liab', 'acc-liab', 'p-feb', 100, 0, 200, 300),
      );

      await service.updateBalances(userId, '2026-02-20', [
        { accountId: 'acc-liab', debitDiff: 50, creditDiff: 150 },
      ]);

      expect(balanceRepoMock.save).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acc-liab',
          periodId: 'p-feb',
          totalDebits: 50,
          totalCredits: 350,
          closingBalance: 400,
        }),
      );
      expect(balanceRepoMock.saveMany).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: 'acc-liab',
          periodId: 'p-mar',
          openingBalance: 400,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 400,
        }),
      ]);
    });
  });

  describe('propagateBalancesFromPeriod', () => {
    it('throws when user has no periods or target period does not exist', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([]);
      await expect(service.propagateBalancesFromPeriod(userId, 'p-jan')).rejects.toThrow(
        DomainValidationException,
      );

      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan]);
      await expect(service.propagateBalancesFromPeriod(userId, 'missing')).rejects.toThrow(
        DomainValidationException,
      );
    });

    it('short-circuits when there are no future periods or no balances in target period', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan]);
      await service.propagateBalancesFromPeriod(userId, 'p-jan');
      expect(balanceRepoMock.findByPeriod).not.toHaveBeenCalled();

      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan, pFeb]);
      balanceRepoMock.findByPeriod.mockResolvedValue([]);
      await service.propagateBalancesFromPeriod(userId, 'p-jan');
      expect(balanceRepoMock.saveMany).not.toHaveBeenCalled();
    });

    it('propagates balances forward from target period to all subsequent periods', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan, pFeb, pMar]);
      balanceRepoMock.findByPeriod.mockResolvedValue([
        new AccountPeriodBalance('b1', 'acc-eq', 'p-jan', 0, 0, 5000, 5000),
        new AccountPeriodBalance('b2', 'acc-exp', 'p-jan', 0, 200, 0, 200),
      ]);
      queryPortMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-eq', userId, type: 'EQUITY' },
        { id: 'acc-exp', userId, type: 'EXPENSE' },
      ]);
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([
        new AccountPeriodBalance('b-feb-eq', 'acc-eq', 'p-feb', 1000, 0, 1000, 2000),
      ]);

      await service.propagateBalancesFromPeriod(userId, 'p-jan');

      expect(balanceRepoMock.saveMany).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: 'acc-eq',
          periodId: 'p-feb',
          openingBalance: 5000,
          closingBalance: 6000,
        }),
        expect.objectContaining({
          accountId: 'acc-eq',
          periodId: 'p-mar',
          openingBalance: 6000,
          closingBalance: 6000,
        }),
        expect.objectContaining({
          accountId: 'acc-exp',
          periodId: 'p-feb',
          openingBalance: 0,
          closingBalance: 0,
        }),
        expect.objectContaining({
          accountId: 'acc-exp',
          periodId: 'p-mar',
          openingBalance: 0,
          closingBalance: 0,
        }),
      ]);
    });

    it('skips future periods without id and balances whose account is missing', async () => {
      const pNoId = new Period(undefined, userId, '2026-04', '2026-04-01', '2026-04-30', 'OPEN');
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([pJan, pFeb, pNoId]);
      balanceRepoMock.findByPeriod.mockResolvedValue([
        new AccountPeriodBalance('b1', 'acc-missing', 'p-jan', 0, 0, 100, 100),
        new AccountPeriodBalance('b2', 'acc-eq', 'p-jan', 0, 0, 500, 500),
      ]);
      queryPortMock.findUserAccounts.mockResolvedValue([{ id: 'acc-eq', userId, type: 'EQUITY' }]);
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([]);

      await service.propagateBalancesFromPeriod(userId, 'p-jan');

      expect(balanceRepoMock.saveMany).toHaveBeenCalledWith([
        expect.objectContaining({
          accountId: 'acc-eq',
          periodId: 'p-feb',
          openingBalance: 500,
          closingBalance: 500,
        }),
      ]);
    });
  });
});
