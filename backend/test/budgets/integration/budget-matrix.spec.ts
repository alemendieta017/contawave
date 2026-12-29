import { Test, TestingModule } from '@nestjs/testing';
import { BudgetMatrixSectionKey, CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import { DeleteBudgetMatrixRowUseCase } from '@/budgets/application/use-cases/delete-budget-matrix-row.use-case';
import { GetBudgetMatrixUseCase } from '@/budgets/application/use-cases/get-budget-matrix.use-case';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { UpdateBudgetMatrixUseCase } from '@/budgets/application/use-cases/update-budget-matrix.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Budget Matrix Integration Tests', () => {
  let getMatrixUseCase: GetBudgetMatrixUseCase;
  let updateMatrixUseCase: UpdateBudgetMatrixUseCase;
  let deleteRowUseCase: DeleteBudgetMatrixRowUseCase;
  let mockEnsurePeriodService: { ensurePeriod: jest.Mock };
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const samplePeriods: BudgetPeriodSummary[] = [
    {
      id: 'p-1',
      name: '2026-10',
      status: 'OPEN',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      userId: 'user-1',
    },
    {
      id: 'p-2',
      name: '2026-11',
      status: 'OPEN',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      userId: 'user-1',
    },
    {
      id: 'p-3',
      name: '2026-12',
      status: 'OPEN',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      userId: 'user-1',
    },
    {
      id: 'p-4',
      name: '2027-01',
      status: 'OPEN',
      startDate: '2027-01-01',
      endDate: '2027-01-31',
      userId: 'user-1',
    },
  ];

  const sampleAccounts: BudgetAccountSummary[] = [
    {
      id: 'acc-parent-exp',
      name: 'Gastos Operativos',
      type: 'EXPENSE',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-1',
      name: 'Sueldos y Salarios',
      type: 'EXPENSE',
      parentId: 'acc-parent-exp',
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-2',
      name: 'Ventas de Servicios',
      type: 'INCOME',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-3',
      name: 'Tarjeta de Crédito Corporativa',
      type: 'LIABILITY',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-4',
      name: 'Portafolio Inversiones',
      type: 'ASSET',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-cxc',
      name: 'Cuentas por Cobrar',
      type: 'ASSET',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: true,
      systemRole: 'ACCOUNTS_RECEIVABLE',
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-cxp',
      name: 'Cuentas por Pagar',
      type: 'LIABILITY',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: true,
      systemRole: 'ACCOUNTS_PAYABLE',
      status: 'ACTIVE',
      userId: 'user-1',
    },
    {
      id: 'acc-capital',
      name: 'Capital',
      type: 'EQUITY',
      parentId: null,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: 'CAPITAL',
      status: 'ACTIVE',
      userId: 'user-1',
    },
  ];

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    mockEnsurePeriodService = {
      ensurePeriod: jest.fn().mockImplementation((userId: string, monthStr: string) => {
        const found = samplePeriods.find((p) => p.name === monthStr);
        if (found) return Promise.resolve(found);
        return Promise.resolve({
          id: `p-${monthStr}`,
          name: monthStr,
          startDate: `${monthStr}-01`,
          endDate: `${monthStr}-28`,
          status: 'OPEN',
          userId,
        });
      }),
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest
        .fn()
        .mockImplementation(async (_userId: string, periodId: string) => {
          if (periodId === 'p-2') {
            return new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Noviembre 2026', [
              new BudgetItem('bi-4', 'b-2', 'acc-1', 12000, null),
              new BudgetItem('bi-5', 'b-2', 'acc-2', 50000, null),
              new BudgetItem(
                'bi-6',
                'b-2',
                'acc-3',
                5000,
                'sub-1',
                'Compras Financiadas',
                CashFlowDirection.INGRESO_EFECTIVO,
              ),
            ]);
          }
          return null;
        }),
      findByUserAndPeriodIds: jest
        .fn()
        .mockResolvedValue([
          new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Octubre 2026', [
            new BudgetItem('bi-1', 'b-1', 'acc-1', 10000),
            new BudgetItem('bi-2', 'b-1', 'acc-2', 50000),
            new BudgetItem(
              'bi-3',
              'b-1',
              'acc-3',
              5000,
              'sub-1',
              'Compras Financiadas',
              CashFlowDirection.INGRESO_EFECTIVO,
            ),
            new BudgetItem(
              'bi-invest',
              'b-1',
              'acc-4',
              8000,
              null,
              null,
              null,
              FlowIntention.INVEST,
            ),
          ]),
          new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Noviembre 2026', [
            new BudgetItem('bi-4', 'b-2', 'acc-1', 12000),
            new BudgetItem('bi-5', 'b-2', 'acc-2', 50000),
            new BudgetItem(
              'bi-6',
              'b-2',
              'acc-3',
              5000,
              'sub-1',
              'Compras Financiadas',
              CashFlowDirection.INGRESO_EFECTIVO,
            ),
          ]),
        ]),
      saveEnvelope: jest.fn().mockImplementation(async (e) => e),
      saveEnvelopes: jest.fn().mockImplementation(async (es) => es),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest
        .fn()
        .mockImplementation(async (item) => ({ ...item, id: item.id || 'mock-id' })),
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn().mockResolvedValue(undefined),
      deleteMatrixRows: jest.fn().mockResolvedValue(2),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn().mockResolvedValue([]),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(null),
      findPeriodByUserAndName: jest.fn().mockResolvedValue(null),
      findAllPeriodsByUser: jest.fn().mockResolvedValue(samplePeriods),
      findPeriodsByNames: jest.fn().mockResolvedValue(samplePeriods),
      findPreviousPeriod: jest.fn().mockResolvedValue(null),
      findEligibleBudgetAccounts: jest.fn().mockResolvedValue(sampleAccounts),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue(sampleAccounts),
      findAllUserAccounts: jest.fn().mockResolvedValue(sampleAccounts),
      findUserAccountsByIds: jest
        .fn()
        .mockImplementation(async (_userId: string, accountIds: string[]) =>
          sampleAccounts.filter((a) => accountIds.includes(a.id)),
        ),
      findUserAccountById: jest.fn().mockResolvedValue(null),
      getJournalEntryDebitSumsByDateRange: jest.fn().mockResolvedValue({}),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
      getAccountJournalEntriesInDateRange: jest.fn().mockResolvedValue([]),
      getInitialCashBalanceForPeriod: jest.fn().mockResolvedValue(10000),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetBudgetMatrixUseCase,
        UpdateBudgetMatrixUseCase,
        DeleteBudgetMatrixRowUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: EnsurePeriodService, useValue: mockEnsurePeriodService },
        { provide: BudgetRepository, useValue: budgetRepoMock },
        { provide: BudgetAnalyticsQueryPort, useValue: analyticsQueryMock },
      ],
    }).compile();

    getMatrixUseCase = module.get<GetBudgetMatrixUseCase>(GetBudgetMatrixUseCase);
    updateMatrixUseCase = module.get<UpdateBudgetMatrixUseCase>(UpdateBudgetMatrixUseCase);
    deleteRowUseCase = module.get<DeleteBudgetMatrixRowUseCase>(DeleteBudgetMatrixRowUseCase);
  });

  describe('GetBudgetMatrixUseCase (Rolling Window & 4-Quadrant Engine)', () => {
    it('should retrieve rolling matrix across calendar year boundary (e.g. 2026-10 to 2027-01) with auto-provisioning', async () => {
      const result = await getMatrixUseCase.execute('user-1', '2026-10', 4);

      expect(mockEnsurePeriodService.ensurePeriod).toHaveBeenCalledTimes(4);
      expect(result.startPeriod).toBe('2026-10');
      expect(result.periods).toHaveLength(4);
      expect(result.periods[0].name).toBe('2026-10');
      expect(result.periods[0].friendlyName).toBe('Octubre 2026');
      expect(result.periods[3].name).toBe('2027-01');
      expect(result.periods[3].friendlyName).toBe('Enero 2027');

      // Verify 4 distinct sections
      expect(result.sections).toHaveLength(4);
      expect(result.sections[0].sectionKey).toBe(BudgetMatrixSectionKey.INGRESOS);
      expect(result.sections[1].sectionKey).toBe(BudgetMatrixSectionKey.EGRESOS);
      expect(result.sections[2].sectionKey).toBe(BudgetMatrixSectionKey.AHORRO_INVERSIONES);
      expect(result.sections[3].sectionKey).toBe(BudgetMatrixSectionKey.DEUDAS_FINANCIACION);

      // Verify parent subtotal rollup
      const parentRow = result.rows?.find((r) => r.accountId === 'acc-parent-exp');
      expect(parentRow).toBeDefined();
      expect(parentRow?.isParent).toBe(true);
      expect(parentRow?.amounts['p-1']).toBe(10000);
      expect(parentRow?.amounts['p-2']).toBe(12000);

      // Verify section totals do not double count parent and child
      expect(result.sections[1].sectionTotals['p-1']).toBe(10000);
      expect(result.sections[1].sectionTotals['p-2']).toBe(12000);

      // Verify cashFlowForecast engine
      expect(result.cashFlowForecast).toBeDefined();
      expect(result.cashFlowForecast.totalInflows['p-1']).toBe(55000);
      expect(result.cashFlowForecast.operatingExpenses['p-1']).toBe(10000);
      expect(result.cashFlowForecast.operatingSurplus['p-1']).toBe(45000);
      expect(result.cashFlowForecast.investmentsAndSavings['p-1']).toBe(8000);
      expect(result.cashFlowForecast.netCashFlow['p-1']).toBe(37000);
      expect(result.cashFlowForecast.openingCash['p-1']).toBe(10000);
      expect(result.cashFlowForecast.closingCash['p-1']).toBe(47000);
      expect(result.cashFlowForecast.shortfallAlerts['p-1']).toEqual({
        isNegative: false,
        shortfall: 0,
      });
    });

    it('should exclude control accounts (CxC/CxP), EQUITY, and CAPITAL system accounts from planning quadrants', async () => {
      const result = await getMatrixUseCase.execute('user-1', '2026-10', 4);
      const allRowIds = (result.rows || []).map((r) => r.accountId);

      expect(allRowIds).not.toContain('acc-cxc');
      expect(allRowIds).not.toContain('acc-cxp');
      expect(allRowIds).not.toContain('acc-capital');
      expect(allRowIds).toContain('acc-3');
      expect(allRowIds).toContain('acc-4');
    });

    it('should filter by category when categoryId is passed', async () => {
      const result = await getMatrixUseCase.execute('user-1', '2026-10', 4, 'INGRESOS');

      expect(result.startPeriod).toBe('2026-10');
      expect(analyticsQueryMock.findActiveMatrixAccounts).toHaveBeenCalledWith(
        'user-1',
        'INGRESOS',
      );
    });
  });

  describe('UpdateBudgetMatrixUseCase', () => {
    it('should update amounts across multiple periods and sub-rows atomically without fiscalYearId', async () => {
      const updates = [
        { periodId: 'p-2', accountId: 'acc-1', amount: 15000, flowIntention: FlowIntention.PAY },
        {
          periodId: 'p-2',
          accountId: 'acc-3',
          subRowId: 'sub-1',
          subRowLabel: 'Compras Financiadas',
          amount: 6000,
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          flowIntention: FlowIntention.PAY,
        },
      ];

      const result = await updateMatrixUseCase.execute('user-1', { updates });
      expect(result.success).toBe(true);
      expect(result.updatedCount).toBe(2);
    });

    it('should handle isDeleted cell updates by removing budget items', async () => {
      const updates = [
        {
          periodId: 'p-2',
          accountId: 'acc-3',
          subRowId: 'sub-1',
          amount: 0,
          isDeleted: true,
          flowIntention: FlowIntention.PAY,
        },
      ];

      const result = await updateMatrixUseCase.execute('user-1', updates);
      expect(result.success).toBe(true);
      expect(result.updatedCount).toBe(1);
    });
  });

  describe('DeleteBudgetMatrixRowUseCase', () => {
    it('should delete all budget item records for an account sub-row across periods', async () => {
      const result = await deleteRowUseCase.execute('user-1', 'rolling', 'acc-3', 'sub-1');
      expect(result.success).toBe(true);
      expect(result.deletedCount).toBe(2);
    });
  });
});
