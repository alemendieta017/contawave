import { GetPriorYearActualsUseCase } from '@/budgets/application/use-cases/get-prior-year-actuals.use-case';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetPriorYearActualsUseCase', () => {
  let useCase: GetPriorYearActualsUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const periods: BudgetPeriodSummary[] = [
    {
      id: 'p-jan',
      userId: 'user-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'CLOSED',
    },
    {
      id: 'p-feb',
      userId: 'user-1',
      name: '2026-02',
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      status: 'OPEN',
    },
  ];

  const accounts: BudgetAccountSummary[] = [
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
      name: 'Supermercado',
      type: 'EXPENSE',
      parentId: null,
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
      saveEnvelope: jest.fn().mockImplementation(async (e) => ({ ...e, id: e.id || 'b-created' })),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn(),
      findItemsByBudgetIdsAndAccount: jest.fn(),
      saveItem: jest.fn().mockImplementation(async (i) => i),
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
      findAllPeriodsByUser: jest.fn().mockResolvedValue(periods),
      findPeriodsByNames: jest.fn(),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn().mockResolvedValue(accounts),
      findActiveMatrixAccounts: jest.fn(),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn(),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn(),
      getInitialCashBalanceForPeriod: jest.fn(),
    };

    useCase = new GetPriorYearActualsUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('skips CLOSED periods, computes net CREDIT-DEBIT for INCOME and DEBIT-CREDIT for EXPENSE, and clamps negative actuals to 0', async () => {
    analyticsQueryMock.getAccountJournalEntriesInDateRange
      .mockResolvedValueOnce([
        // Income prior year: Jan closed (ignored), Feb credit 1000 - debit 200 = 800
        { entryType: 'CREDIT', amount: 5000, accountingDate: '2025-01-15' },
        { entryType: 'CREDIT', amount: 1000, accountingDate: '2025-02-10' },
        { entryType: 'DEBIT', amount: 200, accountingDate: '2025-02-20' },
      ])
      .mockResolvedValueOnce([
        // Expense prior year: Feb debit 100 - credit 500 = -400 -> clamped to 0
        { entryType: 'DEBIT', amount: 100, accountingDate: '2025-02-10' },
        { entryType: 'CREDIT', amount: 500, accountingDate: '2025-02-11' },
      ]);

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        new BudgetEnvelope('b-feb', 'user-1', 'p-feb', '2026-02', [
          new BudgetItem('bi-exp', 'b-feb', 'acc-exp', 999),
        ]),
      );

    const result = await useCase.execute('user-1', {
      adjustmentPercentage: 10,
      accountIds: ['acc-inc', 'acc-exp'],
    });

    expect(analyticsQueryMock.findEligibleBudgetAccounts).toHaveBeenCalledWith('user-1', [
      'acc-inc',
      'acc-exp',
    ]);
    expect(analyticsQueryMock.getAccountJournalEntriesInDateRange).toHaveBeenCalledWith(
      'user-1',
      'acc-inc',
      '2025-01-01',
      '2025-02-28',
    );

    expect(result).toEqual({
      success: true,
      matrix: [
        {
          accountId: 'acc-inc',
          amounts: { 'p-feb': 880 }, // 800 * 1.10; p-jan is CLOSED so excluded
        },
        {
          accountId: 'acc-exp',
          amounts: { 'p-feb': 0 }, // clamped to 0
        },
      ],
    });

    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledTimes(1);
    expect(budgetRepoMock.saveItem).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acc-inc', amount: 880 }),
    );
    expect(budgetRepoMock.saveItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bi-exp', accountId: 'acc-exp', amount: 0 }),
    );
  });
});
