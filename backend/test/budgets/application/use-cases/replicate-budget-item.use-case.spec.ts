import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { ReplicateBudgetItemUseCase } from '@/budgets/application/use-cases/replicate-budget-item.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('ReplicateBudgetItemUseCase', () => {
  let useCase: ReplicateBudgetItemUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const basePeriod: BudgetPeriodSummary = {
    id: 'p-2026-06',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  const validAccount: BudgetAccountSummary = {
    id: 'acc-exp',
    userId: 'user-1',
    name: 'Alquiler',
    type: 'EXPENSE',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest.fn(),
      saveEnvelopes: jest
        .fn()
        .mockImplementation(async (envs) =>
          envs.map(
            (e, idx) => new BudgetEnvelope(`b-created-${idx}`, e.userId, e.periodId, e.name),
          ),
        ),
      findItemsByBudgetId: jest.fn(),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest.fn(),
      saveItems: jest.fn().mockImplementation(async (items) => items),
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

    useCase = new ReplicateBudgetItemUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('throws EntityNotFoundException when target period does not exist', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

    await expect(
      useCase.execute('user-1', { periodId: 'p-missing', accountId: 'acc-exp', amount: 1000 }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it.each([
    ['missing account', null, 'Account not found'],
    ['inactive account', { ...validAccount, status: 'INACTIVE' as const }, 'is inactive'],
    ['EQUITY account', { ...validAccount, type: 'EQUITY' as const }, 'Cannot budget for EQUITY'],
    [
      'Cash/Bank account',
      { ...validAccount, type: 'ASSET' as const, isCashOrBank: true },
      'Cannot budget for Cash/Bank',
    ],
  ])('throws DomainValidationException for %s', async (_label, account, expectedMsg) => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(basePeriod);
    analyticsQueryMock.findUserAccountById.mockResolvedValue(account);

    await expect(
      useCase.execute('user-1', { periodId: 'p-2026-06', accountId: 'acc-exp', amount: 1000 }),
    ).rejects.toThrow(new DomainValidationException(expectedMsg).message);
  });

  it('replicates amount across all periods of the same calendar year, creating missing budgets and updating existing items', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(basePeriod);
    analyticsQueryMock.findUserAccountById.mockResolvedValue(validAccount);
    analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([
      {
        id: 'p-2025-12',
        userId: 'user-1',
        name: '2025-12',
        startDate: '2025-12-01',
        endDate: '2025-12-31',
        status: 'CLOSED',
      },
      {
        id: 'p-2026-06',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      },
      {
        id: 'p-2026-07',
        userId: 'user-1',
        name: '2026-07',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        status: 'OPEN',
      },
    ]);

    budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([
      new BudgetEnvelope('b-june', 'user-1', 'p-2026-06', 'Junio 2026'),
    ]);
    budgetRepoMock.findItemsByBudgetIdsAndAccount.mockResolvedValue([
      new BudgetItem('bi-june', 'b-june', 'acc-exp', 500),
    ]);

    const result = await useCase.execute('user-1', {
      periodId: 'p-2026-06',
      accountId: 'acc-exp',
      amount: 1200,
    });

    expect(result).toEqual({
      success: true,
      replicatedPeriods: ['2026-06', '2026-07'],
    });
    expect(budgetRepoMock.findByUserAndPeriodIds).toHaveBeenCalledWith('user-1', [
      'p-2026-06',
      'p-2026-07',
    ]);
    expect(budgetRepoMock.saveEnvelopes).toHaveBeenCalledWith([
      expect.objectContaining({ periodId: 'p-2026-07', name: 'Julio 2026' }),
    ]);
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'bi-june', budgetId: 'b-june', amount: 1200 }),
      expect.objectContaining({
        id: undefined,
        budgetId: 'b-created-0',
        accountId: 'acc-exp',
        amount: 1200,
      }),
    ]);
  });
});
