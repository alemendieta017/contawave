import { DeleteBudgetMatrixRowUseCase } from '@/budgets/application/use-cases/delete-budget-matrix-row.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('DeleteBudgetMatrixRowUseCase', () => {
  let useCase: DeleteBudgetMatrixRowUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn(),
      saveEnvelope: jest.fn(),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn(),
      findItemsByBudgetIdsAndAccount: jest.fn(),
      saveItem: jest.fn(),
      saveItems: jest.fn(),
      deleteItems: jest.fn(),
      deleteItemsByBudgetId: jest.fn(),
      deleteMatrixRows: jest.fn(),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn(),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn(),
      findPeriodByUserAndName: jest.fn(),
      findAllPeriodsByUser: jest.fn(),
      findPeriodsByNames: jest.fn(),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn(),
      findActiveMatrixAccounts: jest.fn(),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn(),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn(),
      getInitialCashBalanceForPeriod: jest.fn(),
    };

    useCase = new DeleteBudgetMatrixRowUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('returns deletedCount 0 when user has no periods', async () => {
    analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([]);

    const result = await useCase.execute('user-1', 'rolling', 'acc-1');

    expect(result).toEqual({ success: true, deletedCount: 0 });
    expect(budgetRepoMock.findByUserAndPeriodIds).not.toHaveBeenCalled();
    expect(budgetRepoMock.deleteMatrixRows).not.toHaveBeenCalled();
  });

  it('returns deletedCount 0 when user has no budgets for existing periods', async () => {
    analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([
      {
        id: 'p-1',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      },
    ]);
    budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([]);

    const result = await useCase.execute('user-1', 'rolling', 'acc-1');

    expect(result).toEqual({ success: true, deletedCount: 0 });
    expect(budgetRepoMock.deleteMatrixRows).not.toHaveBeenCalled();
  });

  it.each([undefined, null, '', '   ', 'null'])(
    'normalizes %p subRowId to null when deleting default account row',
    async (subRowInput) => {
      analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([
        {
          id: 'p-1',
          userId: 'user-1',
          name: '2026-06',
          startDate: '2026-06-01',
          endDate: '2026-06-30',
          status: 'OPEN',
        },
        {
          id: 'p-2',
          userId: 'user-1',
          name: '2026-07',
          startDate: '2026-07-01',
          endDate: '2026-07-31',
          status: 'OPEN',
        },
      ]);
      budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([
        new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Junio 2026'),
        new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Julio 2026'),
      ]);
      budgetRepoMock.deleteMatrixRows.mockResolvedValue(2);

      const result = await useCase.execute('user-1', 'rolling', 'acc-1', subRowInput);

      expect(result).toEqual({ success: true, deletedCount: 2 });
      expect(budgetRepoMock.deleteMatrixRows).toHaveBeenCalledWith(['b-1', 'b-2'], 'acc-1', null);
    },
  );

  it('trims valid subRowId and deletes matching sub-row across all user budgets', async () => {
    analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([
      {
        id: 'p-1',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      },
    ]);
    budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([
      new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Junio 2026'),
    ]);
    budgetRepoMock.deleteMatrixRows.mockResolvedValue(1);

    const result = await useCase.execute('user-1', 'rolling', 'acc-1', '  sub-fci-1  ');

    expect(result).toEqual({ success: true, deletedCount: 1 });
    expect(budgetRepoMock.deleteMatrixRows).toHaveBeenCalledWith(['b-1'], 'acc-1', 'sub-fci-1');
  });
});
