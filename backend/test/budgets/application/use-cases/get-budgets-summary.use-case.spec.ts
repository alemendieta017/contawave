import { GetBudgetsSummaryUseCase } from '@/budgets/application/use-cases/get-budgets-summary.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetBudgetsSummaryUseCase', () => {
  let useCase: GetBudgetsSummaryUseCase;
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

    useCase = new GetBudgetsSummaryUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('deduplicates legacy budgets preferring exact period over 0000-00 and computes percentages', async () => {
    budgetRepoMock.findLegacyBudgetsForPeriod.mockResolvedValue([
      {
        id: 'b-gen-1',
        userId: 'user-1',
        accountId: 'acc-1',
        accountName: 'Comida',
        limit: 1000,
        period: '0000-00',
      },
      {
        id: 'b-exact-1',
        userId: 'user-1',
        accountId: 'acc-1',
        accountName: 'Comida',
        limit: 2000,
        period: '2026-06',
      },
      {
        id: 'b-gen-2',
        userId: 'user-1',
        accountId: 'acc-2',
        accountName: '',
        limit: 500,
        period: '0000-00',
      },
    ]);

    analyticsQueryMock.getJournalEntryDebitSumsByDateRange.mockResolvedValue({
      'acc-1': 1500,
      'acc-2': 750,
    });

    const result = await useCase.execute('user-1', '2026-06');

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'READ UNCOMMITTED',
    });
    expect(analyticsQueryMock.getJournalEntryDebitSumsByDateRange).toHaveBeenCalledWith(
      'user-1',
      '2026-06-01',
      '2026-06-30',
    );
    expect(result).toEqual([
      {
        id: 'b-exact-1',
        accountId: 'acc-1',
        accountName: 'Comida',
        limit: 2000,
        spent: 1500,
        percentage: 75,
        isExceeded: false,
        period: '2026-06',
      },
      {
        id: 'b-gen-2',
        accountId: 'acc-2',
        accountName: 'Category',
        limit: 500,
        spent: 750,
        percentage: 150,
        isExceeded: true,
        period: '2026-06',
      },
    ]);
  });

  it('computes leap-year February end date accurately and handles zero spent/limit', async () => {
    budgetRepoMock.findLegacyBudgetsForPeriod.mockResolvedValue([
      {
        id: 'b-1',
        userId: 'user-1',
        accountId: 'acc-1',
        accountName: 'Transporte',
        limit: 0,
        period: '2024-02',
      },
    ]);
    analyticsQueryMock.getJournalEntryDebitSumsByDateRange.mockResolvedValue({});

    const result = await useCase.execute('user-1', '2024-02');

    expect(analyticsQueryMock.getJournalEntryDebitSumsByDateRange).toHaveBeenCalledWith(
      'user-1',
      '2024-02-01',
      '2024-02-29',
    );
    expect(result[0]).toMatchObject({
      spent: 0,
      percentage: 0,
      isExceeded: false,
    });
  });
});
