import { CopyPreviousBudgetUseCase } from '@/budgets/application/use-cases/copy-previous-budget.use-case';
import {
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('CopyPreviousBudgetUseCase', () => {
  let useCase: CopyPreviousBudgetUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const currentPeriod: BudgetPeriodSummary = {
    id: 'p-2026-06',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  const previousPeriod: BudgetPeriodSummary = {
    id: 'p-2026-05',
    userId: 'user-1',
    name: '2026-05',
    startDate: '2026-05-01',
    endDate: '2026-05-31',
    status: 'CLOSED',
  };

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
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn(),
      deleteItemsByBudgetId: jest.fn().mockResolvedValue(undefined),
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

    useCase = new CopyPreviousBudgetUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('throws EntityNotFoundException when current period does not exist for user', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'p-missing')).rejects.toThrow(EntityNotFoundException);
    expect(txManagerMock.runInTransaction).toHaveBeenCalledTimes(1);
  });

  it('returns copiedCount 0 when there is no previous period', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(currentPeriod);
    analyticsQueryMock.findPreviousPeriod.mockResolvedValue(null);

    const result = await useCase.execute('user-1', 'p-2026-06');

    expect(result).toEqual({ success: true, copiedCount: 0 });
    expect(budgetRepoMock.saveItems).not.toHaveBeenCalled();
  });

  it('returns copiedCount 0 when previous period has no budget or no items', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(currentPeriod);
    analyticsQueryMock.findPreviousPeriod.mockResolvedValue(previousPeriod);
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValueOnce(null);

    const resNoBudget = await useCase.execute('user-1', 'p-2026-06');
    expect(resNoBudget).toEqual({ success: true, copiedCount: 0 });

    budgetRepoMock.findByUserAndPeriodId.mockResolvedValueOnce(
      new BudgetEnvelope('b-prev', 'user-1', 'p-2026-05', 'Mayo 2026'),
    );
    budgetRepoMock.findItemsByBudgetId.mockResolvedValueOnce([]);

    const resEmpty = await useCase.execute('user-1', 'p-2026-06');
    expect(resEmpty).toEqual({ success: true, copiedCount: 0 });
    expect(budgetRepoMock.deleteItemsByBudgetId).not.toHaveBeenCalled();
  });

  it('creates current budget envelope if missing, clears items, and clones previous items', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(currentPeriod);
    analyticsQueryMock.findPreviousPeriod.mockResolvedValue(previousPeriod);

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(new BudgetEnvelope('b-prev', 'user-1', 'p-2026-05', 'Mayo 2026'))
      .mockResolvedValueOnce(null);

    budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
      new BudgetItem('bi-1', 'b-prev', 'acc-1', 1500),
      new BudgetItem('bi-2', 'b-prev', 'acc-2', 3200),
    ]);

    budgetRepoMock.saveEnvelope.mockResolvedValue(
      new BudgetEnvelope('b-new', 'user-1', 'p-2026-06', 'Junio 2026'),
    );

    const result = await useCase.execute('user-1', 'p-2026-06');

    expect(result).toEqual({ success: true, copiedCount: 2 });
    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        periodId: 'p-2026-06',
        name: 'Junio 2026',
      }),
    );
    expect(budgetRepoMock.deleteItemsByBudgetId).toHaveBeenCalledWith('b-new');
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({
        id: undefined,
        budgetId: 'b-new',
        accountId: 'acc-1',
        amount: 1500,
      }),
      expect.objectContaining({
        id: undefined,
        budgetId: 'b-new',
        accountId: 'acc-2',
        amount: 3200,
      }),
    ]);
  });

  it('replaces items in an existing current budget envelope without creating a duplicate envelope', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(currentPeriod);
    analyticsQueryMock.findPreviousPeriod.mockResolvedValue(previousPeriod);

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(new BudgetEnvelope('b-prev', 'user-1', 'p-2026-05', 'Mayo 2026'))
      .mockResolvedValueOnce(new BudgetEnvelope('b-cur', 'user-1', 'p-2026-06', 'Junio 2026'));

    budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
      new BudgetItem('bi-1', 'b-prev', 'acc-1', 900),
    ]);

    const result = await useCase.execute('user-1', 'p-2026-06');

    expect(result).toEqual({ success: true, copiedCount: 1 });
    expect(budgetRepoMock.saveEnvelope).not.toHaveBeenCalled();
    expect(budgetRepoMock.deleteItemsByBudgetId).toHaveBeenCalledWith('b-cur');
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({ budgetId: 'b-cur', accountId: 'acc-1', amount: 900 }),
    ]);
  });
});
