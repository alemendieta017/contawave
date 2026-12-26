import { BudgetMatrixSectionKey, CashFlowDirection } from '@sistema-contable/shared';
import { GetBudgetControlUseCase } from '@/budgets/application/get-budget-control.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { TransferBudgetFundsUseCase } from '@/budgets/application/transfer-budget-funds.use-case';
import { BudgetEnvelope, BudgetItem, BudgetReassignment } from '@/budgets/domain/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('Budget Execution Control & Fund Transfers Unit Tests', () => {
  let getControlUseCase: GetBudgetControlUseCase;
  let transferFundsUseCase: TransferBudgetFundsUseCase;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;
  let txManagerMock: jest.Mocked<TransactionManager>;

  const samplePeriod = {
    id: 'p-2026-08',
    userId: 'user-1',
    name: '2026-08',
    startDate: '2026-08-01',
    endDate: '2026-08-31',
    status: 'OPEN' as const,
  };

  const sampleAccounts = [
    {
      id: 'acc-inc-1',
      userId: 'user-1',
      name: 'Honorarios Profesionales',
      type: 'INCOME' as const,
      parentId: null,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
    {
      id: 'acc-exp-1',
      userId: 'user-1',
      name: 'Publicidad y Marketing',
      type: 'EXPENSE' as const,
      parentId: null,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
    {
      id: 'acc-exp-2',
      userId: 'user-1',
      name: 'Servicios Básicos',
      type: 'EXPENSE' as const,
      parentId: null,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
    {
      id: 'acc-asset-1',
      userId: 'user-1',
      name: 'Fondo Común FCI',
      type: 'ASSET' as const,
      parentId: null,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
    {
      id: 'acc-liab-1',
      userId: 'user-1',
      name: 'Préstamo Banco',
      type: 'LIABILITY' as const,
      parentId: null,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    },
  ];

  const defaultBudgetItems = [
    new BudgetItem(
      'bi-1',
      'b-1',
      'acc-inc-1',
      50000,
      null,
      null,
      CashFlowDirection.INGRESO_EFECTIVO,
    ),
    new BudgetItem(
      'bi-2',
      'b-1',
      'acc-exp-1',
      10000,
      null,
      null,
      CashFlowDirection.EGRESO_EFECTIVO,
    ),
    new BudgetItem('bi-3', 'b-1', 'acc-exp-2', 5000, null, null, CashFlowDirection.EGRESO_EFECTIVO),
    new BudgetItem(
      'bi-4',
      'b-1',
      'acc-asset-1',
      8000,
      'sub-fci-1',
      'Aporte FCI',
      CashFlowDirection.EGRESO_EFECTIVO,
    ),
    new BudgetItem(
      'bi-5',
      'b-1',
      'acc-liab-1',
      4000,
      'sub-loan-1',
      'Pago Cuota',
      CashFlowDirection.EGRESO_EFECTIVO,
    ),
  ];

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest
        .fn()
        .mockResolvedValue(
          new BudgetEnvelope('b-1', 'user-1', 'p-2026-08', 'Agosto 2026', defaultBudgetItems),
        ),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest.fn().mockImplementation(async (e) => e),
      saveEnvelopes: jest.fn().mockImplementation(async (e) => e),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest
        .fn()
        .mockImplementation(async (item) => ({ ...item, id: item.id || 'item-1' })),
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn().mockResolvedValue(undefined),
      deleteMatrixRows: jest.fn().mockResolvedValue(0),
      saveReassignment: jest
        .fn()
        .mockImplementation(
          async (r) =>
            new BudgetReassignment(
              'reassign-1',
              r.userId,
              r.periodId,
              r.sourceAccountId,
              r.targetAccountId,
              r.amount,
              r.reason,
            ),
        ),
      findLegacyBudgetsForPeriod: jest.fn().mockResolvedValue([]),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(samplePeriod),
      findPeriodByUserAndName: jest.fn().mockResolvedValue(null),
      findAllPeriodsByUser: jest.fn().mockResolvedValue([samplePeriod]),
      findPeriodsByNames: jest.fn().mockResolvedValue([]),
      findPreviousPeriod: jest.fn().mockResolvedValue(null),
      findEligibleBudgetAccounts: jest.fn().mockResolvedValue([]),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue(sampleAccounts),
      findAllUserAccounts: jest.fn().mockResolvedValue(sampleAccounts),
      findUserAccountsByIds: jest.fn().mockResolvedValue([]),
      findUserAccountById: jest
        .fn()
        .mockImplementation(async (_userId: string, accountId: string) => {
          return sampleAccounts.find((a) => a.id === accountId) || null;
        }),
      getJournalEntryDebitSumsByDateRange: jest.fn().mockResolvedValue({}),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
      getAccountJournalEntriesInDateRange: jest.fn().mockResolvedValue([]),
      getInitialCashBalanceForPeriod: jest.fn().mockResolvedValue(0),
    };

    getControlUseCase = new GetBudgetControlUseCase(
      txManagerMock,
      budgetRepoMock,
      analyticsQueryMock,
    );
    transferFundsUseCase = new TransferBudgetFundsUseCase(
      txManagerMock,
      budgetRepoMock,
      analyticsQueryMock,
    );
  });

  describe('GetBudgetControlUseCase', () => {
    it('should compute available balance = budgeted - executed - committed across 4 financial blocks', async () => {
      const result = await getControlUseCase.execute('user-1', 'p-2026-08');

      expect(result.sections).toBeDefined();
      expect(result.sections).toHaveLength(4);

      const incomeSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.INGRESOS,
      );
      const expenseSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
      );
      const assetSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.AHORRO_INVERSIONES,
      );
      const liabSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
      );

      expect(incomeSec?.budgeted).toBe(50000);
      expect(incomeSec?.executed).toBe(0);
      expect(incomeSec?.available).toBe(50000);

      expect(expenseSec?.budgeted).toBe(15000);
      expect(expenseSec?.executed).toBe(0);
      expect(expenseSec?.available).toBe(15000);

      expect(assetSec?.budgeted).toBe(8000);
      expect(assetSec?.available).toBe(8000);

      expect(liabSec?.budgeted).toBe(4000);
      expect(liabSec?.available).toBe(4000);

      expect(result.summary.totalBudgeted).toBe(77000);
      expect(result.summary.totalExecuted).toBe(0);
      expect(result.summary.totalCommitted).toBe(0);
      expect(result.summary.totalAvailable).toBe(77000);
      expect(result.summary.overallConsumptionPercentage).toBe(0);
      expect(result.summary.overallGaugeStatus).toBe('NORMAL');
    });

    it('should assign gauge status NORMAL (<75%), WARNING (75-99%), and OVERBUDGET (>=100%) based on ledger debits and credits', async () => {
      const customAccounts = [
        {
          id: 'acc-normal',
          userId: 'user-1',
          name: 'Normal Exp',
          type: 'EXPENSE' as const,
          parentId: null,
          status: 'ACTIVE' as const,
          isCashOrBank: false,
          isControlAccount: false,
          systemRole: null,
        },
        {
          id: 'acc-warning',
          userId: 'user-1',
          name: 'Warning Exp',
          type: 'EXPENSE' as const,
          parentId: null,
          status: 'ACTIVE' as const,
          isCashOrBank: false,
          isControlAccount: false,
          systemRole: null,
        },
        {
          id: 'acc-over',
          userId: 'user-1',
          name: 'Overbudget Exp',
          type: 'EXPENSE' as const,
          parentId: null,
          status: 'ACTIVE' as const,
          isCashOrBank: false,
          isControlAccount: false,
          systemRole: null,
        },
      ];

      analyticsQueryMock.findActiveMatrixAccounts.mockResolvedValue(customAccounts);
      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('b-1', 'user-1', 'p-2026-08', 'Agosto 2026', [
          new BudgetItem(
            'bi-1',
            'b-1',
            'acc-normal',
            10000,
            null,
            null,
            CashFlowDirection.EGRESO_EFECTIVO,
          ),
          new BudgetItem(
            'bi-2',
            'b-1',
            'acc-warning',
            10000,
            null,
            null,
            CashFlowDirection.EGRESO_EFECTIVO,
          ),
          new BudgetItem(
            'bi-3',
            'b-1',
            'acc-over',
            10000,
            null,
            null,
            CashFlowDirection.EGRESO_EFECTIVO,
          ),
        ]),
      );

      // Journal entries to yield 50% (5000), 80% (8000), and 110% (11000) execution
      analyticsQueryMock.getJournalEntrySumsByDateRange.mockResolvedValue({
        'acc-normal': { DEBIT: 5000, CREDIT: 0 },
        'acc-warning': { DEBIT: 8000, CREDIT: 0 },
        'acc-over': { DEBIT: 11000, CREDIT: 0 },
      });

      const result = await getControlUseCase.execute('user-1', 'p-2026-08');

      const expenseSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
      );
      expect(expenseSec).toBeDefined();

      const normalItem = expenseSec!.items.find((i) => i.accountId === 'acc-normal');
      const warningItem = expenseSec!.items.find((i) => i.accountId === 'acc-warning');
      const overItem = expenseSec!.items.find((i) => i.accountId === 'acc-over');

      expect(normalItem?.gaugeStatus).toBe('NORMAL');
      expect(normalItem?.consumptionPercentage).toBe(50);
      expect(normalItem?.available).toBe(5000);

      expect(warningItem?.gaugeStatus).toBe('WARNING');
      expect(warningItem?.consumptionPercentage).toBe(80);
      expect(warningItem?.available).toBe(2000);

      expect(overItem?.gaugeStatus).toBe('OVERBUDGET');
      expect(overItem?.consumptionPercentage).toBe(110);
      expect(overItem?.available).toBe(-1000);
    });
  });

  describe('TransferBudgetFundsUseCase', () => {
    it('should reject transfer if source account equals target account', async () => {
      await expect(
        transferFundsUseCase.execute('user-1', {
          periodId: 'p-2026-08',
          sourceAccountId: 'acc-exp-1',
          targetAccountId: 'acc-exp-1',
          amount: 1000,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('should reject transfer if amount is zero or negative', async () => {
      await expect(
        transferFundsUseCase.execute('user-1', {
          periodId: 'p-2026-08',
          sourceAccountId: 'acc-exp-1',
          targetAccountId: 'acc-exp-2',
          amount: 0,
        }),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        transferFundsUseCase.execute('user-1', {
          periodId: 'p-2026-08',
          sourceAccountId: 'acc-exp-1',
          targetAccountId: 'acc-exp-2',
          amount: -500,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('should reject transfer between accounts with different cash flow directions (e.g. Expense to Income)', async () => {
      await expect(
        transferFundsUseCase.execute('user-1', {
          periodId: 'p-2026-08',
          sourceAccountId: 'acc-exp-1', // EGRESO_EFECTIVO
          targetAccountId: 'acc-inc-1', // INGRESO_EFECTIVO
          amount: 1000,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('should reject transfer if source available residual balance is insufficient', async () => {
      await expect(
        transferFundsUseCase.execute('user-1', {
          periodId: 'p-2026-08',
          sourceAccountId: 'acc-exp-1',
          targetAccountId: 'acc-exp-2',
          amount: 20000, // budgeted is only 10000
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('should successfully transfer budget funds between same-direction accounts (e.g. Expense to Asset Investment) and record audit log', async () => {
      const result = await transferFundsUseCase.execute('user-1', {
        periodId: 'p-2026-08',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-asset-1',
        amount: 2000,
        reason: 'Reasignación de sobrante de publicidad hacia aporte FCI',
      });

      expect(result.success).toBe(true);
      expect(result.updatedSourceAvailable).toBe(8000);
      expect(budgetRepoMock.saveItem).toHaveBeenCalled();
      expect(budgetRepoMock.saveReassignment).toHaveBeenCalled();
    });
  });

  describe('Projected Income Statement & Variance Control', () => {
    it('should compute projected income, expenses, and operating surplus from budget items', async () => {
      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('b-1', 'user-1', 'p-2026-08', 'Agosto 2026', [
          new BudgetItem('bi-1', 'b-1', 'acc-inc-1', 60000),
          new BudgetItem('bi-2', 'b-1', 'acc-exp-1', 25000),
        ]),
      );

      const result = await getControlUseCase.execute('user-1', 'p-2026-08');

      const incomeSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.INGRESOS,
      );
      const expenseSec = result.sections!.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
      );

      expect(incomeSec?.budgeted).toBe(60000);
      expect(expenseSec?.budgeted).toBe(25000);
      expect(incomeSec!.budgeted - expenseSec!.budgeted).toBe(35000);
    });
  });
});
