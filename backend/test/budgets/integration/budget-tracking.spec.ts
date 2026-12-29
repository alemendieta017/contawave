import { Test, TestingModule } from '@nestjs/testing';
import { GetBudgetsSummaryUseCase } from '@/budgets/application/use-cases/get-budgets-summary.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Budget Tracking and Spending Aggregation Tests', () => {
  let useCase: GetBudgetsSummaryUseCase;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest.fn(),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest.fn(),
      saveItems: jest.fn(),
      deleteItems: jest.fn(),
      deleteItemsByBudgetId: jest.fn(),
      deleteMatrixRows: jest.fn(),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn().mockResolvedValue([]),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn(),
      findPeriodByUserAndName: jest.fn(),
      findAllPeriodsByUser: jest.fn().mockResolvedValue([]),
      findPeriodsByNames: jest.fn().mockResolvedValue([]),
      findPreviousPeriod: jest.fn().mockResolvedValue(null),
      findEligibleBudgetAccounts: jest.fn().mockResolvedValue([]),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue([]),
      findAllUserAccounts: jest.fn().mockResolvedValue([]),
      findUserAccountsByIds: jest.fn().mockResolvedValue([]),
      findUserAccountById: jest.fn().mockResolvedValue(null),
      getJournalEntryDebitSumsByDateRange: jest.fn().mockResolvedValue({}),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
      getAccountJournalEntriesInDateRange: jest.fn().mockResolvedValue([]),
      getInitialCashBalanceForPeriod: jest.fn().mockResolvedValue(0),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetBudgetsSummaryUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: BudgetRepository,
          useValue: budgetRepoMock,
        },
        {
          provide: BudgetAnalyticsQueryPort,
          useValue: analyticsQueryMock,
        },
      ],
    }).compile();

    useCase = module.get<GetBudgetsSummaryUseCase>(GetBudgetsSummaryUseCase);
  });

  it('should calculate budget spent percentage correctly (e.g. 40% consumption)', async () => {
    const userId = 'user-uuid';
    const period = '2026-06';

    budgetRepoMock.findLegacyBudgetsForPeriod.mockResolvedValue([
      {
        id: 'budget-123',
        userId,
        accountId: 'acc-food',
        accountName: 'Comida',
        limit: 500000.0,
        period,
      },
    ]);

    analyticsQueryMock.getJournalEntryDebitSumsByDateRange.mockResolvedValue({
      'acc-food': 200000.0,
    });

    const result = await useCase.execute(userId, period);

    expect(result).toBeDefined();
    expect(result).toHaveLength(1);
    expect(result[0].accountId).toBe('acc-food');
    expect(result[0].limit).toBe(500000);
    expect(result[0].spent).toBe(200000);
    expect(result[0].percentage).toBe(40);
    expect(result[0].isExceeded).toBe(false);
  });

  it('should fall back to general budget (period 0000-00) if no explicit budget is set for the month', async () => {
    const userId = 'user-uuid';
    const period = '2026-06';

    budgetRepoMock.findLegacyBudgetsForPeriod.mockResolvedValue([
      {
        id: 'budget-default',
        userId,
        accountId: 'acc-food',
        accountName: 'Comida',
        limit: 100000.0,
        period: '0000-00',
      },
    ]);

    analyticsQueryMock.getJournalEntryDebitSumsByDateRange.mockResolvedValue({
      'acc-food': 30000.0,
    });

    const result = await useCase.execute(userId, period);

    expect(result).toBeDefined();
    expect(result).toHaveLength(1);
    expect(result[0].accountId).toBe('acc-food');
    expect(result[0].limit).toBe(100000);
    expect(result[0].spent).toBe(30000);
    expect(result[0].percentage).toBe(30);
    expect(result[0].period).toBe(period);
  });
});
