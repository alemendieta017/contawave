import { BudgetMatrixSectionKey, CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import { GetBudgetMatrixUseCase } from '@/budgets/application/use-cases/get-budget-matrix.use-case';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { Period } from '@/periods/domain/models/period.model';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('GetBudgetMatrixUseCase', () => {
  let useCase: GetBudgetMatrixUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let ensurePeriodServiceMock: { ensurePeriod: jest.Mock };
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const makePeriod = (id: string, name: string): BudgetPeriodSummary => ({
    id,
    userId: 'user-1',
    name,
    startDate: `${name}-01`,
    endDate: `${name}-28`,
    status: 'OPEN',
  });

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    ensurePeriodServiceMock = {
      ensurePeriod: jest.fn(async (userId: string, name: string) => {
        return new Period(`p-${name}`, userId, name, `${name}-01`, `${name}-28`, 'OPEN');
      }),
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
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
      findPeriodsByNames: jest.fn().mockResolvedValue([]),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn(),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue([]),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn(),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn(),
      getInitialCashBalanceForPeriod: jest.fn().mockResolvedValue(0),
    };

    useCase = new GetBudgetMatrixUseCase(
      txManagerMock,
      ensurePeriodServiceMock as unknown as EnsurePeriodService,
      budgetRepoMock,
      analyticsQueryMock,
    );
  });

  it('rejects invalid startPeriod format with DomainValidationException', async () => {
    await expect(useCase.execute('user-1', '2026-13', 3)).rejects.toThrow(
      DomainValidationException,
    );
    await expect(useCase.execute('user-1', 'invalid', 3)).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('clamps months count [1, 24], handles year rollover, and interprets string categoryId overload', async () => {
    analyticsQueryMock.findPeriodsByNames.mockResolvedValue([
      makePeriod('p-1', '2026-11'),
      makePeriod('p-2', '2026-12'),
      makePeriod('p-3', '2027-01'),
    ]);

    const resRollover = await useCase.execute('user-1', '2026-11', '3');
    expect(ensurePeriodServiceMock.ensurePeriod).toHaveBeenNthCalledWith(1, 'user-1', '2026-11');
    expect(ensurePeriodServiceMock.ensurePeriod).toHaveBeenNthCalledWith(2, 'user-1', '2026-12');
    expect(ensurePeriodServiceMock.ensurePeriod).toHaveBeenNthCalledWith(3, 'user-1', '2027-01');
    expect(resRollover.monthsCount).toBe(3);

    jest.clearAllMocks();
    analyticsQueryMock.findPeriodsByNames.mockResolvedValue([]);
    await useCase.execute('user-1', '2026-06', 'cat-food-uuid');
    expect(ensurePeriodServiceMock.ensurePeriod).toHaveBeenCalledTimes(12);
    expect(analyticsQueryMock.findActiveMatrixAccounts).toHaveBeenCalledWith(
      'user-1',
      'cat-food-uuid',
    );
  });

  it('filters non-budgetable accounts, rolls up parent hierarchies without double-counting, and computes cashFlowForecast', async () => {
    const periods = [makePeriod('p-1', '2026-06'), makePeriod('p-2', '2026-07')];
    analyticsQueryMock.findPeriodsByNames.mockResolvedValue([...periods].reverse());

    const accounts: BudgetAccountSummary[] = [
      {
        id: 'acc-eq',
        userId: 'user-1',
        name: 'Patrimonio',
        type: 'EQUITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'acc-ctrl',
        userId: 'user-1',
        name: 'Visa Control',
        type: 'LIABILITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: true,
        systemRole: null,
      },
      {
        id: 'acc-cap',
        userId: 'user-1',
        name: 'Capital',
        type: 'ASSET',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: 'CAPITAL',
      },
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
        id: 'acc-exp-parent',
        userId: 'user-1',
        name: 'Vivienda',
        type: 'EXPENSE',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'acc-exp-child',
        userId: 'user-1',
        name: 'Alquiler',
        type: 'EXPENSE',
        parentId: 'acc-exp-parent',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'acc-asset',
        userId: 'user-1',
        name: 'Fondo FCI',
        type: 'ASSET',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'acc-liab',
        userId: 'user-1',
        name: 'Préstamo Personal',
        type: 'LIABILITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
    ];
    analyticsQueryMock.findActiveMatrixAccounts.mockResolvedValue(accounts);
    analyticsQueryMock.getInitialCashBalanceForPeriod.mockResolvedValue(500);

    budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([
      new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Junio 2026', [
        new BudgetItem('bi-1', 'b-1', 'acc-inc', 1000),
        new BudgetItem('bi-2', 'b-1', 'acc-exp-child', 800),
        new BudgetItem(
          'bi-3',
          'b-1',
          'acc-asset',
          400,
          'sub-fci',
          'Aporte FCI',
          CashFlowDirection.EGRESO_EFECTIVO,
          FlowIntention.INVEST,
        ),
      ]),
      new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Julio 2026', [
        new BudgetItem('bi-4', 'b-2', 'acc-inc', 1000),
        new BudgetItem('bi-5', 'b-2', 'acc-exp-child', 1500),
        new BudgetItem(
          'bi-6',
          'b-2',
          'acc-liab',
          300,
          null,
          null,
          CashFlowDirection.EGRESO_EFECTIVO,
          FlowIntention.PAY,
        ),
      ]),
    ]);

    const result = await useCase.execute('user-1', '2026-06', 2);

    // Chronological order restored
    expect(result.periods.map((p) => p.id)).toEqual(['p-1', 'p-2']);

    // Excluded accounts absent from rows
    const rowAccountIds = result.rows!.map((r) => r.accountId);
    expect(rowAccountIds).not.toContain('acc-eq');
    expect(rowAccountIds).not.toContain('acc-ctrl');
    expect(rowAccountIds).not.toContain('acc-cap');

    // Parent account rolls up child amounts
    const parentRow = result.rows!.find((r) => r.accountId === 'acc-exp-parent')!;
    expect(parentRow.isParent).toBe(true);
    expect(parentRow.amounts).toEqual({ 'p-1': 800, 'p-2': 1500 });
    expect(parentRow.rowTotal).toBe(2300);

    // Section totals do not double-count parent row
    const expSection = result.sections!.find(
      (s) => s.sectionKey === BudgetMatrixSectionKey.EGRESOS,
    )!;
    expect(expSection.sectionTotals).toEqual({ 'p-1': 800, 'p-2': 1500, total: 2300 });

    // Cash flow forecast & shortfall alerts
    // p-1: opening=500, inflows=1000, expenses=800, surplus=200, savings=400, debt=0 => net=-200, closing=300
    // p-2: opening=300, inflows=1000, expenses=1500, surplus=-500, savings=0, debt=300 => net=-800, closing=-500 (shortfall=500)
    expect(result.cashFlowForecast.openingCash).toEqual({ 'p-1': 500, 'p-2': 300 });
    expect(result.cashFlowForecast.closingCash).toEqual({ 'p-1': 300, 'p-2': -500 });
    expect(result.cashFlowForecast.shortfallAlerts).toEqual({
      'p-1': { isNegative: false, shortfall: 0 },
      'p-2': { isNegative: true, shortfall: 500 },
    });
  });
});
