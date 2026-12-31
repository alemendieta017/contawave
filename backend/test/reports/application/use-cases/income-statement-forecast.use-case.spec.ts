import { Test, TestingModule } from '@nestjs/testing';
import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import { LoanCashFlowAdapter } from '@/loans/application/adapters/loan-cash-flow.adapter';
import { IncomeStatementForecastUseCase } from '@/reports/application/use-cases/income-statement-forecast.use-case';
import {
  ReportPeriodBalanceWithAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('Financial Forecast Reports (IncomeStatementForecastUseCase & Rolling Math)', () => {
  let incomeUseCase: IncomeStatementForecastUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((cb: () => Promise<unknown>) => cb()),
    };

    reportsQueryMock = {
      findPeriodByIdOrName: jest.fn().mockResolvedValue(null),
      findPeriodsByIdsOrNames: jest.fn().mockResolvedValue([]),
      findPeriodContainingDate: jest.fn().mockResolvedValue(null),
      findLatestPeriodBeforeDate: jest.fn().mockResolvedValue(null),
      findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
      findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
      findPeriodByStartOrName: jest.fn().mockResolvedValue(null),
      ensureMonthlyPeriods: jest.fn().mockResolvedValue([]),
      findUserAccounts: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalances: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalancesWithAccounts: jest.fn().mockResolvedValue([]),
      findLatestCashClosingBalancesBeforeDate: jest.fn().mockResolvedValue([]),
      sumJournalEntriesByAccountAndType: jest.fn().mockResolvedValue([]),
      findCommitmentsForBreakdown: jest.fn().mockResolvedValue([]),
      findBudgetItemsForPeriod: jest.fn().mockResolvedValue([]),
      findTransactionsWithEntriesInRange: jest.fn().mockResolvedValue([]),
      findSettlementCategoryMetaByTransactionIds: jest.fn().mockResolvedValue([]),
      findExcludedCardStructuralTxIds: jest.fn().mockResolvedValue(new Set<string>()),
      findAllTransactionsWithEntriesOrdered: jest.fn().mockResolvedValue([]),
      deleteAllAccountPeriodBalancesForUser: jest.fn().mockResolvedValue(undefined),
      saveReconstructedBalances: jest.fn().mockResolvedValue(undefined),
      sumCategoryEntries: jest.fn().mockResolvedValue([]),
      getNetWorthHistory: jest.fn().mockResolvedValue([]),
      findTransactionsForExcelExport: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IncomeStatementForecastUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
      ],
    }).compile();

    incomeUseCase = module.get<IncomeStatementForecastUseCase>(IncomeStatementForecastUseCase);
  });

  describe('IncomeStatementForecastUseCase', () => {
    it('should throw EntityNotFoundException if fiscal year is not found', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);

      await expect(incomeUseCase.execute('user-123', 'fy-uuid')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should calculate monthly real and projected income statement correctly', async () => {
      const periods: ReportPeriodRecord[] = [
        {
          id: 'p-jan',
          userId: 'user-123',
          name: '2026-01',
          startDate: '2026-01-01',
          endDate: '2026-01-31',
          status: 'CLOSED',
        },
        {
          id: 'p-feb',
          userId: 'user-123',
          name: '2026-02',
          startDate: '2026-02-01',
          endDate: '2026-02-28',
          status: 'OPEN',
        },
        {
          id: 'p-mar',
          userId: 'user-123',
          name: '2026-03',
          startDate: '2026-03-01',
          endDate: '2026-03-31',
          status: 'OPEN',
        },
      ];

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(periods[0]);
      reportsQueryMock.ensureMonthlyPeriods.mockResolvedValue(periods);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'acc-inc',
          userId: 'user-123',
          name: 'Salario',
          type: 'INCOME',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-exp',
          userId: 'user-123',
          name: 'Alquiler',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);

      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockImplementation(
        async (periodId: string): Promise<ReportPeriodBalanceWithAccountRecord[]> => {
          if (periodId === 'p-jan') {
            return [
              {
                accountId: 'acc-inc',
                periodId: 'p-jan',
                openingBalance: 0,
                totalDebits: 0,
                totalCredits: 10000,
                closingBalance: 10000,
                account: { id: 'acc-inc', type: 'INCOME', name: 'Salario', isCashOrBank: false },
              },
              {
                accountId: 'acc-exp',
                periodId: 'p-jan',
                openingBalance: 0,
                totalDebits: 3000,
                totalCredits: 0,
                closingBalance: 3000,
                account: { id: 'acc-exp', type: 'EXPENSE', name: 'Alquiler', isCashOrBank: false },
              },
            ];
          }
          if (periodId === 'p-feb') {
            return [
              {
                accountId: 'acc-inc',
                periodId: 'p-feb',
                openingBalance: 0,
                totalDebits: 1000,
                totalCredits: 12000,
                closingBalance: 11000,
                account: { id: 'acc-inc', type: 'INCOME', name: 'Salario', isCashOrBank: false },
              },
              {
                accountId: 'acc-exp',
                periodId: 'p-feb',
                openingBalance: 0,
                totalDebits: 4000,
                totalCredits: 500,
                closingBalance: 3500,
                account: { id: 'acc-exp', type: 'EXPENSE', name: 'Alquiler', isCashOrBank: false },
              },
            ];
          }
          return [];
        },
      );

      reportsQueryMock.findBudgetItemsForPeriod.mockImplementation(
        async (_userId: string, periodId: string) => {
          if (periodId === 'p-mar') {
            return [
              {
                accountId: 'acc-inc',
                amount: 15000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-inc',
                  type: 'INCOME',
                  name: 'Salario',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: 'acc-exp',
                amount: 3500,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-exp',
                  type: 'EXPENSE',
                  name: 'Alquiler',
                  systemRole: null,
                  parentId: null,
                },
              },
            ];
          }
          return [];
        },
      );

      const currentDate = new Date('2026-02-15');
      const result = await incomeUseCase.execute('user-123', 'fy-uuid', false, currentDate);

      expect(result.fiscalYearName).toBe('Año Calendario 2026');
      expect(result.months).toHaveLength(3);

      // Jan: CLOSED (Real)
      expect(result.months[0]).toEqual({
        periodId: 'p-jan',
        periodName: '2026-01',
        status: 'CLOSED',
        income: 10000,
        expense: 3000,
        netProfit: 7000,
        isReal: true,
      });

      // Feb: OPEN but start date < 2026-02-15 (Real)
      expect(result.months[1]).toEqual({
        periodId: 'p-feb',
        periodName: '2026-02',
        status: 'OPEN',
        income: 11000,
        expense: 3500,
        netProfit: 7500,
        isReal: true,
      });

      // Mar: OPEN and start date >= 2026-02-15 (Projected)
      expect(result.months[2]).toEqual({
        periodId: 'p-mar',
        periodName: '2026-03',
        status: 'OPEN',
        income: 15000,
        expense: 3500,
        netProfit: 11500,
        isReal: false,
      });
    });

    it('merges scheduled loan expenses in current month (add) and projected months (max), handles missing/synthetic periods and null query payloads', async () => {
      const loanAdapterMock = {
        getScheduledCashFlowItems: jest.fn().mockResolvedValue([
          // Skipped: wrong sourceType
          {
            sourceType: 'COMMITMENT',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-int',
            periodName: '2026-02',
            dueDate: '2026-02-20',
            amount: 999,
          },
          // Skipped: wrong direction
          {
            sourceType: 'LOAN',
            direction: 'INFLOW',
            categoryAccountId: 'acc-int',
            periodName: '2026-02',
            dueDate: '2026-02-20',
            amount: 999,
          },
          // Skipped: non-EXPENSE account
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-inc',
            periodName: '2026-02',
            dueDate: '2026-02-20',
            amount: 999,
          },
          // Included (current month add mode, stacked across two items, fallback periodName from dueDate)
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-int',
            periodName: '',
            dueDate: '2026-02-22',
            amount: 200,
          },
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-int',
            periodName: '2026-02',
            dueDate: '2026-02-25',
            amount: 300,
          },
          // Included (projected month max mode: exceeds budget 400 -> 700)
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-int',
            periodName: '2026-03',
            dueDate: '2026-03-22',
            amount: 700,
          },
          // Included (projected month max mode: <= budget 1000 -> no delta)
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-exp',
            periodName: '2026-03',
            dueDate: '2026-03-22',
            amount: 500,
          },
          // Zero amount skipped in applyLoanExpensesForPeriod
          {
            sourceType: 'LOAN',
            direction: 'OUTFLOW',
            categoryAccountId: 'acc-zero',
            periodName: '2026-03',
            dueDate: '2026-03-22',
            amount: 0,
          },
        ]),
      };

      const ucWithLoans = new IncomeStatementForecastUseCase(
        { runInTransaction: jest.fn((cb: () => Promise<unknown>) => cb()) } as never,
        reportsQueryMock,
        loanAdapterMock as unknown as LoanCashFlowAdapter,
      );

      const febPeriod: ReportPeriodRecord = {
        id: 'p-feb',
        userId: 'user-123',
        name: '2026-02',
        startDate: '2026-02-01',
        endDate: '2026-02-28',
        status: 'OPEN',
      };
      const marPeriod: ReportPeriodRecord = {
        id: 'p-mar',
        userId: 'user-123',
        name: '2026-03',
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(febPeriod);
      reportsQueryMock.findPeriodByStartOrName.mockImplementation(async (_uid, _start, pName) => {
        if (pName === '2026-02') return febPeriod;
        if (pName === '2026-03') return marPeriod;
        return null;
      });
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'acc-inc',
          userId: 'user-123',
          name: 'Salario',
          type: 'INCOME',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-exp',
          userId: 'user-123',
          name: 'Alquiler',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-int',
          userId: 'user-123',
          name: 'Intereses',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-zero',
          userId: 'user-123',
          name: 'Otros',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-asset',
          userId: 'user-123',
          name: 'Caja',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: true,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);

      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockResolvedValue([
        {
          accountId: 'acc-asset',
          periodId: 'p-feb',
          openingBalance: 0,
          totalDebits: 100,
          totalCredits: 0,
          closingBalance: 100,
          account: { id: 'acc-asset', type: 'ASSET', name: 'Caja', isCashOrBank: true },
        },
        {
          accountId: 'acc-unknown',
          periodId: 'p-feb',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 0,
          account: null as never,
        },
      ]);

      reportsQueryMock.findBudgetItemsForPeriod.mockImplementation(async (_uid, pid) => {
        if (pid === 'p-mar') {
          return [
            {
              accountId: 'acc-int',
              amount: 400,
              cashFlowDirection: null,
              flowIntention: null,
              account: {
                id: 'acc-int',
                type: 'EXPENSE',
                name: 'Intereses',
                systemRole: null,
                parentId: null,
              },
            },
            {
              accountId: 'acc-exp',
              amount: 1000,
              cashFlowDirection: null,
              flowIntention: null,
              account: {
                id: 'acc-exp',
                type: 'EXPENSE',
                name: 'Alquiler',
                systemRole: null,
                parentId: null,
              },
            },
            {
              accountId: 'acc-missing',
              amount: 50,
              cashFlowDirection: null,
              flowIntention: null,
              account: null as never,
            },
          ];
        }
        return [];
      });

      const res = await ucWithLoans.execute('user-123', '2026-02', true, new Date('2026-02-15'), 4);

      expect(res.months).toHaveLength(4);
      expect(res.months[0].expense).toBe(500);
      expect(res.months[1].expense).toBe(1700);
      // Synthetic periods have 0 expense and skip DB balance/budget calls
      expect(res.months[2].expense).toBe(0);
    });
  });

  describe('Four-Quadrant Categorization & Rolling Cash Flow Mathematical Engine', () => {
    function calculateRollingCashFlow(
      periods: Array<{ id: string; name: string }>,
      items: Array<{
        periodId: string;
        accountType: 'INCOME' | 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'EQUITY';
        amount: number;
        cashFlowDirection?: CashFlowDirection | null;
        flowIntention?: FlowIntention | null;
      }>,
      initialCashBalance: number,
    ) {
      const totalInflows: Record<string, number> & { total: number } = { total: 0 };
      const operatingExpenses: Record<string, number> & { total: number } = { total: 0 };
      const operatingSurplus: Record<string, number> & { total: number } = { total: 0 };
      const investmentsAndSavings: Record<string, number> & { total: number } = { total: 0 };
      const debtFinancing: Record<string, number> & { total: number } = { total: 0 };
      const netCashFlow: Record<string, number> & { total: number } = { total: 0 };
      const openingCash: Record<string, number> = {};
      const closingCash: Record<string, number> = {};
      const shortfallAlerts: Record<string, { isNegative: boolean; shortfall: number }> = {};

      let currentCash = initialCashBalance;

      for (let i = 0; i < periods.length; i++) {
        const p = periods[i];
        const periodItems = items.filter((it) => it.periodId === p.id);

        let inflows = 0;
        let expenses = 0;
        let savings = 0;
        let debt = 0;

        for (const item of periodItems) {
          const val = Number(item.amount) || 0;
          if (
            item.accountType === 'INCOME' ||
            item.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO
          ) {
            inflows += val;
          } else if (item.accountType === 'EXPENSE') {
            expenses += val;
          } else if (
            item.accountType === 'ASSET' ||
            item.flowIntention === FlowIntention.INVEST ||
            item.flowIntention === FlowIntention.SAVE
          ) {
            savings += val;
          } else if (
            item.accountType === 'LIABILITY' ||
            item.accountType === 'EQUITY' ||
            item.flowIntention === FlowIntention.PAY
          ) {
            debt += val;
          }
        }

        totalInflows[p.id] = inflows;
        totalInflows.total += inflows;

        operatingExpenses[p.id] = expenses;
        operatingExpenses.total += expenses;

        const surplus = inflows - expenses;
        operatingSurplus[p.id] = surplus;
        operatingSurplus.total += surplus;

        investmentsAndSavings[p.id] = savings;
        investmentsAndSavings.total += savings;

        debtFinancing[p.id] = debt;
        debtFinancing.total += debt;

        const net = surplus - savings - debt;
        netCashFlow[p.id] = net;
        netCashFlow.total += net;

        openingCash[p.id] = currentCash;
        const closing = currentCash + net;
        closingCash[p.id] = closing;

        shortfallAlerts[p.id] = {
          isNegative: closing < 0,
          shortfall: closing < 0 ? Math.abs(closing) : 0,
        };

        currentCash = closing;
      }

      return {
        totalInflows,
        operatingExpenses,
        operatingSurplus,
        investmentsAndSavings,
        debtFinancing,
        netCashFlow,
        openingCash,
        closingCash,
        shortfallAlerts,
      };
    }

    it('should correctly classify all 4 quadrants and compute operating surplus vs net cash flow', () => {
      const periods = [
        { id: 'p-1', name: '2026-08' },
        { id: 'p-2', name: '2026-09' },
      ];

      const items = [
        { periodId: 'p-1', accountType: 'INCOME' as const, amount: 3500 },
        { periodId: 'p-1', accountType: 'EXPENSE' as const, amount: 1800 },
        {
          periodId: 'p-1',
          accountType: 'ASSET' as const,
          amount: 500,
          flowIntention: FlowIntention.INVEST,
        },
        {
          periodId: 'p-1',
          accountType: 'LIABILITY' as const,
          amount: 400,
          flowIntention: FlowIntention.PAY,
        },
        { periodId: 'p-2', accountType: 'INCOME' as const, amount: 3500 },
        { periodId: 'p-2', accountType: 'EXPENSE' as const, amount: 2000 },
        {
          periodId: 'p-2',
          accountType: 'ASSET' as const,
          amount: 800,
          flowIntention: FlowIntention.INVEST,
        },
        {
          periodId: 'p-2',
          accountType: 'LIABILITY' as const,
          amount: 400,
          flowIntention: FlowIntention.PAY,
        },
      ];

      const initialCash = 2500;
      const forecast = calculateRollingCashFlow(periods, items, initialCash);

      expect(forecast.operatingSurplus['p-1']).toBe(1700);
      expect(forecast.netCashFlow['p-1']).toBe(800);
      expect(forecast.openingCash['p-1']).toBe(2500);
      expect(forecast.closingCash['p-1']).toBe(3300);
      expect(forecast.shortfallAlerts['p-1']).toEqual({ isNegative: false, shortfall: 0 });

      expect(forecast.operatingSurplus['p-2']).toBe(1500);
      expect(forecast.netCashFlow['p-2']).toBe(300);
      expect(forecast.openingCash['p-2']).toBe(3300);
      expect(forecast.closingCash['p-2']).toBe(3600);
      expect(forecast.shortfallAlerts['p-2']).toEqual({ isNegative: false, shortfall: 0 });

      expect(forecast.totalInflows.total).toBe(7000);
      expect(forecast.operatingExpenses.total).toBe(3800);
      expect(forecast.operatingSurplus.total).toBe(3200);
      expect(forecast.investmentsAndSavings.total).toBe(1300);
      expect(forecast.debtFinancing.total).toBe(800);
      expect(forecast.netCashFlow.total).toBe(1100);
    });

    it('should accurately trigger negative cash alerts and calculate shortfall when closing cash drops below zero', () => {
      const periods = [
        { id: 'p-1', name: '2026-08' },
        { id: 'p-2', name: '2026-09' },
        { id: 'p-3', name: '2026-10' },
      ];

      const items = [
        { periodId: 'p-1', accountType: 'INCOME' as const, amount: 1000 },
        { periodId: 'p-1', accountType: 'EXPENSE' as const, amount: 2000 },
        { periodId: 'p-2', accountType: 'INCOME' as const, amount: 1000 },
        { periodId: 'p-2', accountType: 'EXPENSE' as const, amount: 1500 },
        { periodId: 'p-3', accountType: 'INCOME' as const, amount: 3000 },
        { periodId: 'p-3', accountType: 'EXPENSE' as const, amount: 1000 },
      ];

      const initialCash = 800;
      const forecast = calculateRollingCashFlow(periods, items, initialCash);

      expect(forecast.openingCash['p-1']).toBe(800);
      expect(forecast.closingCash['p-1']).toBe(-200);
      expect(forecast.shortfallAlerts['p-1']).toEqual({ isNegative: true, shortfall: 200 });

      expect(forecast.openingCash['p-2']).toBe(-200);
      expect(forecast.closingCash['p-2']).toBe(-700);
      expect(forecast.shortfallAlerts['p-2']).toEqual({ isNegative: true, shortfall: 700 });

      expect(forecast.openingCash['p-3']).toBe(-700);
      expect(forecast.closingCash['p-3']).toBe(1300);
      expect(forecast.shortfallAlerts['p-3']).toEqual({ isNegative: false, shortfall: 0 });
    });
  });
});
