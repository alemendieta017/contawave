import { GetBudgetDetailUseCase } from '@/budgets/application/use-cases/get-budget-detail.use-case';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('GetBudgetDetailUseCase', () => {
  let useCase: GetBudgetDetailUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const eligibleAccounts: BudgetAccountSummary[] = [
    {
      id: 'acc-inc',
      userId: 'user-1',
      name: 'Salario',
      type: 'INCOME',
      parentId: null,
      status: 'ACTIVE',
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
    {
      id: 'acc-exp',
      userId: 'user-1',
      name: 'Alquiler',
      type: 'EXPENSE',
      parentId: 'acc-parent',
      status: 'ACTIVE',
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
  ];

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

    useCase = new GetBudgetDetailUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('throws EntityNotFoundException when period is not found', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'p-missing')).rejects.toThrow(EntityNotFoundException);
  });

  it('dynamically creates a budget envelope when none exists and maps eligible accounts with 0 defaults', async () => {
    const openPeriod: BudgetPeriodSummary = {
      id: 'p-1',
      userId: 'user-1',
      name: '2026-06',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      status: 'OPEN',
    };
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(openPeriod);
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(null);
    budgetRepoMock.saveEnvelope.mockResolvedValue(
      new BudgetEnvelope('b-new', 'user-1', 'p-1', 'Junio 2026'),
    );
    analyticsQueryMock.findEligibleBudgetAccounts.mockResolvedValue(eligibleAccounts);
    budgetRepoMock.findItemsByBudgetId.mockResolvedValue([]);

    const result = await useCase.execute('user-1', 'p-1');

    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', periodId: 'p-1', name: 'Junio 2026' }),
    );
    expect(result).toEqual({
      id: 'b-new',
      periodId: 'p-1',
      periodName: '2026-06',
      friendlyName: 'Junio 2026',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      isLocked: false,
      items: [
        {
          accountId: 'acc-inc',
          accountName: 'Salario',
          accountType: 'INCOME',
          parentId: null,
          isCashOrBank: false,
          amount: 0,
        },
        {
          accountId: 'acc-exp',
          accountName: 'Alquiler',
          accountType: 'EXPENSE',
          parentId: 'acc-parent',
          isCashOrBank: false,
          amount: 0,
        },
      ],
    });
  });

  it('returns existing budget amounts and marks isLocked true when period is CLOSED', async () => {
    const closedPeriod: BudgetPeriodSummary = {
      id: 'p-closed',
      userId: 'user-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'CLOSED',
    };
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(closedPeriod);
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
      new BudgetEnvelope('b-1', 'user-1', 'p-closed', 'Enero 2026'),
    );
    analyticsQueryMock.findEligibleBudgetAccounts.mockResolvedValue(eligibleAccounts);
    budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
      new BudgetItem('bi-1', 'b-1', 'acc-inc', 50000),
      new BudgetItem('bi-2', 'b-1', 'acc-exp', 18000),
    ]);

    const result = await useCase.execute('user-1', 'p-closed');

    expect(budgetRepoMock.saveEnvelope).not.toHaveBeenCalled();
    expect(result.isLocked).toBe(true);
    expect(result.friendlyName).toBe('Enero 2026');
    expect(result.items.find((i) => i.accountId === 'acc-inc')?.amount).toBe(50000);
    expect(result.items.find((i) => i.accountId === 'acc-exp')?.amount).toBe(18000);
  });
});
