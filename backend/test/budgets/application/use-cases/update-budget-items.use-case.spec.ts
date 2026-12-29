import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { UpdateBudgetItemsUseCase } from '@/budgets/application/use-cases/update-budget-items.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('UpdateBudgetItemsUseCase', () => {
  let useCase: UpdateBudgetItemsUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const period: BudgetPeriodSummary = {
    id: 'p-1',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  const makeAccount = (overrides: Partial<BudgetAccountSummary> = {}): BudgetAccountSummary => ({
    id: 'acc-1',
    userId: 'user-1',
    name: 'Comida',
    type: 'EXPENSE',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
    ...overrides,
  });

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest
        .fn()
        .mockResolvedValue(new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Junio 2026')),
      findByUserAndPeriodIds: jest.fn(),
      saveEnvelope: jest
        .fn()
        .mockResolvedValue(new BudgetEnvelope('b-new', 'user-1', 'p-1', 'Junio 2026')),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn(),
      saveItem: jest.fn(),
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn(),
      deleteMatrixRows: jest.fn(),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn(),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(period),
      findPeriodByUserAndName: jest.fn(),
      findAllPeriodsByUser: jest.fn(),
      findPeriodsByNames: jest.fn(),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn(),
      findActiveMatrixAccounts: jest.fn(),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn().mockResolvedValue([]),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn(),
      getInitialCashBalanceForPeriod: jest.fn(),
    };

    useCase = new UpdateBudgetItemsUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('throws EntityNotFoundException when period is not found', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

    await expect(
      useCase.execute('user-1', 'p-missing', { items: [{ accountId: 'acc-1', amount: 100 }] }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('creates budget if missing and returns updatedCount 0 when items array is empty', async () => {
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(null);

    const result = await useCase.execute('user-1', 'p-1', { items: [] });

    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', periodId: 'p-1', name: 'Junio 2026' }),
    );
    expect(result).toEqual({ success: true, updatedCount: 0 });
    expect(budgetRepoMock.saveItems).not.toHaveBeenCalled();
  });

  it.each([
    ['account not found', [], 'Account acc-1 not found'],
    ['inactive account', [makeAccount({ status: 'INACTIVE' })], 'is inactive'],
    ['EQUITY account', [makeAccount({ type: 'EQUITY' })], 'Cannot budget for EQUITY'],
    [
      'Cash/Bank account',
      [makeAccount({ type: 'ASSET', isCashOrBank: true })],
      'Cannot budget for Cash/Bank',
    ],
  ])('throws DomainValidationException for %s', async (_label, accounts, expectedMsg) => {
    analyticsQueryMock.findUserAccountsByIds.mockResolvedValue(accounts);

    await expect(
      useCase.execute('user-1', 'p-1', { items: [{ accountId: 'acc-1', amount: 500 }] }),
    ).rejects.toThrow(new DomainValidationException(expectedMsg).message);
  });

  it('deletes omitted existing items, updates existing amounts, and inserts new items', async () => {
    const acc1 = makeAccount({ id: 'acc-1', name: 'Comida' });
    const acc2 = makeAccount({ id: 'acc-2', name: 'Transporte' });
    analyticsQueryMock.findUserAccountsByIds.mockResolvedValue([acc1, acc2]);

    const existingAcc1 = new BudgetItem('bi-1', 'b-1', 'acc-1', 300);
    const existingOmitted = new BudgetItem('bi-old', 'b-1', 'acc-removed', 900);
    budgetRepoMock.findItemsByBudgetId.mockResolvedValue([existingAcc1, existingOmitted]);

    const result = await useCase.execute('user-1', 'p-1', {
      items: [
        { accountId: 'acc-1', amount: 750 },
        { accountId: 'acc-2', amount: 450 },
      ],
    });

    expect(result).toEqual({ success: true, updatedCount: 2 });
    expect(budgetRepoMock.deleteItems).toHaveBeenCalledWith([existingOmitted]);
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'bi-1', accountId: 'acc-1', amount: 750 }),
      expect.objectContaining({ id: undefined, budgetId: 'b-1', accountId: 'acc-2', amount: 450 }),
    ]);
  });
});
