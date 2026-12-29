import { AccountStatus, AccountType, BudgetGaugeStatus } from '@sistema-contable/shared';
import { GetDashboardSummaryUseCase } from '@/dashboard/application/use-cases/get-dashboard-summary.use-case';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('GetDashboardSummaryUseCase', () => {
  const userId = 'user-1';

  const makeDeps = () => ({
    txManager: {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    },
    dashboardQuery: {
      findPeriodByUserAndName: jest.fn().mockResolvedValue({ id: 'period-1', name: '2026-12' }),
      findRecentTransactions: jest.fn().mockResolvedValue([]),
    },
    getAccountsSummaryUseCase: {
      execute: jest.fn().mockResolvedValue({
        netWorth: 1500000,
        totalAssets: 2000000,
        totalLiabilities: 500000,
        accounts: [
          {
            id: 'acc-1',
            name: 'Banco Itaú',
            type: AccountType.ASSET,
            status: AccountStatus.ACTIVE,
            isCashOrBank: true,
            isControlAccount: false,
            balance: 1200000,
          },
          {
            id: 'acc-2',
            name: 'Efectivo',
            type: AccountType.ASSET,
            status: AccountStatus.ACTIVE,
            isCashOrBank: true,
            isControlAccount: false,
            balance: 300000,
          },
          {
            id: 'acc-inactive',
            name: 'Caja vieja',
            type: AccountType.ASSET,
            status: AccountStatus.INACTIVE,
            isCashOrBank: true,
            isControlAccount: false,
            balance: 999999,
          },
          {
            id: 'acc-non-cash',
            name: 'Auto',
            type: AccountType.ASSET,
            status: AccountStatus.ACTIVE,
            isCashOrBank: false,
            isControlAccount: false,
            balance: 500000,
          },
        ],
      }),
    },
    netWorthEvolutionUseCase: {
      execute: jest.fn().mockResolvedValue({
        history: Array.from({ length: 15 }, (_, idx) => ({
          period: `2025-${String((idx % 12) + 1).padStart(2, '0')}`,
          date: `2025-${String((idx % 12) + 1).padStart(2, '0')}-28`,
          assets: 1000 + idx * 100,
          liabilities: 200,
          netWorth: 800 + idx * 100,
        })),
        latest: { assets: 2400, liabilities: 200, netWorth: 2200 },
        change12Months: 500,
        changePercentage: 25,
      }),
    },
    cashFlowStatementForecastUseCase: {
      execute: jest.fn().mockResolvedValue({
        months: [
          {
            periodName: '2026-12',
            isReal: true,
            isCurrent: true,
            initialCash: 1000,
            totalEntradas: 600,
            totalSalidas: 400,
            netFlow: 200,
            finalCash: 1200,
          },
        ],
      }),
    },
    getCategoryStatisticsUseCase: {
      execute: jest.fn().mockImplementation((_uid: string, _p: string, type: string) => {
        if (type === 'INCOME') {
          return Promise.resolve([
            { accountId: 'inc-1', accountName: 'Salario', amount: 1000, percentage: 100 },
          ]);
        }
        return Promise.resolve([
          { accountId: 'exp-1', accountName: 'Vivienda', amount: 400, percentage: 100 },
        ]);
      }),
    },
    getBudgetControlUseCase: {
      execute: jest.fn().mockResolvedValue({
        periodId: 'period-1',
        summary: {
          totalBudgeted: 1000,
          totalExecuted: 750,
          overallConsumptionPercentage: 75,
        },
        sections: [
          {
            sectionKey: 'INGRESOS',
            items: [
              {
                accountId: 'inc-1',
                accountName: 'Salario',
                budgeted: 1000,
                executed: 1000,
                consumptionPercentage: 100,
                gaugeStatus: BudgetGaugeStatus.NORMAL,
              },
            ],
          },
          {
            sectionKey: 'GASTOS_VIDA',
            items: [
              {
                accountId: 'exp-ok',
                accountName: 'Servicios',
                budgeted: 300,
                executed: 100,
                consumptionPercentage: 33.3,
                gaugeStatus: BudgetGaugeStatus.NORMAL,
              },
              {
                accountId: 'exp-over',
                accountName: 'Salidas',
                budgeted: 200,
                executed: 250,
                consumptionPercentage: 125,
                gaugeStatus: BudgetGaugeStatus.OVERBUDGET,
              },
              {
                accountId: 'exp-warn',
                accountName: 'Comida',
                budgeted: 500,
                executed: 450,
                consumptionPercentage: 90,
                gaugeStatus: BudgetGaugeStatus.WARNING,
              },
            ],
          },
        ],
      }),
    },
    getCreditCardsUseCase: {
      list: jest.fn().mockResolvedValue({ cards: [] }),
    },
    getLoansUseCase: {
      list: jest.fn().mockResolvedValue({ loans: [] }),
    },
    getCommitmentsUseCase: {
      list: jest.fn().mockResolvedValue({ commitments: [] }),
    },
    userCurrencyService: {
      getUserBaseCurrency: jest.fn().mockResolvedValue({
        code: 'PYG',
        symbol: '₲',
        decimalPlaces: 0,
      }),
    },
  });

  const makeUseCase = (deps: ReturnType<typeof makeDeps>) =>
    new GetDashboardSummaryUseCase(
      deps.txManager as never,
      deps.dashboardQuery as never,
      deps.getAccountsSummaryUseCase as never,
      deps.netWorthEvolutionUseCase as never,
      deps.cashFlowStatementForecastUseCase as never,
      deps.getCategoryStatisticsUseCase as never,
      deps.getBudgetControlUseCase as never,
      deps.getCreditCardsUseCase as never,
      deps.getLoansUseCase as never,
      deps.getCommitmentsUseCase as never,
      deps.userCurrencyService as never,
    );

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects invalid period format', async () => {
    const deps = makeDeps();
    const uc = makeUseCase(deps);

    await expect(uc.execute(userId, '2026-13')).rejects.toThrow(DomainValidationException);
  });

  it('computes KPIs, available cash, profit margin, trimmed history, and sorted budget items', async () => {
    const deps = makeDeps();
    const uc = makeUseCase(deps);

    const res = await uc.execute(userId, '2026-12', 0);

    expect(res.period).toBe('2026-12');
    expect(res.baseCurrency).toEqual({ code: 'PYG', symbol: '₲', decimalPlaces: 0 });
    expect(res.kpis.availableCashTotal).toBe(1500000);
    expect(res.kpis.availableCashAccounts.map((a) => a.id)).toEqual(['acc-1', 'acc-2']);
    expect(res.kpis.monthlyIncome).toBe(1000);
    expect(res.kpis.monthlyExpense).toBe(400);
    expect(res.kpis.monthlyNetResult).toBe(600);
    expect(res.kpis.profitMarginPercentage).toBe(60);
    expect(res.netWorthEvolution.history).toHaveLength(12);
    expect(res.cashFlowForecast[0]).toMatchObject({
      period: '2026-12',
      label: 'Dic 26',
      isActual: true,
      isCurrent: true,
      inflows: 600,
      outflows: 400,
    });
    expect(res.budgetControl.hasBudget).toBe(true);
    expect(res.budgetControl.exceededCount).toBe(1);
    expect(res.budgetControl.warningCount).toBe(1);
    expect(res.budgetControl.items.map((i) => i.accountId)).toEqual([
      'exp-over',
      'exp-warn',
      'exp-ok',
    ]);
  });

  it('returns null profitMarginPercentage when monthlyIncome is zero and handles missing period budget', async () => {
    const deps = makeDeps();
    deps.getCategoryStatisticsUseCase.execute.mockResolvedValue([]);
    deps.dashboardQuery.findPeriodByUserAndName.mockResolvedValue(null);

    const uc = makeUseCase(deps);

    const res = await uc.execute(userId, '2026-12', 0);

    expect(res.kpis.profitMarginPercentage).toBeNull();
    expect(res.budgetControl).toEqual({
      hasBudget: false,
      periodId: null,
      totalPlanned: 0,
      totalActual: 0,
      executionPercentage: 0,
      exceededCount: 0,
      warningCount: 0,
      items: [],
    });
  });

  it('unifies obligations from cards, loans, and commitments sorted by dueDate with deep links', async () => {
    const deps = makeDeps();
    deps.getCreditCardsUseCase.list.mockResolvedValue({
      cards: [
        {
          id: 'cc-1',
          name: 'Visa Itaú',
          status: 'ACTIVE',
          rateToBase: 7500,
          totalDebt: 100,
          activeStatement: {
            period: '2026-12',
            label: 'Dic 2026',
            dueDate: '2026-12-20',
            forecastPayable: 80,
          },
        },
      ],
    });
    deps.getLoansUseCase.list.mockResolvedValue({
      loans: [
        {
          id: 'loan-1',
          name: 'Préstamo Auto',
          status: 'ACTIVE',
          rateToBase: 1,
          totalInstallmentsCount: 12,
          installments: [
            {
              id: 'li-1',
              installmentNumber: 3,
              status: 'PENDING',
              pendingTotal: 500000,
              dueDate: '2026-12-18',
            },
            {
              id: 'li-far',
              installmentNumber: 4,
              status: 'PENDING',
              pendingTotal: 500000,
              dueDate: '2027-02-15',
            },
          ],
        },
      ],
    });
    deps.getCommitmentsUseCase.list.mockResolvedValue({
      commitments: [
        {
          id: 'com-1',
          description: 'Alquiler',
          contactName: 'Inmobiliaria',
          direction: 'OUTFLOW',
          status: 'OVERDUE',
          installments: [
            {
              id: 'ci-1',
              status: 'OVERDUE',
              pendingAmount: 2000000,
              dueDate: '2026-12-15',
            },
          ],
        },
        {
          id: 'com-2',
          description: 'Honorarios',
          contactName: 'Cliente ACME',
          direction: 'INFLOW',
          status: 'PENDING',
          installments: [
            {
              id: 'ci-2',
              status: 'PENDING',
              pendingAmount: 1500000,
              dueDate: '2026-12-25',
            },
          ],
        },
      ],
    });

    deps.dashboardQuery.findRecentTransactions.mockResolvedValue([
      {
        id: 'tx-exp',
        accountingDate: '2026-12-18',
        description: 'Supermercado',
        entries: [
          {
            id: 'e1',
            entryType: 'DEBIT',
            amountBase: 150000,
            account: { name: 'Alimentación', type: AccountType.EXPENSE },
          },
          {
            id: 'e2',
            entryType: 'CREDIT',
            amountBase: 150000,
            account: { name: 'Efectivo', type: AccountType.ASSET },
          },
        ],
      },
      {
        id: 'tx-trf',
        accountingDate: '2026-12-17',
        description: 'Retiro cajero',
        entries: [
          {
            id: 'e3',
            entryType: 'DEBIT',
            amountBase: 50000,
            account: { name: 'Efectivo', type: AccountType.ASSET },
          },
          {
            id: 'e4',
            entryType: 'CREDIT',
            amountBase: 50000,
            account: { name: 'Banco Itaú', type: AccountType.ASSET },
          },
        ],
      },
    ]);

    const uc = makeUseCase(deps);

    const res = await uc.execute(userId, '2026-12', 0);

    expect(res.upcomingObligations).toHaveLength(4);
    expect(res.upcomingObligations.map((o) => [o.source, o.status, o.href, o.amount])).toEqual([
      ['COMMITMENT', 'OVERDUE', '/commitments/com-1', 2000000],
      ['LOAN', 'DUE_TODAY', '/loans/loan-1', 500000],
      ['CREDIT_CARD', 'UPCOMING', '/credit-cards/cc-1', 600000],
      ['COMMITMENT', 'UPCOMING', '/commitments/com-2', 1500000],
    ]);
    expect(res.upcomingObligations[3].direction).toBe('RECEIVABLE');
    expect(res.recentTransactions.map((t) => [t.id, t.kind, t.amountBase])).toEqual([
      ['tx-exp', 'EXPENSE', 150000],
      ['tx-trf', 'TRANSFER', 50000],
    ]);
  });

  it('uses card.nextPaymentDue for upcoming obligations and omits card when nextPaymentDue is null', async () => {
    const deps = makeDeps();
    deps.getCreditCardsUseCase.list.mockResolvedValue({
      cards: [
        {
          id: 'cc-unpaid',
          name: 'Visa Cerrada',
          status: 'ACTIVE',
          rateToBase: 1,
          totalDebt: 1500000,
          activeStatement: {
            period: '2027-01',
            label: 'Enero 2027',
            dueDate: '2027-02-06',
            forecastPayable: 1500000,
          },
          nextPaymentDue: {
            period: '2026-12',
            label: 'Diciembre 2026',
            dueDate: '2027-01-05',
            amount: 1500000,
            amountBase: 1500000,
            paidAmount: 0,
            statementTotal: 1500000,
            minimumPayment: null,
            closingDate: '2026-12-18',
            derivedStatus: 'CLOSED',
            isOverdue: false,
          },
        },
        {
          id: 'cc-paid',
          name: 'Mastercard Al Día',
          status: 'ACTIVE',
          rateToBase: 1,
          totalDebt: 500000,
          activeStatement: {
            period: '2026-12',
            label: 'Diciembre 2026',
            dueDate: '2026-12-28',
            forecastPayable: 500000,
          },
          nextPaymentDue: null,
        },
      ],
    });

    const uc = makeUseCase(deps);
    const res = await uc.execute(userId, '2026-12', 0);

    expect(res.upcomingObligations).toHaveLength(1);
    expect(res.upcomingObligations[0]).toMatchObject({
      source: 'CREDIT_CARD',
      title: 'Visa Cerrada',
      subtitle: 'Diciembre 2026',
      dueDate: '2027-01-05',
      amount: 1500000,
    });
  });

  it('handles default args, invalid timezoneOffset, legacy categories fallback, empty budget, and subRowLabel tie-break sorting', async () => {
    const deps = makeDeps();
    deps.getBudgetControlUseCase.execute.mockResolvedValue({
      periodId: 'period-1',
      summary: { totalBudgeted: 500, totalExecuted: 450, overallConsumptionPercentage: 90 },
      sections: [],
      categories: [
        {
          accountType: AccountType.INCOME,
          items: [{ accountId: 'inc-1', accountName: 'Sueldo', budgeted: 1000, executed: 1000 }],
        },
        {
          accountType: AccountType.EXPENSE,
          items: [
            {
              accountId: 'exp-a',
              accountName: 'Servicios',
              subRowLabel: 'Luz',
              budgeted: 200,
              executed: 160,
              consumptionPercentage: 80,
              gaugeStatus: BudgetGaugeStatus.WARNING,
            },
            {
              accountId: 'exp-b',
              accountName: 'Servicios',
              subRowLabel: null,
              budgeted: 300,
              executed: 270,
              consumptionPercentage: 90,
              gaugeStatus: BudgetGaugeStatus.WARNING,
            },
          ],
        },
      ],
    });
    deps.cashFlowStatementForecastUseCase.execute.mockResolvedValue({
      months: [
        {
          periodName: 'Q4',
          isReal: false,
          isCurrent: false,
          initialCash: 0,
          totalEntradas: 0,
          totalSalidas: 0,
          netFlow: 0,
          finalCash: 0,
        },
      ],
    });

    const uc = makeUseCase(deps);
    const res = await uc.execute(userId);
    expect(res.period).toBe('2026-12');
    expect(res.cashFlowForecast[0].label).toBe('Q4');
    expect(res.budgetControl.items.map((i) => i.accountId)).toEqual(['exp-b', 'exp-a']);
    expect(res.budgetControl.items[1].accountName).toBe('Servicios · Luz');

    const resNaN = await uc.execute(userId, '2026-12', Number.NaN);
    expect(resNaN.period).toBe('2026-12');

    // Existing period with zero budget and no sections/categories -> hasBudget false
    deps.getBudgetControlUseCase.execute.mockResolvedValue({
      periodId: 'period-1',
      summary: null,
      sections: [],
      categories: [],
    });
    const resEmptyBudget = await uc.execute(userId, '2026-12', 0);
    expect(resEmptyBudget.budgetControl.hasBudget).toBe(false);
    expect(resEmptyBudget.budgetControl.periodId).toBe('period-1');
  });

  it('filters inactive/paid/far obligations and maps INCOME, refund EXPENSE, single-entry, and empty recent transactions', async () => {
    const deps = makeDeps();
    deps.getCreditCardsUseCase.list.mockResolvedValue({
      cards: [
        { id: 'cc-off', name: 'Inactiva', status: 'INACTIVE', totalDebt: 100 },
        {
          id: 'cc-far',
          name: 'Lejana',
          status: 'ACTIVE',
          totalDebt: 100,
          activeStatement: {
            period: '2027-03',
            label: '',
            dueDate: '2027-03-10',
            forecastPayable: 100,
          },
        },
        {
          id: 'cc-no-label',
          name: 'Sin Label',
          status: 'ACTIVE',
          totalDebt: 100,
          activeStatement: {
            period: '2026-12',
            label: '',
            dueDate: '2026-12-22',
            forecastPayable: 100,
          },
        },
      ],
    });
    deps.getLoansUseCase.list.mockResolvedValue({
      loans: [
        { id: 'l-paid', name: 'Saldado', status: 'PAID', installments: [] },
        {
          id: 'l-active',
          name: 'Activo',
          status: 'ACTIVE',
          totalInstallmentsCount: 2,
          installments: [{ id: 'i-paid', status: 'PAID', pendingTotal: 0, dueDate: '2026-12-20' }],
        },
      ],
    });
    deps.getCommitmentsUseCase.list.mockResolvedValue({
      commitments: [
        { id: 'c-paid', description: 'Pagado', status: 'PAID', installments: [] },
        {
          id: 'c-active',
          description: 'Mix',
          contactName: null,
          direction: 'OUTFLOW',
          status: 'PENDING',
          installments: [
            { id: 'ci-paid', status: 'PAID', pendingAmount: 0, dueDate: '2026-12-20' },
            { id: 'ci-far', status: 'PENDING', pendingAmount: 100, dueDate: '2027-05-01' },
            { id: 'ci-ok', status: 'PENDING', pendingAmount: 250, dueDate: '2026-12-21' },
          ],
        },
      ],
    });
    deps.dashboardQuery.findRecentTransactions.mockResolvedValue([
      {
        id: 'tx-inc',
        accountingDate: '2026-12-18',
        description: 'Ingreso',
        entries: [
          {
            id: 'e1',
            entryType: 'CREDIT',
            amountBase: 500,
            account: { name: 'Salario', type: AccountType.INCOME },
          },
          {
            id: 'e2',
            entryType: 'DEBIT',
            amountBase: 500,
            account: { name: 'Banco', type: AccountType.ASSET },
          },
        ],
      },
      {
        id: 'tx-inc-rev',
        accountingDate: '2026-12-17',
        description: 'Ajuste ingreso',
        entries: [
          {
            id: 'e3',
            entryType: 'DEBIT',
            amountBase: 75,
            account: { name: 'Salario', type: AccountType.INCOME },
          },
        ],
      },
      {
        id: 'tx-exp-ref',
        accountingDate: '2026-12-16',
        description: 'Devolución gasto',
        entries: [
          {
            id: 'e4',
            entryType: 'CREDIT',
            amountBase: 120,
            account: { name: 'Comida', type: AccountType.EXPENSE },
          },
        ],
      },
      {
        id: 'tx-empty',
        accountingDate: '2026-12-15',
        description: 'Vacía',
        entries: [],
      },
    ]);

    const uc = makeUseCase(deps);
    const res = await uc.execute(userId, '2026-12', 0);

    expect(res.upcomingObligations).toHaveLength(2);
    expect(res.upcomingObligations[0]).toMatchObject({
      source: 'COMMITMENT',
      subtitle: null,
      amount: 250,
    });
    expect(res.upcomingObligations[1]).toMatchObject({
      source: 'CREDIT_CARD',
      subtitle: '2026-12',
      amount: 100,
    });
    expect(
      res.recentTransactions.map((t) => [t.id, t.kind, t.amountBase, t.primaryAccountName]),
    ).toEqual([
      ['tx-inc', 'INCOME', 500, 'Salario'],
      ['tx-inc-rev', 'INCOME', 75, 'Salario'],
      ['tx-exp-ref', 'EXPENSE', 120, 'Comida'],
      ['tx-empty', 'TRANSFER', 0, 'Movimiento'],
    ]);
  });

  it('handles missing optional array payloads gracefully', async () => {
    const deps = makeDeps();
    deps.getAccountsSummaryUseCase.execute.mockResolvedValue({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
    });
    deps.netWorthEvolutionUseCase.execute.mockResolvedValue({
      change12Months: 0,
      changePercentage: 0,
    });
    deps.cashFlowStatementForecastUseCase.execute.mockResolvedValue({});
    deps.getCreditCardsUseCase.list.mockResolvedValue({});
    deps.getLoansUseCase.list.mockResolvedValue({});
    deps.getCommitmentsUseCase.list.mockResolvedValue({});
    deps.dashboardQuery.findRecentTransactions.mockResolvedValue(null);
    deps.dashboardQuery.findPeriodByUserAndName.mockResolvedValue(null);

    const uc = makeUseCase(deps);
    const res = await uc.execute(userId, '2026-12', 0);
    expect(res.kpis.availableCashAccounts).toEqual([]);
    expect(res.cashFlowForecast).toEqual([]);
    expect(res.upcomingObligations).toEqual([]);
    expect(res.recentTransactions).toEqual([]);
  });
});
