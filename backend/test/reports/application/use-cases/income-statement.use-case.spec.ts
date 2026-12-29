import { IncomeStatementUseCase } from '@/reports/application/use-cases/income-statement.use-case';
import {
  ReportAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('IncomeStatementUseCase', () => {
  let useCase: IncomeStatementUseCase;
  let reportsQueryMock: jest.Mocked<
    Pick<
      ReportsQueryPort,
      | 'findPeriodByIdOrName'
      | 'findUserAccounts'
      | 'findAccountPeriodBalances'
      | 'findBudgetItemsForPeriod'
    >
  >;

  const period: ReportPeriodRecord = {
    id: 'p-1',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  const accounts: ReportAccountRecord[] = [
    {
      id: 'inc-1',
      userId: 'user-1',
      name: 'Salario',
      parentId: null,
      type: 'INCOME',
      status: 'ACTIVE',
      isCashOrBank: false,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    },
    {
      id: 'inc-inactive-zero',
      userId: 'user-1',
      name: 'Bono Viejo',
      parentId: null,
      type: 'INCOME',
      status: 'INACTIVE',
      isCashOrBank: false,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    },
    {
      id: 'exp-1',
      userId: 'user-1',
      name: 'Comida',
      parentId: null,
      type: 'EXPENSE',
      status: 'ACTIVE',
      isCashOrBank: false,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    },
    {
      id: 'exp-inactive-nonzero',
      userId: 'user-1',
      name: 'Alquiler Anterior',
      parentId: null,
      type: 'EXPENSE',
      status: 'INACTIVE',
      isCashOrBank: false,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    },
  ];

  beforeEach(() => {
    reportsQueryMock = {
      findPeriodByIdOrName: jest.fn(),
      findUserAccounts: jest.fn(),
      findAccountPeriodBalances: jest.fn(),
      findBudgetItemsForPeriod: jest.fn(),
    };

    useCase = new IncomeStatementUseCase(reportsQueryMock as unknown as ReportsQueryPort);
  });

  it('throws EntityNotFoundException when period is not found', async () => {
    reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'p-missing')).rejects.toThrow(EntityNotFoundException);
  });

  it('computes real income (credits - debits), expenses (debits - credits), omits inactive zero accounts, and sorts alphabetically', async () => {
    reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(period);
    reportsQueryMock.findUserAccounts.mockResolvedValue(accounts);
    reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
      {
        accountId: 'inc-1',
        periodId: 'p-1',
        openingBalance: 0,
        totalDebits: 200,
        totalCredits: 5200,
        closingBalance: 5000,
      },
      {
        accountId: 'exp-1',
        periodId: 'p-1',
        openingBalance: 0,
        totalDebits: 1500,
        totalCredits: 300,
        closingBalance: 1200,
      },
      {
        accountId: 'exp-inactive-nonzero',
        periodId: 'p-1',
        openingBalance: 0,
        totalDebits: 800,
        totalCredits: 0,
        closingBalance: 800,
      },
    ]);

    const result = await useCase.execute('user-1', 'p-1', 'real');

    expect(reportsQueryMock.findUserAccounts).toHaveBeenCalledWith('user-1', ['INCOME', 'EXPENSE']);
    expect(result).toEqual({
      period: '2026-06',
      mode: 'real',
      income: [{ accountId: 'inc-1', name: 'Salario', amount: 5000 }],
      expenses: [
        { accountId: 'exp-inactive-nonzero', name: 'Alquiler Anterior', amount: 800 },
        { accountId: 'exp-1', name: 'Comida', amount: 1200 },
      ],
      totalIncome: 5000,
      totalExpenses: 2000,
      netProfit: 3000,
    });
  });

  it('aggregates multiple budget sub-rows per account in projected mode', async () => {
    reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(period);
    reportsQueryMock.findUserAccounts.mockResolvedValue(accounts);
    reportsQueryMock.findBudgetItemsForPeriod.mockResolvedValue([
      {
        accountId: 'inc-1',
        amount: 4000,
        cashFlowDirection: null,
        flowIntention: null,
        account: {
          id: 'inc-1',
          name: 'Salario',
          type: 'INCOME',
          systemRole: null,
          parentId: null,
        },
      },
      {
        accountId: 'inc-1',
        amount: 1000,
        cashFlowDirection: null,
        flowIntention: null,
        account: {
          id: 'inc-1',
          name: 'Salario',
          type: 'INCOME',
          systemRole: null,
          parentId: null,
        },
      },
      {
        accountId: 'exp-1',
        amount: 1750.25,
        cashFlowDirection: null,
        flowIntention: null,
        account: {
          id: 'exp-1',
          name: 'Comida',
          type: 'EXPENSE',
          systemRole: null,
          parentId: null,
        },
      },
    ]);

    const result = await useCase.execute('user-1', 'p-1', 'projected');

    expect(result).toEqual({
      period: '2026-06',
      mode: 'projected',
      income: [{ accountId: 'inc-1', name: 'Salario', amount: 5000 }],
      expenses: [{ accountId: 'exp-1', name: 'Comida', amount: 1750.25 }],
      totalIncome: 5000,
      totalExpenses: 1750.25,
      netProfit: 3249.75,
    });
  });
});
