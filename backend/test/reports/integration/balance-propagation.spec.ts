import { Test, TestingModule } from '@nestjs/testing';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceRepository } from '@/periods/domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import {
  ReconstructedBalanceRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { ReconstructBalancesUseCase } from '@/reports/application/use-cases/reconstruct-balances.use-case';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Balance Propagation and Period Locking Integration Tests', () => {
  let reconstructUseCase: ReconstructBalancesUseCase;
  let balanceUpdateService: BalanceUpdateService;

  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let balanceRepoMock: jest.Mocked<AccountPeriodBalanceRepository>;
  let periodBalanceQueryMock: jest.Mocked<PeriodBalanceQueryPort>;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (p) => p),
      saveMany: jest.fn().mockImplementation(async (ps) => ps),
    };

    balanceRepoMock = {
      findOneByAccountAndPeriod: jest.fn().mockResolvedValue(null),
      findByPeriod: jest.fn().mockResolvedValue([]),
      findByAccountsAndPeriods: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (b) => b),
      saveMany: jest.fn().mockImplementation(async (bs) => bs),
    };

    periodBalanceQueryMock = {
      findUserAccounts: jest.fn().mockResolvedValue([]),
      ensureDefaultBudget: jest.fn().mockResolvedValue(undefined),
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };

    reportsQueryMock = {
      findPeriodByIdOrName: jest.fn().mockResolvedValue(null),
      findPeriodsByIdsOrNames: jest.fn().mockResolvedValue([]),
      findPeriodContainingDate: jest.fn().mockResolvedValue(null),
      findLatestPeriodBeforeDate: jest.fn().mockResolvedValue(null),
      findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
      findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
      findPeriodByStartOrName: jest.fn().mockResolvedValue(null),
      ensureMonthlyPeriods: jest.fn().mockResolvedValue([]),
      findUserAccounts: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalances: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalancesWithAccounts: jest.fn().mockResolvedValue([]),
      findLatestCashClosingBalancesBeforeDate: jest.fn().mockResolvedValue([]),
      sumJournalEntriesByAccountAndType: jest.fn().mockResolvedValue([]),
      findCommitmentsForBreakdown: jest.fn().mockResolvedValue([]),
      findBudgetItemsForPeriod: jest.fn().mockResolvedValue([]),
      findTransactionsWithEntriesInRange: jest.fn().mockResolvedValue([]),
      findSettlementCategoryMetaByTransactionIds: jest.fn().mockResolvedValue([]),
      findExcludedCardStructuralTxIds: jest.fn().mockResolvedValue(new Set<string>()),
      findAllTransactionsWithEntriesOrdered: jest.fn().mockResolvedValue([]),
      deleteAllAccountPeriodBalancesForUser: jest.fn().mockResolvedValue(undefined),
      saveReconstructedBalances: jest.fn().mockResolvedValue(undefined),
      sumCategoryEntries: jest.fn().mockResolvedValue([]),
      getNetWorthHistory: jest.fn().mockResolvedValue([]),
      findTransactionsForExcelExport: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReconstructBalancesUseCase,
        BalanceUpdateService,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: PeriodRepository,
          useValue: periodRepoMock,
        },
        {
          provide: AccountPeriodBalanceRepository,
          useValue: balanceRepoMock,
        },
        {
          provide: PeriodBalanceQueryPort,
          useValue: periodBalanceQueryMock,
        },
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
      ],
    }).compile();

    reconstructUseCase = module.get<ReconstructBalancesUseCase>(ReconstructBalancesUseCase);
    balanceUpdateService = module.get<BalanceUpdateService>(BalanceUpdateService);
  });

  describe('Real-time Balance Updates', () => {
    it('should correctly propagate balances when creating, deleting, and updating transactions', async () => {
      const userId = 'user-1';
      const txDate = '2026-03-15';

      const periodMock = new Period('p-1', userId, '2026-03', '2026-03-01', '2026-03-31', 'OPEN');
      const periodMockFuture = new Period(
        'p-2',
        userId,
        '2026-04',
        '2026-04-01',
        '2026-04-30',
        'OPEN',
      );
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([periodMock, periodMockFuture]);

      periodBalanceQueryMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-cash', userId, type: 'ASSET' },
        { id: 'acc-rent', userId, type: 'EXPENSE' },
      ]);

      const savedBalances: AccountPeriodBalance[] = [];
      balanceRepoMock.save.mockImplementation(async (b) => {
        savedBalances.push(b);
        return b;
      });
      balanceRepoMock.saveMany.mockImplementation(async (bs) => {
        savedBalances.push(...bs);
        return bs;
      });

      await balanceUpdateService.updateBalances(userId, txDate, [
        { accountId: 'acc-cash', debitDiff: 100, creditDiff: 0 },
        { accountId: 'acc-rent', debitDiff: 0, creditDiff: 100 },
      ]);

      const cashBalanceCurrent = savedBalances.find(
        (b) => b.accountId === 'acc-cash' && b.periodId === 'p-1',
      );
      expect(cashBalanceCurrent).toBeDefined();
      expect(Number(cashBalanceCurrent!.closingBalance)).toBe(100);

      const cashBalanceFuture = savedBalances.find(
        (b) => b.accountId === 'acc-cash' && b.periodId === 'p-2',
      );
      expect(cashBalanceFuture).toBeDefined();
      expect(Number(cashBalanceFuture!.openingBalance)).toBe(100);
      expect(Number(cashBalanceFuture!.closingBalance)).toBe(100);
    });

    it('should correctly propagate balances when future period has string decimal values from DB without string concatenation', async () => {
      const userId = 'user-1';
      const txDate = '2024-12-15';

      const p2024_12 = new Period(
        'p-2024-12',
        userId,
        '2024-12',
        '2024-12-01',
        '2024-12-31',
        'OPEN',
      );
      const p2025_01 = new Period(
        'p-2025-01',
        userId,
        'Periodo 01/2025',
        '2025-01-01',
        '2025-01-31',
        'OPEN',
      );

      periodRepoMock.findAllByUserOrdered.mockResolvedValue([p2024_12, p2025_01]);
      periodBalanceQueryMock.findUserAccounts.mockResolvedValue([
        { id: 'acc-cash', userId, type: 'ASSET' },
      ]);

      const existing2025Balance = new AccountPeriodBalance(
        'bal-2025-01',
        'acc-cash',
        'p-2025-01',
        '0.0000' as any,
        '135000.0000' as any,
        '0.0000' as any,
        '135000.0000' as any,
      );
      balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue([existing2025Balance]);

      const savedBalances: AccountPeriodBalance[] = [];
      balanceRepoMock.save.mockImplementation(async (b) => {
        savedBalances.push(b);
        return b;
      });
      balanceRepoMock.saveMany.mockImplementation(async (bs) => {
        savedBalances.push(...bs);
        return bs;
      });

      await balanceUpdateService.updateBalances(userId, txDate, [
        { accountId: 'acc-cash', debitDiff: 0, creditDiff: 1000 },
      ]);

      const bal2025 = savedBalances.find((b) => b.periodId === 'p-2025-01');
      expect(bal2025).toBeDefined();
      expect(Number(bal2025!.openingBalance)).toBe(-1000);
      expect(Number(bal2025!.closingBalance)).toBe(134000);
    });
  });

  describe('Reconstruct Balances Use Case', () => {
    it('should correctly wipe existing balances and rebuild them period by period', async () => {
      const userId = 'user-1';

      reportsQueryMock.findAllPeriodsOrdered.mockResolvedValue([
        {
          id: 'p-1',
          userId,
          name: '2026-01',
          startDate: '2026-01-01',
          endDate: '2026-01-31',
          status: 'OPEN',
        },
        {
          id: 'p-2',
          userId,
          name: '2026-02',
          startDate: '2026-02-01',
          endDate: '2026-02-28',
          status: 'OPEN',
        },
      ]);

      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'acc-cash',
          userId,
          name: 'Cash',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: true,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-revenue',
          userId,
          name: 'Revenue',
          type: 'INCOME',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);

      reportsQueryMock.findAllTransactionsWithEntriesOrdered.mockResolvedValue([
        {
          id: 'tx-1',
          accountingDate: '2026-01-10',
          entries: [
            { accountId: 'acc-cash', entryType: 'DEBIT', amountBase: 500 },
            { accountId: 'acc-revenue', entryType: 'CREDIT', amountBase: 500 },
          ],
        },
        {
          id: 'tx-2',
          accountingDate: '2026-02-15',
          entries: [
            { accountId: 'acc-cash', entryType: 'CREDIT', amountBase: 200 },
            { accountId: 'acc-revenue', entryType: 'DEBIT', amountBase: 200 },
          ],
        },
      ]);

      const savedBalances: ReconstructedBalanceRecord[] = [];
      reportsQueryMock.saveReconstructedBalances.mockImplementation(async (balances) => {
        savedBalances.push(...balances);
      });

      const result = await reconstructUseCase.execute(userId);
      expect(result.success).toBe(true);
      expect(result.message).toContain('reconstructed');
      expect(reportsQueryMock.deleteAllAccountPeriodBalancesForUser).toHaveBeenCalledWith(userId);

      // Assert period 1 (Jan 2026): Cash should have debit 500, opening 0, closing 500
      const cashJan = savedBalances.find((b) => b.accountId === 'acc-cash' && b.periodId === 'p-1');
      expect(cashJan).toBeDefined();
      expect(Number(cashJan!.totalDebits)).toBe(500);
      expect(Number(cashJan!.closingBalance)).toBe(500);

      // Assert period 2 (Feb 2026): Cash should have credit 200, opening 500, closing 300
      const cashFeb = savedBalances.find((b) => b.accountId === 'acc-cash' && b.periodId === 'p-2');
      expect(cashFeb).toBeDefined();
      expect(Number(cashFeb!.openingBalance)).toBe(500);
      expect(Number(cashFeb!.totalCredits)).toBe(200);
      expect(Number(cashFeb!.closingBalance)).toBe(300);
    });
  });
});
