import { Test, TestingModule } from '@nestjs/testing';
import { GetBudgetExecutionUseCase } from '@/budgets/application/use-cases/get-budget-execution.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetBudgetExecutionUseCase Unit Tests', () => {
  let useCase: GetBudgetExecutionUseCase;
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
        GetBudgetExecutionUseCase,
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

    useCase = module.get<GetBudgetExecutionUseCase>(GetBudgetExecutionUseCase);
  });

  it('should calculate budget execution, available amounts, and deviation rules correctly for INCOME and EXPENSE', async () => {
    const userId = 'user-123';
    const periodId = 'period-123';

    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
      id: periodId,
      userId,
      name: '2026-06',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      status: 'OPEN',
    });

    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
      new BudgetEnvelope('budget-123', userId, periodId, 'Junio 2026', [
        new BudgetItem('bi-1', 'budget-123', 'inc-salary', 10000000.0),
        new BudgetItem('bi-2', 'budget-123', 'inc-bonus', 1000000.0),
        new BudgetItem('bi-3', 'budget-123', 'exp-rent', 3000000.0),
        new BudgetItem('bi-4', 'budget-123', 'exp-food', 1500000.0),
      ]),
    );

    // Mock real amounts (CREDIT / DEBIT entries)
    analyticsQueryMock.getJournalEntrySumsByDateRange.mockResolvedValue({
      'inc-salary': { DEBIT: 0, CREDIT: 10000000.0 },
      'inc-bonus': { DEBIT: 0, CREDIT: 800000.0 },
      'exp-rent': { DEBIT: 3000000.0, CREDIT: 0 },
      'exp-food': { DEBIT: 1800000.0, CREDIT: 0 },
    });

    // Mock accounts list
    analyticsQueryMock.findAllUserAccounts.mockResolvedValue([
      {
        id: 'inc-salary',
        userId,
        name: 'Salario',
        type: 'INCOME',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'inc-bonus',
        userId,
        name: 'Aguinaldo',
        type: 'INCOME',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'exp-rent',
        userId,
        name: 'Alquiler',
        type: 'EXPENSE',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'exp-food',
        userId,
        name: 'Comida',
        type: 'EXPENSE',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
    ]);

    analyticsQueryMock.getInitialCashBalanceForPeriod.mockResolvedValue(0);

    const result = await useCase.execute(userId, periodId);

    // Verify metadata
    expect(result.periodName).toBe('2026-06');
    expect(result.friendlyName).toBe('Junio 2026');
    expect(result.startDate).toBe('2026-06-01');
    expect(result.endDate).toBe('2026-06-30');

    // Verify Income
    const salary = result.consumos.income.find((i) => i.accountId === 'inc-salary');
    expect(salary).toBeDefined();
    expect(salary!.budgeted).toBe(10000000.0);
    expect(salary!.real).toBe(10000000.0);
    expect(salary!.deviation).toBe(0.0);
    expect(salary!.isNegativeDeviation).toBe(false);

    const bonus = result.consumos.income.find((i) => i.accountId === 'inc-bonus');
    expect(bonus).toBeDefined();
    expect(bonus!.budgeted).toBe(1000000.0);
    expect(bonus!.real).toBe(800000.0);
    expect(bonus!.deviation).toBe(-200000.0);
    expect(bonus!.isNegativeDeviation).toBe(true);

    // Verify Expense
    const rent = result.consumos.expense.find((e) => e.accountId === 'exp-rent');
    expect(rent).toBeDefined();
    expect(rent!.budgeted).toBe(3000000.0);
    expect(rent!.real).toBe(3000000.0);
    expect(rent!.available).toBe(0.0);
    expect(rent!.isNegativeDeviation).toBe(false);

    const food = result.consumos.expense.find((e) => e.accountId === 'exp-food');
    expect(food).toBeDefined();
    expect(food!.budgeted).toBe(1500000.0);
    expect(food!.real).toBe(1800000.0);
    expect(food!.available).toBe(-300000.0);
    expect(food!.isNegativeDeviation).toBe(true);

    // Verify Consumos Totals
    expect(result.consumos.totalBudgetedIncome).toBe(11000000.0);
    expect(result.consumos.totalRealIncome).toBe(10800000.0);
    expect(result.consumos.totalBudgetedExpense).toBe(4500000.0);
    expect(result.consumos.totalRealExpense).toBe(4800000.0);
  });

  it('should calculate budget execution, cash deviations, and negative deviation rules for ASSETS and LIABILITIES', async () => {
    const userId = 'user-123';
    const periodId = 'period-123';

    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
      id: periodId,
      userId,
      name: '2026-06',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      status: 'OPEN',
    });

    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
      new BudgetEnvelope('budget-123', userId, periodId, 'Junio 2026', [
        new BudgetItem('bi-1', 'budget-123', 'ast-inv', -500000.0),
        new BudgetItem('bi-2', 'budget-123', 'ast-inv2', -1000000.0),
        new BudgetItem('bi-3', 'budget-123', 'lbl-debt', -2000000.0),
        new BudgetItem('bi-4', 'budget-123', 'lbl-loan', 5000000.0),
      ]),
    );

    analyticsQueryMock.getJournalEntrySumsByDateRange.mockResolvedValue({
      'ast-inv': { DEBIT: 600000.0, CREDIT: 0 },
      'ast-inv2': { DEBIT: 800000.0, CREDIT: 0 },
      'lbl-debt': { DEBIT: 2000000.0, CREDIT: 0 },
      'lbl-loan': { DEBIT: 0, CREDIT: 4000000.0 },
    });

    analyticsQueryMock.findAllUserAccounts.mockResolvedValue([
      {
        id: 'ast-inv',
        userId,
        name: 'Ahorro Mutual',
        type: 'ASSET',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'ast-inv2',
        userId,
        name: 'Fondo Plazo',
        type: 'ASSET',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'lbl-debt',
        userId,
        name: 'Préstamo Auto',
        type: 'LIABILITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'lbl-loan',
        userId,
        name: 'Crédito Personal',
        type: 'LIABILITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
    ]);

    analyticsQueryMock.getInitialCashBalanceForPeriod.mockResolvedValue(0);

    const result = await useCase.execute(userId, periodId);

    // Verify Asset Execution (ahorrosInversiones)
    const inv = result.ahorrosInversiones.find((a) => a.accountId === 'ast-inv');
    expect(inv).toBeDefined();
    expect(inv!.budgeted).toBe(-500000.0);
    expect(inv!.real).toBe(-600000.0);
    expect(inv!.deviation).toBe(-100000.0);
    expect(inv!.isNegativeDeviation).toBe(true);

    const inv2 = result.ahorrosInversiones.find((a) => a.accountId === 'ast-inv2');
    expect(inv2).toBeDefined();
    expect(inv2!.budgeted).toBe(-1000000.0);
    expect(inv2!.real).toBe(-800000.0);
    expect(inv2!.deviation).toBe(200000.0);
    expect(inv2!.isNegativeDeviation).toBe(false);

    // Verify Liability Execution (deudasTarjetas)
    const debt = result.deudasTarjetas.find((l) => l.accountId === 'lbl-debt');
    expect(debt).toBeDefined();
    expect(debt!.budgeted).toBe(-2000000.0);
    expect(debt!.real).toBe(-2000000.0);
    expect(debt!.deviation).toBe(0.0);
    expect(debt!.isNegativeDeviation).toBe(false);

    const loan = result.deudasTarjetas.find((l) => l.accountId === 'lbl-loan');
    expect(loan).toBeDefined();
    expect(loan!.budgeted).toBe(5000000.0);
    expect(loan!.real).toBe(4000000.0);
    expect(loan!.deviation).toBe(-1000000.0);
    expect(loan!.isNegativeDeviation).toBe(true);
  });

  it('should calculate Resumen de Liquidez correctly including initial cash, net flows, and final cash', async () => {
    const userId = 'user-123';
    const periodId = 'period-123';

    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
      id: periodId,
      userId,
      name: '2026-06',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      status: 'OPEN',
    });

    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
      new BudgetEnvelope('budget-123', userId, periodId, 'Junio 2026', [
        new BudgetItem('bi-1', 'budget-123', 'inc-salary', 10000000.0),
        new BudgetItem('bi-2', 'budget-123', 'exp-rent', 3000000.0),
        new BudgetItem('bi-3', 'budget-123', 'ast-inv', -500000.0),
        new BudgetItem('bi-4', 'budget-123', 'lbl-debt', -1000000.0),
      ]),
    );

    analyticsQueryMock.getJournalEntrySumsByDateRange.mockResolvedValue({
      'inc-salary': { DEBIT: 0, CREDIT: 10000000.0 },
      'exp-rent': { DEBIT: 3200000.0, CREDIT: 0 },
      'ast-inv': { DEBIT: 600000.0, CREDIT: 0 },
      'lbl-debt': { DEBIT: 1000000.0, CREDIT: 0 },
    });

    analyticsQueryMock.findAllUserAccounts.mockResolvedValue([
      {
        id: 'inc-salary',
        userId,
        name: 'Salario',
        type: 'INCOME',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'exp-rent',
        userId,
        name: 'Alquiler',
        type: 'EXPENSE',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'ast-inv',
        userId,
        name: 'Ahorro Mutual',
        type: 'ASSET',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
      {
        id: 'lbl-debt',
        userId,
        name: 'Préstamo Auto',
        type: 'LIABILITY',
        parentId: null,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        systemRole: null,
      },
    ]);

    analyticsQueryMock.getInitialCashBalanceForPeriod.mockResolvedValue(5000000.0);

    const result = await useCase.execute(userId, periodId);

    // Initial cash = 4,000,000 + 1,000,000 = 5,000,000
    expect(result.resumenLiquidez.saldoCajaInicialReal).toBe(5000000.0);

    expect(result.resumenLiquidez.flujoNetoConsumos.budgeted).toBe(7000000.0);
    expect(result.resumenLiquidez.flujoNetoConsumos.real).toBe(6800000.0);

    expect(result.resumenLiquidez.flujoNetoFinanciero.budgeted).toBe(-1500000.0);
    expect(result.resumenLiquidez.flujoNetoFinanciero.real).toBe(-1600000.0);

    expect(result.resumenLiquidez.flujoCajaNetoMes.budgeted).toBe(5500000.0);
    expect(result.resumenLiquidez.flujoCajaNetoMes.real).toBe(5200000.0);

    expect(result.resumenLiquidez.saldoCajaFinal.projected).toBe(10500000.0);
    expect(result.resumenLiquidez.saldoCajaFinal.real).toBe(10200000.0);
  });
});
