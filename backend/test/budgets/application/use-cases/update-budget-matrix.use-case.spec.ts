import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import {
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { UpdateBudgetMatrixUseCase } from '@/budgets/application/use-cases/update-budget-matrix.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('UpdateBudgetMatrixUseCase', () => {
  let useCase: UpdateBudgetMatrixUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const periods: BudgetPeriodSummary[] = [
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
  ];

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn(),
      saveEnvelope: jest
        .fn()
        .mockImplementation(
          async (e) => new BudgetEnvelope('b-new', e.userId, e.periodId, e.name, e.items),
        ),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn(),
      findItemsByBudgetIdsAndAccount: jest.fn(),
      saveItem: jest
        .fn()
        .mockImplementation(
          async (i) =>
            new BudgetItem(
              i.id || 'bi-saved',
              i.budgetId,
              i.accountId,
              i.amount,
              i.subRowId,
              i.subRowLabel,
              i.cashFlowDirection,
              i.flowIntention,
            ),
        ),
      saveItems: jest.fn(),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn(),
      deleteMatrixRows: jest.fn(),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn(),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn(),
      findPeriodByUserAndName: jest.fn(),
      findAllPeriodsByUser: jest.fn().mockResolvedValue(periods),
      findPeriodsByNames: jest.fn(),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn(),
      findActiveMatrixAccounts: jest.fn(),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn().mockResolvedValue([
        {
          id: 'acc-1',
          userId: 'user-1',
          name: 'Comida',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          isControlAccount: false,
          systemRole: null,
        },
      ]),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn(),
      getInitialCashBalanceForPeriod: jest.fn(),
    };

    useCase = new UpdateBudgetMatrixUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('returns updatedCount 0 immediately for empty updates without starting a transaction', async () => {
    const res1 = await useCase.execute('user-1', []);
    const res2 = await useCase.execute('user-1', { updates: [] });
    const res3 = await useCase.execute('user-1', 'rolling', []);

    expect(res1).toEqual({ success: true, updatedCount: 0 });
    expect(res2).toEqual({ success: true, updatedCount: 0 });
    expect(res3).toEqual({ success: true, updatedCount: 0 });
    expect(txManagerMock.runInTransaction).not.toHaveBeenCalled();
  });

  it('rejects updates referencing unknown periods or unowned accounts', async () => {
    await expect(
      useCase.execute('user-1', [{ periodId: 'p-missing', accountId: 'acc-1', amount: 100 }]),
    ).rejects.toThrow(DomainValidationException);

    analyticsQueryMock.findUserAccountsByIds.mockResolvedValue([]);
    await expect(
      useCase.execute('user-1', [{ periodId: 'p-1', accountId: 'acc-other', amount: 100 }]),
    ).rejects.toThrow(DomainValidationException);
  });

  it('creates missing envelopes, updates existing items, inserts new sub-rows, and deletes flagged cells', async () => {
    const existingDefault = new BudgetItem('bi-def', 'b-1', 'acc-1', 100);
    const existingSub = new BudgetItem('bi-sub', 'b-1', 'acc-1', 200, 'sub-del', 'To Delete');

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(
        new BudgetEnvelope('b-1', 'user-1', 'p-1', '2026-06', [existingDefault, existingSub]),
      )
      .mockResolvedValueOnce(null);

    const result = await useCase.execute('user-1', {
      updates: [
        { periodId: 'p-1', accountId: 'acc-1', amount: 350 },
        { periodId: 'p-1', accountId: 'acc-1', subRowId: 'sub-del', amount: 0, isDeleted: true },
        {
          periodId: 'p-1',
          accountId: 'acc-1',
          subRowId: 'sub-nonexistent',
          amount: 0,
          isDeleted: true,
        },
        {
          periodId: 'p-2',
          accountId: 'acc-1',
          amount: 500,
          subRowId: 'sub-new',
          subRowLabel: 'Extra',
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          flowIntention: FlowIntention.INVEST,
        },
      ],
    });

    expect(result).toEqual({ success: true, updatedCount: 3 });
    expect(budgetRepoMock.deleteItems).toHaveBeenCalledWith([existingSub]);
    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', periodId: 'p-2', name: '2026-07' }),
    );
    expect(budgetRepoMock.saveItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bi-def', amount: 350 }),
    );
    expect(budgetRepoMock.saveItem).toHaveBeenCalledWith(
      expect.objectContaining({
        budgetId: 'b-new',
        accountId: 'acc-1',
        amount: 500,
        subRowId: 'sub-new',
        subRowLabel: 'Extra',
        cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
        flowIntention: FlowIntention.INVEST,
      }),
    );
  });
});
