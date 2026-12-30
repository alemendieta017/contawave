import { BudgetMatrixSectionKey, CashFlowDirection } from '@sistema-contable/shared';
import { GetBudgetControlUseCase } from '@/budgets/application/use-cases/get-budget-control.use-case';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { LoanCashFlowAdapter } from '@/loans/application/adapters/loan-cash-flow.adapter';
import { LoanInstallmentWithParent } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { CashFlowStatementForecastUseCase } from '@/reports/application/use-cases/cash-flow-statement.use-case';
import { IncomeStatementForecastUseCase } from '@/reports/application/use-cases/income-statement-forecast.use-case';
import {
  ReportAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_USD_ID = '33333333-3333-4333-8333-333333333333';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_INSURANCE_ID = '77777777-7777-4777-8777-777777777777';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COL_SEG_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('Spec 00 Integration (LoanCashFlowAdapter -> CashFlow, BudgetControl & IncomeStatement)', () => {
  const createLoanAdapterWithSampleInstallments = () => {
    const sampleInstallments: LoanInstallmentWithParent[] = [
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-12-10',
        principalAmount: 1000, // USD
        chargesJson: { [COL_INT_ID]: 100, [COL_SEG_ID]: 20 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: null,
            allocatedPrincipal: 400, // pendingPrincipal = 600 USD
            allocatedChargesJson: { [COL_INT_ID]: 100 }, // pendingInterest = 0, pendingSeg = 20 USD
            extraChargesJson: [],
            principalAdjustmentsJson: [],
            paidAt: '2026-12-01',
          },
        ],
        loan: {
          id: LOAN_ID,
          userId: USER_ID,
          name: 'Préstamo Auto Itaú',
          currencyId: CUR_USD_ID,
          currency: {
            id: CUR_USD_ID,
            code: 'USD',
            symbol: 'u$s',
            decimalPlaces: 2,
            rateToBase: 7000,
          },
          initialPrincipal: 1000,
          annualRate: 12,
          openingDate: '2026-11-01',
          startInstallmentNumber: 1,
          totalInstallmentsCount: 1,
          liabilityAccountId: ACC_LIABILITY_ID,
          defaultPaymentAccountId: null,
          initialTransactionId: TX_INIT_ID,
          status: 'ACTIVE',
          chargeColumns: [
            {
              id: COL_INT_ID,
              loanId: LOAN_ID,
              name: 'Interés',
              expenseAccountId: ACC_INTEREST_ID,
              isActive: true,
              sortOrder: 0,
            },
            {
              id: COL_SEG_ID,
              loanId: LOAN_ID,
              name: 'Seguros',
              expenseAccountId: ACC_INSURANCE_ID,
              isActive: true,
              sortOrder: 1,
            },
          ],
          installments: [],
          createdAt: new Date(),
        },
      },
    ];

    return new LoanCashFlowAdapter(
      {
        findActiveCashFlowInstallments: jest.fn().mockResolvedValue(sampleInstallments),
      } as unknown as LoanRepository,
      {
        getRateMapForUser: jest.fn().mockResolvedValue(new Map([[CUR_USD_ID, 7000]])),
      } as unknown as UserCurrencyService,
    );
  };

  it('feeds CashFlowStatementForecastUseCase, GetBudgetControlUseCase, and IncomeStatementForecastUseCase', async () => {
    const adapter = createLoanAdapterWithSampleInstallments();
    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const periodDec: ReportPeriodRecord & BudgetPeriodSummary = {
      id: 'p-dec',
      userId: USER_ID,
      name: '2026-12',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'PLANNING',
    };

    const reportAccounts: ReportAccountRecord[] = [
      {
        id: ACC_BANK_ID,
        userId: USER_ID,
        name: 'Banco Itaú',
        parentId: null,
        type: 'ASSET',
        isCashOrBank: true,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
        status: 'ACTIVE',
      },
      {
        id: ACC_LIABILITY_ID,
        userId: USER_ID,
        name: 'Préstamo Auto Itaú',
        parentId: null,
        type: 'LIABILITY',
        isCashOrBank: false,
        systemRole: null,
        isControlAccount: true,
        controlType: 'LOAN',
        status: 'ACTIVE',
      },
      {
        id: ACC_INSURANCE_ID,
        userId: USER_ID,
        name: 'Seguros',
        parentId: null,
        type: 'EXPENSE',
        isCashOrBank: false,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
        status: 'ACTIVE',
      },
    ];

    const reportsQuery = {
      findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
      findPeriodByIdOrName: jest.fn().mockResolvedValue(periodDec),
      findPeriodByStartOrName: jest.fn().mockResolvedValue(periodDec),
      findUserAccounts: jest.fn().mockResolvedValue(reportAccounts),
      findAccountPeriodBalancesWithAccounts: jest.fn().mockResolvedValue([]),
      findLatestCashClosingBalancesBeforeDate: jest.fn().mockResolvedValue([]),
      findTransactionsWithEntriesInRange: jest.fn().mockResolvedValue([]),
      findBudgetItemsForPeriod: jest.fn().mockResolvedValue([]),
    } as unknown as ReportsQueryPort;

    // 1. CashFlowStatementForecastUseCase
    const cfUseCase = new CashFlowStatementForecastUseCase(
      txManager,
      reportsQuery,
      undefined,
      adapter,
    );
    const cashFlow = await cfUseCase.execute(USER_ID, '2026-12', true, new Date(2026, 10, 15), 1);
    const cfMonth = cashFlow.months.find((m) => m.periodName === '2026-12');
    expect(cfMonth?.egresosOperativos).toBe(140000);
    expect(cfMonth?.salidasActivoPasivo).toBe(4200000);
    expect(cfMonth?.totalSalidas).toBe(4340000);
    expect(
      cashFlow.accounts.find((a) => a.accountId === ACC_INSURANCE_ID)?.outflowValues['p-dec'],
    ).toBe(140000);
    expect(
      cashFlow.accounts.find((a) => a.accountId === ACC_LIABILITY_ID)?.outflowValues['p-dec'],
    ).toBe(4200000);

    // 2. GetBudgetControlUseCase (Egresos quadrant committed = 140,000; control account excluded)
    const budgetInsuranceAccount: BudgetAccountSummary = {
      id: ACC_INSURANCE_ID,
      userId: USER_ID,
      name: 'Seguros',
      type: 'EXPENSE',
      parentId: null,
      status: 'ACTIVE',
      isCashOrBank: false,
      isControlAccount: false,
      systemRole: null,
    };

    const budgetRepository = {
      findByUserAndPeriodId: jest
        .fn()
        .mockResolvedValue(
          new BudgetEnvelope('budget-1', USER_ID, 'p-dec', '2026-12', [
            new BudgetItem(
              'bi-1',
              'budget-1',
              ACC_INSURANCE_ID,
              200000,
              null,
              null,
              CashFlowDirection.EGRESO_EFECTIVO,
              null,
            ),
          ]),
        ),
    } as unknown as BudgetRepository;

    const budgetAnalyticsQuery = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(periodDec),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue([budgetInsuranceAccount]),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
    } as unknown as BudgetAnalyticsQueryPort;

    const budgetUseCase = new GetBudgetControlUseCase(
      txManager,
      budgetRepository,
      budgetAnalyticsQuery,
      undefined,
      adapter,
    );
    const budget = await budgetUseCase.execute(USER_ID, 'p-dec');
    const expenseSection = budget.sections?.find(
      (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
    );
    const insLine = expenseSection?.items.find((i) => i.accountId === ACC_INSURANCE_ID);
    expect(insLine?.committed).toBe(140000);
    expect(insLine?.available).toBe(60000);

    // 3. IncomeStatementForecastUseCase (charges flow to expense lines, liability capital does NOT hit P&L)
    const isUseCase = new IncomeStatementForecastUseCase(txManager, reportsQuery, adapter);
    const isForecast = await isUseCase.execute(USER_ID, '2026-12', true, new Date(2026, 10, 15), 1);
    const isMonth = isForecast.months.find((m) => m.periodName === '2026-12');
    expect(isMonth?.expense).toBe(140000);
  });
});
