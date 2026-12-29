import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import { ExtendBudgetMatrixUseCase } from '@/budgets/application/use-cases/extend-budget-matrix.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { Period } from '@/periods/domain/models/period.model';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('ExtendBudgetMatrixUseCase', () => {
  let useCase: ExtendBudgetMatrixUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let ensurePeriodServiceMock: { ensurePeriod: jest.Mock };
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    ensurePeriodServiceMock = {
      ensurePeriod: jest.fn(),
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

    useCase = new ExtendBudgetMatrixUseCase(
      txManagerMock,
      ensurePeriodServiceMock as unknown as EnsurePeriodService,
      budgetRepoMock,
      analyticsQueryMock,
    );
  });

  it('rejects invalid targetPeriod via Zod schema before opening a transaction', async () => {
    await expect(
      useCase.execute('user-1', { targetPeriod: '2026-13', copyFromPrevious: true }),
    ).rejects.toThrow();

    expect(txManagerMock.runInTransaction).not.toHaveBeenCalled();
  });

  it('provisions targetPeriod without copying when copyFromPrevious is false', async () => {
    ensurePeriodServiceMock.ensurePeriod.mockResolvedValue(
      new Period('p-2026-07', 'user-1', '2026-07', '2026-07-01', '2026-07-31', 'PLANNING'),
    );

    const result = await useCase.execute('user-1', {
      targetPeriod: '2026-07',
      copyFromPrevious: false,
    });

    expect(result).toEqual({
      success: true,
      provisionedPeriod: {
        id: 'p-2026-07',
        name: '2026-07',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        status: 'PLANNING',
      },
      itemsCopied: 0,
    });
    expect(analyticsQueryMock.findPeriodByUserAndName).not.toHaveBeenCalled();
    expect(budgetRepoMock.saveItems).not.toHaveBeenCalled();
  });

  it('resolves December of previous year when extending January and copies non-existing items with metadata', async () => {
    ensurePeriodServiceMock.ensurePeriod.mockResolvedValue(
      new Period('p-2027-01', 'user-1', '2027-01', '2027-01-01', '2027-01-31', 'PLANNING'),
    );
    analyticsQueryMock.findPeriodByUserAndName.mockResolvedValue({
      id: 'p-2026-12',
      userId: 'user-1',
      name: '2026-12',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'OPEN',
    });

    const prevItems = [
      new BudgetItem('bi-1', 'b-prev', 'acc-1', 1000),
      new BudgetItem(
        'bi-2',
        'b-prev',
        'acc-2',
        2500,
        'sub-1',
        'FCI',
        CashFlowDirection.EGRESO_EFECTIVO,
        FlowIntention.INVEST,
      ),
    ];

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(
        new BudgetEnvelope('b-prev', 'user-1', 'p-2026-12', '2026-12', prevItems),
      )
      .mockResolvedValueOnce(null);

    budgetRepoMock.saveEnvelope.mockResolvedValue(
      new BudgetEnvelope('b-new', 'user-1', 'p-2027-01', '2027-01', []),
    );

    const result = await useCase.execute('user-1', {
      targetPeriod: '2027-01',
      copyFromPrevious: true,
    });

    expect(analyticsQueryMock.findPeriodByUserAndName).toHaveBeenCalledWith('user-1', '2026-12');
    expect(result.itemsCopied).toBe(2);
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({
        budgetId: 'b-new',
        accountId: 'acc-1',
        amount: 1000,
        subRowId: null,
      }),
      expect.objectContaining({
        budgetId: 'b-new',
        accountId: 'acc-2',
        amount: 2500,
        subRowId: 'sub-1',
        subRowLabel: 'FCI',
        cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
        flowIntention: FlowIntention.INVEST,
      }),
    ]);
  });

  it('skips items whose accountId and subRowId already exist on the target budget', async () => {
    ensurePeriodServiceMock.ensurePeriod.mockResolvedValue(
      new Period('p-2026-04', 'user-1', '2026-04', '2026-04-01', '2026-04-30', 'OPEN'),
    );
    analyticsQueryMock.findPeriodByUserAndName.mockResolvedValue({
      id: 'p-2026-03',
      userId: 'user-1',
      name: '2026-03',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      status: 'OPEN',
    });

    budgetRepoMock.findByUserAndPeriodId
      .mockResolvedValueOnce(
        new BudgetEnvelope('b-mar', 'user-1', 'p-2026-03', '2026-03', [
          new BudgetItem('bi-1', 'b-mar', 'acc-1', 1000),
          new BudgetItem('bi-2', 'b-mar', 'acc-2', 2000),
        ]),
      )
      .mockResolvedValueOnce(
        new BudgetEnvelope('b-apr', 'user-1', 'p-2026-04', '2026-04', [
          new BudgetItem('bi-existing', 'b-apr', 'acc-1', 9999),
        ]),
      );

    const result = await useCase.execute('user-1', {
      targetPeriod: '2026-04',
      copyFromPrevious: true,
    });

    expect(analyticsQueryMock.findPeriodByUserAndName).toHaveBeenCalledWith('user-1', '2026-03');
    expect(budgetRepoMock.saveEnvelope).not.toHaveBeenCalled();
    expect(result.itemsCopied).toBe(1);
    expect(budgetRepoMock.saveItems).toHaveBeenCalledWith([
      expect.objectContaining({ budgetId: 'b-apr', accountId: 'acc-2', amount: 2000 }),
    ]);
  });

  it('returns itemsCopied 0 when previous period is absent or has no items', async () => {
    ensurePeriodServiceMock.ensurePeriod.mockResolvedValue(
      new Period('p-2026-02', 'user-1', '2026-02', '2026-02-01', '2026-02-28', 'OPEN'),
    );
    analyticsQueryMock.findPeriodByUserAndName.mockResolvedValue(null);

    const result = await useCase.execute('user-1', {
      targetPeriod: '2026-02',
      copyFromPrevious: true,
    });

    expect(result.itemsCopied).toBe(0);
    expect(budgetRepoMock.saveItems).not.toHaveBeenCalled();
  });
});
