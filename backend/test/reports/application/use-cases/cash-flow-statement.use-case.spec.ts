import { Test, TestingModule } from '@nestjs/testing';
import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import { CommitmentCashFlowAdapter } from '@/commitments/application/adapters/commitment-cash-flow.adapter';
import { CreditCardCashFlowAdapter } from '@/credit-cards/application/adapters/credit-card-cash-flow.adapter';
import { LoanCashFlowAdapter } from '@/loans/application/adapters/loan-cash-flow.adapter';
import { CashFlowStatementForecastUseCase } from '@/reports/application/use-cases/cash-flow-statement.use-case';
import {
  ReportAccountRecord,
  ReportPeriodBalanceWithAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('CashFlowStatementForecastUseCase (US4)', () => {
  let useCase: CashFlowStatementForecastUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;
  let txManagerMock: { runInTransaction: jest.Mock };
  let ccAdapterMock: { getScheduledCashFlowItems: jest.Mock };

  beforeEach(async () => {
    txManagerMock = {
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

    ccAdapterMock = {
      getScheduledCashFlowItems: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CashFlowStatementForecastUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
        {
          provide: CreditCardCashFlowAdapter,
          useValue: ccAdapterMock,
        },
      ],
    }).compile();

    useCase = module.get<CashFlowStatementForecastUseCase>(CashFlowStatementForecastUseCase);
  });

  it('should calculate initialCash, netFlow, and finalCash from AccountPeriodBalanceEntity for liquid accounts', async () => {
    const mockPeriod: ReportPeriodRecord = {
      id: 'p-1',
      userId: 'user-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'CLOSED',
    };

    const mockAccounts: ReportAccountRecord[] = [
      {
        id: 'cash-1',
        name: 'Efectivo',
        type: 'ASSET',
        isCashOrBank: true,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'exp-1',
        name: 'Comida',
        type: 'EXPENSE',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
    ];

    const mockBalances: ReportPeriodBalanceWithAccountRecord[] = [
      {
        accountId: 'cash-1',
        periodId: 'p-1',
        openingBalance: 1000,
        totalDebits: 500,
        totalCredits: 100,
        closingBalance: 1400,
        account: {
          id: 'cash-1',
          name: 'Efectivo',
          type: 'ASSET',
          isCashOrBank: true,
        },
      },
      {
        accountId: 'exp-1',
        periodId: 'p-1',
        openingBalance: 0,
        totalDebits: 100,
        totalCredits: 0,
        closingBalance: 100,
        account: {
          id: 'exp-1',
          name: 'Comida',
          type: 'EXPENSE',
          isCashOrBank: false,
        },
      },
    ];

    reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue(
      Array.from({ length: 12 }, (_, idx) => {
        const m = String(idx + 1).padStart(2, '0');
        return idx === 0
          ? mockPeriod
          : {
              id: `p-${idx + 1}`,
              userId: 'user-1',
              name: `2026-${m}`,
              startDate: `2026-${m}-01`,
              endDate: `2026-${m}-28`,
              status: 'PLANNING' as const,
            };
      }),
    );
    reportsQueryMock.findUserAccounts.mockResolvedValue(mockAccounts);
    reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockImplementation(
      async (periodId: string, onlyCashOrBank?: boolean) => {
        if (periodId !== 'p-1') return [];
        return onlyCashOrBank ? [mockBalances[0]] : mockBalances;
      },
    );

    const result = await useCase.execute('user-1', '2026-01', false, new Date('2026-06-01'));

    expect(result.months).toHaveLength(12);
    const month = result.months[0];
    expect(month.initialCash).toBe(1000);
    // debits (500) - credits (100) = 400 net cash flow
    expect(month.netFlow).toBe(400);
    expect(month.finalCash).toBe(1400);
    expect(month.egresosOperativos).toBe(100);
  });

  it('should support startPeriod as YYYY-MM without fiscalYearId and compute 12 rolling months', async () => {
    const mockPeriods: ReportPeriodRecord[] = [];
    for (let i = 1; i <= 12; i++) {
      const monthStr = String(i).padStart(2, '0');
      mockPeriods.push({
        id: `p-${i}`,
        userId: 'user-1',
        name: `2026-${monthStr}`,
        startDate: `2026-${monthStr}-01`,
        endDate: `2026-${monthStr}-28`,
        status: i <= 6 ? 'CLOSED' : 'OPEN',
      });
    }

    const mockCashAccount: ReportAccountRecord = {
      id: 'cash-1',
      name: 'Banco',
      type: 'ASSET',
      isCashOrBank: true,
      userId: 'user-1',
      parentId: null,
      status: 'ACTIVE',
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    };

    reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriods[0]);
    reportsQueryMock.findPeriodByStartOrName.mockImplementation(
      async (_userId: string, pStart: string, pName: string) =>
        mockPeriods.find((p) => p.startDate === pStart || p.name === pName) ?? null,
    );
    reportsQueryMock.findUserAccounts.mockResolvedValue([mockCashAccount]);
    reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockResolvedValue([
      {
        accountId: 'cash-1',
        periodId: 'p-1',
        openingBalance: 5000,
        totalDebits: 2000,
        totalCredits: 1000,
        closingBalance: 6000,
        account: {
          id: 'cash-1',
          name: 'Banco',
          type: 'ASSET',
          isCashOrBank: true,
        },
      },
    ]);

    const result = await useCase.execute('user-1', '2026-01', true, new Date('2026-06-15'));

    expect(result.months).toHaveLength(12);
    expect(result.months[0].initialCash).toBe(5000);
    expect(result.months[0].netFlow).toBe(1000); // 2000 debits - 1000 credits
    expect(result.months[0].finalCash).toBe(6000);
  });

  it('should categorize asset movements as investing and liability movements as financing in Real Cash Flow', async () => {
    const mockPeriod: ReportPeriodRecord = {
      id: 'p-1',
      userId: 'user-1',
      name: '2026-05',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
      status: 'CLOSED',
    };

    const mockAccounts: ReportAccountRecord[] = [
      {
        id: 'cash-1',
        name: 'Banco',
        type: 'ASSET',
        isCashOrBank: true,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'inv-1',
        name: 'Acciones',
        type: 'ASSET',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'debt-1',
        name: 'Préstamo',
        type: 'LIABILITY',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
    ];

    const mockBalances: ReportPeriodBalanceWithAccountRecord[] = [
      {
        accountId: 'cash-1',
        periodId: 'p-1',
        openingBalance: 10000,
        totalDebits: 1000,
        totalCredits: 3000,
        closingBalance: 8000,
        account: {
          id: 'cash-1',
          name: 'Banco',
          type: 'ASSET',
          isCashOrBank: true,
        },
      },
      {
        accountId: 'inv-1',
        periodId: 'p-1',
        openingBalance: 5000,
        totalDebits: 2000, // bought 2000 in shares (outflow/investment)
        totalCredits: 0,
        closingBalance: 7000,
        account: {
          id: 'inv-1',
          name: 'Acciones',
          type: 'ASSET',
          isCashOrBank: false,
        },
      },
      {
        accountId: 'debt-1',
        periodId: 'p-1',
        openingBalance: 8000,
        totalDebits: 1000, // repaid 1000 debt (outflow/financing)
        totalCredits: 0,
        closingBalance: 7000,
        account: {
          id: 'debt-1',
          name: 'Préstamo',
          type: 'LIABILITY',
          isCashOrBank: false,
        },
      },
    ];

    reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([mockPeriod]);
    reportsQueryMock.findUserAccounts.mockResolvedValue(mockAccounts);
    reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockImplementation(
      async (periodId: string, onlyCashOrBank?: boolean) => {
        if (periodId !== 'p-1') return [];
        return onlyCashOrBank ? [mockBalances[0]] : mockBalances;
      },
    );

    const result = await useCase.execute('user-1', '2026-05', false, new Date('2026-06-01'));
    expect(result.months).toHaveLength(12);
    const mayMonth = result.months.find((m) => m.periodName === '2026-05')!;
    expect(mayMonth.initialCash).toBe(0);
    expect(mayMonth.salidasActivoPasivo).toBe(3000); // 2000 inv + 1000 debt
  });

  it('absorbs Q2 budget on credit card purchase (and reverts on refund) in ACTUAL without inflating netFlow, plus emits Q4 scheduled items', async () => {
    const octPeriod: ReportPeriodRecord = {
      id: 'p-oct',
      userId: 'user-1',
      name: '2026-10',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      status: 'OPEN',
    };

    const mockAccounts: ReportAccountRecord[] = [
      {
        id: 'cash-1',
        name: 'Banco',
        type: 'ASSET',
        isCashOrBank: true,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'exp-food',
        name: 'Alimentación',
        type: 'EXPENSE',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'cc-liab',
        name: 'Visa Itaú',
        type: 'LIABILITY',
        isCashOrBank: false,
        isControlAccount: true,
        controlType: 'CREDIT_CARD',
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
      },
    ];

    const octTxs = [
      // Purchase 450,000 on card (touchesCash = false)
      {
        id: 'tx-purchase',
        accountingDate: '2026-10-12',
        entries: [
          {
            accountId: 'exp-food',
            entryType: 'DEBIT' as const,
            amountBase: 450000,
            account: {
              id: 'exp-food',
              type: 'EXPENSE' as const,
              isCashOrBank: false,
              controlType: null,
            },
          },
          {
            accountId: 'cc-liab',
            entryType: 'CREDIT' as const,
            amountBase: 450000,
            account: {
              id: 'cc-liab',
              type: 'LIABILITY' as const,
              isCashOrBank: false,
              controlType: 'CREDIT_CARD' as const,
            },
          },
        ],
      },
      // Refund 90,000 on card (touchesCash = false)
      {
        id: 'tx-refund',
        accountingDate: '2026-10-15',
        entries: [
          {
            accountId: 'cc-liab',
            entryType: 'DEBIT' as const,
            amountBase: 90000,
            account: {
              id: 'cc-liab',
              type: 'LIABILITY' as const,
              isCashOrBank: false,
              controlType: 'CREDIT_CARD' as const,
            },
          },
          {
            accountId: 'exp-food',
            entryType: 'CREDIT' as const,
            amountBase: 90000,
            account: {
              id: 'exp-food',
              type: 'EXPENSE' as const,
              isCashOrBank: false,
              controlType: null,
            },
          },
        ],
      },
    ];

    ccAdapterMock.getScheduledCashFlowItems.mockResolvedValue([
      {
        dueDate: '2026-11-10',
        periodName: '2026-11',
        amount: 360000,
        direction: 'OUTFLOW',
        categoryAccountId: 'cc-liab',
        controlAccountId: 'cc-liab',
        sourceType: 'CREDIT_CARD',
        sourceId: 'card-1:2026-11:outflow',
        label: 'Visa Itaú · Pago estimado (2026-11)',
      },
    ]);

    reportsQueryMock.findAllPeriodsOrdered.mockResolvedValue([octPeriod]);
    reportsQueryMock.findPeriodByStartOrName.mockImplementation(
      async (_userId: string, pStart: string, pName: string) =>
        pStart === octPeriod.startDate || pName === octPeriod.name ? octPeriod : null,
    );
    reportsQueryMock.findUserAccounts.mockResolvedValue(mockAccounts);
    reportsQueryMock.findTransactionsWithEntriesInRange.mockImplementation(
      async (_userId: string, startDate: string, endDate: string) =>
        startDate === '2026-10-01' && endDate === '2026-10-31' ? octTxs : [],
    );
    reportsQueryMock.findBudgetItemsForPeriod.mockImplementation(
      async (_userId: string, periodId: string) =>
        periodId === 'p-oct'
          ? [
              {
                accountId: 'exp-food',
                amount: 2000000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'exp-food',
                  name: 'Alimentación',
                  type: 'EXPENSE',
                  systemRole: null,
                  parentId: null,
                },
              },
            ]
          : [],
    );

    const result = await useCase.execute('user-1', undefined, true, new Date('2026-10-20'));
    const octMonth = result.months[0];
    const novMonth = result.months[1];
    // Oct Q2 remaining budget = 2,000,000 - (450,000 - 90,000) = 1,640,000; cash netFlow untouched (0 real cash)!
    expect(octMonth.egresosOperativos).toBe(1640000);
    expect(octMonth.netFlow).toBe(-1640000);
    // Nov PROYECTADO has exact OUTFLOW = 360,000 in Pasivo (Salidas de Activo/Pasivo)!
    expect(novMonth.salidasActivoPasivo).toBe(360000);
    // Combined cash outflow across Oct + Nov = 2,000,000 exact!
    expect(octMonth.egresosOperativos + novMonth.salidasActivoPasivo).toBe(2000000);
  });

  describe('CashFlowDirection Net Calculations (US4)', () => {
    const baseAccounts: ReportAccountRecord[] = [
      {
        id: 'acc-cash',
        name: 'Caja General',
        type: 'ASSET',
        isCashOrBank: true,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-inc',
        name: 'Ventas',
        type: 'INCOME',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-exp',
        name: 'Alquiler',
        type: 'EXPENSE',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-liab-cc',
        name: 'Tarjeta de Crédito Corporativa',
        type: 'LIABILITY',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-ast-inv',
        name: 'Fondo Mutuo Inversión',
        type: 'ASSET',
        isCashOrBank: false,
        userId: 'user-1',
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
    ];

    const janPeriod: ReportPeriodRecord = {
      id: 'p-jan',
      userId: 'user-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'OPEN',
    };

    const febPeriod: ReportPeriodRecord = {
      id: 'p-feb',
      userId: 'user-1',
      name: '2026-02',
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      status: 'OPEN',
    };

    it('should correctly process INGRESO_EFECTIVO flow direction for Liability items (+ Cash)', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(janPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([janPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue(baseAccounts);
      reportsQueryMock.findBudgetItemsForPeriod.mockResolvedValue([
        {
          accountId: 'acc-liab-cc',
          amount: 50000,
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
      ]);

      const currentDate = new Date('2025-12-01');
      const result = await useCase.execute('user-1', 'fy-2026', false, currentDate);

      expect(result.months).toHaveLength(12);
      const month = result.months[0];
      expect(month.entradasActivoPasivo).toBe(50000);
      expect(month.salidasActivoPasivo).toBe(0);
      expect(month.totalEntradas).toBe(50000);
      expect(month.netFlow).toBe(50000);
    });

    it('should correctly process EGRESO_EFECTIVO flow direction for Liability items (- Cash)', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(janPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([janPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue(baseAccounts);
      reportsQueryMock.findBudgetItemsForPeriod.mockResolvedValue([
        {
          accountId: 'acc-liab-cc',
          amount: 20000,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
      ]);

      const currentDate = new Date('2025-12-01');
      const result = await useCase.execute('user-1', 'fy-2026', false, currentDate);

      expect(result.months).toHaveLength(12);
      const month = result.months[0];
      expect(month.entradasActivoPasivo).toBe(0);
      expect(month.salidasActivoPasivo).toBe(20000);
      expect(month.totalSalidas).toBe(20000);
      expect(month.netFlow).toBe(-20000);
    });

    it('should calculate net cash flow incorporating dynamic sub-rows under the same account', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(janPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([janPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue(baseAccounts);
      reportsQueryMock.findBudgetItemsForPeriod.mockResolvedValue([
        {
          accountId: 'acc-inc',
          amount: 100000,
          cashFlowDirection: null,
          flowIntention: null,
          account: {
            id: 'acc-inc',
            name: 'Ventas',
            type: 'INCOME',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-exp',
          amount: 30000,
          cashFlowDirection: null,
          flowIntention: null,
          account: {
            id: 'acc-exp',
            name: 'Alquiler',
            type: 'EXPENSE',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-liab-cc',
          amount: 50000,
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-liab-cc',
          amount: 20000,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
      ]);

      const currentDate = new Date('2025-12-01');
      const result = await useCase.execute('user-1', 'fy-2026', false, currentDate);

      expect(result.months).toHaveLength(12);
      const month = result.months[0];
      expect(month.ingresosOperativos).toBe(100000);
      expect(month.egresosOperativos).toBe(30000);
      expect(month.entradasActivoPasivo).toBe(50000);
      expect(month.salidasActivoPasivo).toBe(20000);
      expect(month.totalEntradas).toBe(150000);
      expect(month.totalSalidas).toBe(50000);
      expect(month.netFlow).toBe(100000);
    });

    it('should correctly process all 4 executive blocks simultaneously with Asset and Liability dual flows', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(janPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([janPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue(baseAccounts);
      reportsQueryMock.findBudgetItemsForPeriod.mockResolvedValue([
        {
          accountId: 'acc-inc',
          amount: 200000,
          cashFlowDirection: null,
          flowIntention: null,
          account: {
            id: 'acc-inc',
            name: 'Ventas',
            type: 'INCOME',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-exp',
          amount: 80000,
          cashFlowDirection: null,
          flowIntention: null,
          account: {
            id: 'acc-exp',
            name: 'Alquiler',
            type: 'EXPENSE',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-ast-inv',
          amount: 30000,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-ast-inv',
            name: 'Fondo Mutuo Inversión',
            type: 'ASSET',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-ast-inv',
          amount: 10000,
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-ast-inv',
            name: 'Fondo Mutuo Inversión',
            type: 'ASSET',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-liab-cc',
          amount: 15000,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
        {
          accountId: 'acc-liab-cc',
          amount: 50000,
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          flowIntention: null,
          account: {
            id: 'acc-liab-cc',
            name: 'Tarjeta de Crédito Corporativa',
            type: 'LIABILITY',
            systemRole: null,
            parentId: null,
          },
        },
      ]);

      const currentDate = new Date('2025-12-01');
      const result = await useCase.execute('user-1', 'fy-2026', false, currentDate);

      expect(result.months).toHaveLength(12);
      const month = result.months[0];
      expect(month.ingresosOperativos).toBe(200000);
      expect(month.egresosOperativos).toBe(80000);
      expect(month.entradasActivoPasivo).toBe(60000);
      expect(month.salidasActivoPasivo).toBe(45000);
      expect(month.totalEntradas).toBe(260000);
      expect(month.totalSalidas).toBe(125000);
      expect(month.netFlow).toBe(135000);
    });

    it('should correctly calculate multi-period net flows and cumulative cash flow progression', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(janPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([janPeriod, febPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue(baseAccounts);
      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockResolvedValue([
        {
          accountId: 'acc-cash',
          periodId: 'p-jan',
          openingBalance: 10000,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 10000,
          account: {
            id: 'acc-cash',
            name: 'Caja General',
            type: 'ASSET',
            isCashOrBank: true,
          },
        },
      ]);

      reportsQueryMock.findBudgetItemsForPeriod.mockImplementation(
        async (_userId: string, periodId: string) => {
          if (periodId === 'p-jan') {
            return [
              {
                accountId: 'acc-inc',
                amount: 100000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-inc',
                  name: 'Ventas',
                  type: 'INCOME',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: 'acc-exp',
                amount: 60000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-exp',
                  name: 'Alquiler',
                  type: 'EXPENSE',
                  systemRole: null,
                  parentId: null,
                },
              },
            ];
          }
          if (periodId === 'p-feb') {
            return [
              {
                accountId: 'acc-inc',
                amount: 120000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-inc',
                  name: 'Ventas',
                  type: 'INCOME',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: 'acc-exp',
                amount: 70000,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-exp',
                  name: 'Alquiler',
                  type: 'EXPENSE',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: 'acc-ast-inv',
                amount: 20000,
                cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
                flowIntention: null,
                account: {
                  id: 'acc-ast-inv',
                  name: 'Fondo Mutuo Inversión',
                  type: 'ASSET',
                  systemRole: null,
                  parentId: null,
                },
              },
            ];
          }
          return [];
        },
      );

      const currentDate = new Date('2025-12-01');
      const result = await useCase.execute('user-1', 'fy-2026', false, currentDate);

      expect(result.months).toHaveLength(12);

      // Month 1 (Jan)
      const m1 = result.months[0];
      expect(m1.initialCash).toBe(10000);
      expect(m1.totalEntradas).toBe(100000);
      expect(m1.totalSalidas).toBe(60000);
      expect(m1.netFlow).toBe(40000);
      expect(m1.finalCash).toBe(50000);

      // Month 2 (Feb)
      const m2 = result.months[1];
      expect(m2.initialCash).toBe(50000);
      expect(m2.totalEntradas).toBe(120000);
      expect(m2.totalSalidas).toBe(90000);
      expect(m2.netFlow).toBe(30000);
      expect(m2.finalCash).toBe(80000);
    });
  });

  describe('CashFlowStatementForecastUseCase Forecast & Rolling Cases', () => {
    it('should throw EntityNotFoundException if fiscal year is not found', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);

      await expect(useCase.execute('user-123', 'fy-uuid')).rejects.toThrow(EntityNotFoundException);
    });

    it('should calculate monthly real and projected cash flows correctly', async () => {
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
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue(periods);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'acc-cash',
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
          id: 'acc-ast',
          userId: 'user-123',
          name: 'Ahorro Bolsa',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'acc-liab',
          userId: 'user-123',
          name: 'Deuda Vehículo',
          type: 'LIABILITY',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);

      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockImplementation(
        async (periodId: string, onlyCashOrBank?: boolean) => {
          if (periodId === 'p-jan') {
            const list: ReportPeriodBalanceWithAccountRecord[] = [
              {
                accountId: 'acc-cash',
                periodId: 'p-jan',
                openingBalance: 5000,
                totalDebits: 8000,
                totalCredits: 2000,
                closingBalance: 11000,
                account: { id: 'acc-cash', isCashOrBank: true, name: 'Caja', type: 'ASSET' },
              },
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
                totalDebits: 4000,
                totalCredits: 0,
                closingBalance: 4000,
                account: { id: 'acc-exp', type: 'EXPENSE', name: 'Alquiler', isCashOrBank: false },
              },
            ];
            return onlyCashOrBank ? [list[0]] : list;
          }
          if (periodId === 'p-feb') {
            const list: ReportPeriodBalanceWithAccountRecord[] = [
              {
                accountId: 'acc-cash',
                periodId: 'p-feb',
                openingBalance: 11000,
                totalDebits: 9000,
                totalCredits: 4000,
                closingBalance: 16000,
                account: { id: 'acc-cash', isCashOrBank: true, name: 'Caja', type: 'ASSET' },
              },
              {
                accountId: 'acc-inc',
                periodId: 'p-feb',
                openingBalance: 0,
                totalDebits: 0,
                totalCredits: 10000,
                closingBalance: 10000,
                account: { id: 'acc-inc', type: 'INCOME', name: 'Salario', isCashOrBank: false },
              },
              {
                accountId: 'acc-exp',
                periodId: 'p-feb',
                openingBalance: 0,
                totalDebits: 5000,
                totalCredits: 0,
                closingBalance: 5000,
                account: { id: 'acc-exp', type: 'EXPENSE', name: 'Alquiler', isCashOrBank: false },
              },
            ];
            return onlyCashOrBank ? [list[0]] : list;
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
                amount: 4000,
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
                accountId: 'acc-ast',
                amount: -1500,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-ast',
                  type: 'ASSET',
                  name: 'Ahorro Bolsa',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: 'acc-liab',
                amount: -500,
                cashFlowDirection: null,
                flowIntention: null,
                account: {
                  id: 'acc-liab',
                  type: 'LIABILITY',
                  name: 'Deuda Vehículo',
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
      const result = await useCase.execute('user-123', 'fy-uuid', false, currentDate);

      expect(result.fiscalYearName).toBe('Año Calendario 2026');
      expect(result.months).toHaveLength(12);
      expect(result.accounts).toBeDefined();
      expect(result.accounts.length).toBeGreaterThan(0);

      // Jan: Real
      expect(result.months[0]).toEqual({
        periodId: 'p-jan',
        periodName: '2026-01',
        status: 'CLOSED',
        initialCash: 5000,
        ingresosOperativos: 10000,
        entradasActivoPasivo: 0,
        totalEntradas: 10000,
        egresosOperativos: 4000,
        salidasActivoPasivo: 0,
        totalSalidas: 4000,
        netFlow: 6000,
        finalCash: 11000,
        isReal: true,
        isCurrent: false,
        periodStatus: 'REAL',
      });

      // Feb: Actual (mes en curso: 2026-02-01 <= 2026-02-15 <= 2026-02-28)
      expect(result.months[1]).toEqual({
        periodId: 'p-feb',
        periodName: '2026-02',
        status: 'OPEN',
        initialCash: 11000,
        ingresosOperativos: 10000,
        entradasActivoPasivo: 0,
        totalEntradas: 10000,
        egresosOperativos: 5000,
        salidasActivoPasivo: 0,
        totalSalidas: 5000,
        netFlow: 5000,
        finalCash: 16000,
        isReal: false,
        isCurrent: true,
        periodStatus: 'ACTUAL',
      });

      // Mar: Projected
      expect(result.months[2]).toEqual({
        periodId: 'p-mar',
        periodName: '2026-03',
        status: 'OPEN',
        initialCash: 16000,
        ingresosOperativos: 15000,
        entradasActivoPasivo: 0,
        totalEntradas: 15000,
        egresosOperativos: 4000,
        salidasActivoPasivo: 2000,
        totalSalidas: 6000,
        netFlow: 9000,
        finalCash: 25000,
        isReal: false,
        isCurrent: false,
        periodStatus: 'PROYECTADO',
      });
    });

    it('should support rolling 12-month forecast and pre-open next fiscal year when periods are missing', async () => {
      const userId = 'user-123';
      const fiscalYearId = 'fy-uuid';

      const lastClosedPeriod: ReportPeriodRecord = {
        id: 'p-may',
        userId,
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'CLOSED',
      };

      reportsQueryMock.findLatestClosedPeriod.mockResolvedValue(lastClosedPeriod);
      reportsQueryMock.findPeriodByStartOrName.mockImplementation(
        async (_userId: string, _start: string, pName: string) => {
          if (pName.startsWith('2026')) {
            return {
              id: pName === '2026-05' ? 'p-may' : `p-${pName.substring(5)}`,
              userId,
              name: pName,
              startDate: `${pName}-01`,
              endDate: `${pName}-28`,
              status: pName === '2026-05' ? 'CLOSED' : 'OPEN',
            };
          }
          return null;
        },
      );

      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'acc-cash',
          userId,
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
          accountId: 'acc-cash',
          periodId: 'p-may',
          openingBalance: 10000,
          totalDebits: 2000,
          totalCredits: 1000,
          closingBalance: 11000,
          account: { id: 'acc-cash', name: 'Caja', type: 'ASSET', isCashOrBank: true },
        },
      ]);

      const currentDate = new Date('2026-06-15');
      const result = await useCase.execute(userId, fiscalYearId, true, currentDate);

      expect(result.fiscalYearName).toBe('Rolling 12M (2026-05)');
      expect(result.months).toHaveLength(12);
      expect(result.months[0].periodName).toBe('2026-05');
      expect(result.months[11].periodName).toBe('2027-04');

      expect(result.months[0].initialCash).toBe(10000);
      expect(result.months[0].finalCash).toBe(11000);
      expect(result.months[1].initialCash).toBe(11000);
    });

    it('should handle custom non-YYYY-MM period names (e.g., "Periodo 01/2026") without NaN parsing errors', async () => {
      const userId = 'user-123';
      const fiscalYearId = 'fy-uuid';

      const customNamedClosedPeriod: ReportPeriodRecord = {
        id: 'p-custom',
        userId,
        name: 'Periodo 01/2026',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        status: 'CLOSED',
      };

      reportsQueryMock.findLatestClosedPeriod.mockResolvedValue(customNamedClosedPeriod);
      reportsQueryMock.findPeriodByStartOrName.mockImplementation(
        async (_userId: string, _start: string, pName: string) => ({
          id: `p-${pName}`,
          userId,
          name: pName === '2026-01' ? 'Periodo 01/2026' : pName,
          startDate: `${pName}-01`,
          endDate: `${pName}-28`,
          status: 'OPEN',
        }),
      );

      const currentDate = new Date('2026-01-15');
      const result = await useCase.execute(userId, fiscalYearId, true, currentDate);

      expect(result.months).toHaveLength(12);
      expect(result.months[0].periodName).toBe('Periodo 01/2026');
      expect(result.months[11].periodName).toBe('2026-12');
    });

    it('builds AR/AP contact breakdowns, handles flowIntention rules, cash tx netting, settlement absorption, excluded card structural txs, and nested parent visibility', async () => {
      const commitmentAdapter = {
        getScheduledCashFlowItems: jest.fn().mockResolvedValue([
          {
            dueDate: '2026-06-15',
            periodName: '2026-06',
            amount: 300,
            direction: 'INFLOW',
            categoryAccountId: 'inc-sales',
            controlAccountId: 'ar-ctrl',
            sourceType: 'COMMITMENT',
            sourceId: 'c1',
            contactId: 'ct-1',
            contactName: '',
            label: 'Cobro A',
          },
          {
            dueDate: '2026-06-20',
            periodName: '2026-06',
            amount: 200,
            direction: 'INFLOW',
            categoryAccountId: 'inc-sales',
            controlAccountId: 'ar-ctrl',
            sourceType: 'COMMITMENT',
            sourceId: 'c2',
            contactId: 'ct-1',
            contactName: 'Cliente Uno',
            label: 'Cobro B',
          },
          {
            dueDate: '2026-06-25',
            periodName: '2026-06',
            amount: 700,
            direction: 'OUTFLOW',
            categoryAccountId: 'exp-parent-child',
            controlAccountId: 'ap-ctrl',
            sourceType: 'COMMITMENT',
            sourceId: 'c3',
            contactId: 'ct-2',
            contactName: 'Proveedor Dos',
            label: 'Pago A',
          },
          // Skipped: missing contactId
          {
            dueDate: '2026-06-25',
            periodName: '2026-06',
            amount: 100,
            direction: 'OUTFLOW',
            categoryAccountId: 'exp-parent-child',
            controlAccountId: 'ap-ctrl',
            sourceType: 'COMMITMENT',
            sourceId: 'c4',
            label: 'Sin contacto',
          },
          // Skipped: outside periods
          {
            dueDate: '2027-12-01',
            periodName: '2027-12',
            amount: 50,
            direction: 'OUTFLOW',
            categoryAccountId: 'exp-parent-child',
            controlAccountId: 'ap-ctrl',
            sourceType: 'COMMITMENT',
            sourceId: 'c5',
            contactId: 'ct-3',
            contactName: 'Lejano',
            label: 'Lejano',
          },
        ]),
      };
      const loanAdapter = {
        getScheduledCashFlowItems: jest.fn().mockResolvedValue([]),
      };
      const fullUseCase = new CashFlowStatementForecastUseCase(
        txManagerMock as never,
        reportsQueryMock,
        commitmentAdapter as unknown as CommitmentCashFlowAdapter,
        loanAdapter as unknown as LoanCashFlowAdapter,
        ccAdapterMock as unknown as CreditCardCashFlowAdapter,
      );

      const mayPeriod: ReportPeriodRecord = {
        id: 'p-may',
        userId: 'user-1',
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'CLOSED',
      };
      const junPeriod: ReportPeriodRecord = {
        id: 'p-jun',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      };
      const julPeriod: ReportPeriodRecord = {
        id: 'p-jul',
        userId: 'user-1',
        name: '2026-07',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mayPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([mayPeriod, junPeriod, julPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'cash-1',
          userId: 'user-1',
          name: 'Caja',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: true,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'ar-ctrl',
          userId: 'user-1',
          name: 'Cuentas por Cobrar',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: 'ACCOUNTS_RECEIVABLE',
          isControlAccount: true,
          controlType: 'RECEIVABLE',
        },
        {
          id: 'ap-ctrl',
          userId: 'user-1',
          name: 'Cuentas por Pagar',
          type: 'LIABILITY',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: 'ACCOUNTS_PAYABLE',
          isControlAccount: true,
          controlType: 'PAYABLE',
        },
        {
          id: 'eq-cap',
          userId: 'user-1',
          name: 'Capital',
          type: 'EQUITY',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: 'CAPITAL',
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'inc-sales',
          userId: 'user-1',
          name: 'Ventas',
          type: 'INCOME',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'exp-parent',
          userId: 'user-1',
          name: 'Gastos Padre',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'exp-parent-child',
          userId: 'user-1',
          name: 'Gasto Hijo',
          type: 'EXPENSE',
          parentId: 'exp-parent',
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'cc-liab',
          userId: 'user-1',
          name: 'Visa',
          type: 'LIABILITY',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: true,
          controlType: 'CREDIT_CARD',
        },
        {
          id: 'ast-inv',
          userId: 'user-1',
          name: 'Inversiones',
          type: 'ASSET',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);

      reportsQueryMock.findSettlementCategoryMetaByTransactionIds.mockResolvedValue([
        {
          transactionId: 'tx-settle-in',
          categoryAccountId: 'inc-sales',
          controlAccountId: 'ar-ctrl',
          direction: 'INFLOW',
        },
        {
          transactionId: 'tx-settle-out',
          categoryAccountId: 'exp-parent-child',
          controlAccountId: 'ap-ctrl',
          direction: 'OUTFLOW',
        },
      ]);
      reportsQueryMock.findExcludedCardStructuralTxIds.mockResolvedValue(
        new Set(['tx-card-excluded']),
      );

      reportsQueryMock.findTransactionsWithEntriesInRange.mockImplementation(
        async (_uid, startDate) => {
          if (startDate === '2026-05-01') {
            return [
              // Income net negative (refund > sale) + Equity counterpart skipped + unknown account skipped
              {
                id: 'tx-may-1',
                accountingDate: '2026-05-05',
                entries: [
                  { accountId: 'cash-1', entryType: 'CREDIT', amountBase: 100 },
                  { accountId: 'inc-sales', entryType: 'DEBIT', amountBase: 100 },
                  { accountId: 'eq-cap', entryType: 'CREDIT', amountBase: 50 },
                  { accountId: 'unknown-acc', entryType: 'DEBIT', amountBase: 50 },
                ],
              },
              // Expense net negative (credit refund) + cash debit
              {
                id: 'tx-may-2',
                accountingDate: '2026-05-10',
                entries: [
                  { accountId: 'cash-1', entryType: 'DEBIT', amountBase: 40 },
                  { accountId: 'exp-parent-child', entryType: 'CREDIT', amountBase: 40 },
                ],
              },
              // Asset inflow via cash
              {
                id: 'tx-may-3',
                accountingDate: '2026-05-12',
                entries: [
                  { accountId: 'cash-1', entryType: 'DEBIT', amountBase: 60 },
                  { accountId: 'ast-inv', entryType: 'CREDIT', amountBase: 60 },
                ],
              },
            ];
          }
          if (startDate === '2026-06-01') {
            return [
              {
                id: 'tx-settle-in',
                accountingDate: '2026-06-05',
                entries: [
                  { accountId: 'cash-1', entryType: 'DEBIT', amountBase: 500 },
                  { accountId: 'ar-ctrl', entryType: 'CREDIT', amountBase: 500 },
                ],
              },
              {
                id: 'tx-settle-out',
                accountingDate: '2026-06-06',
                entries: [
                  { accountId: 'ap-ctrl', entryType: 'DEBIT', amountBase: 300 },
                  { accountId: 'cash-1', entryType: 'CREDIT', amountBase: 300 },
                ],
              },
              // Non-cash non-card tx (skipped)
              {
                id: 'tx-non-cash-plain',
                accountingDate: '2026-06-07',
                entries: [
                  { accountId: 'exp-parent-child', entryType: 'DEBIT', amountBase: 20 },
                  { accountId: 'ap-ctrl', entryType: 'CREDIT', amountBase: 20 },
                ],
              },
              // Non-cash card structural excluded tx (skipped absorption)
              {
                id: 'tx-card-excluded',
                accountingDate: '2026-06-08',
                entries: [
                  { accountId: 'exp-parent-child', entryType: 'DEBIT', amountBase: 999 },
                  { accountId: 'cc-liab', entryType: 'CREDIT', amountBase: 999 },
                ],
              },
            ];
          }
          return [];
        },
      );

      reportsQueryMock.findBudgetItemsForPeriod.mockImplementation(async (_uid, pid) => {
        if (pid === 'p-jul') {
          return [
            {
              accountId: 'inc-sales',
              amount: 100,
              cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
              flowIntention: null,
              account: {
                id: 'inc-sales',
                name: 'Ventas',
                type: 'INCOME',
                systemRole: null,
                parentId: null,
              },
            },
            {
              accountId: 'exp-parent-child',
              amount: 50,
              cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
              flowIntention: null,
              account: {
                id: 'exp-parent-child',
                name: 'Gasto Hijo',
                type: 'EXPENSE',
                systemRole: null,
                parentId: 'exp-parent',
              },
            },
            {
              accountId: 'ast-inv',
              amount: 200,
              cashFlowDirection: null,
              flowIntention: FlowIntention.INVEST,
              account: {
                id: 'ast-inv',
                name: 'Inversiones',
                type: 'ASSET',
                systemRole: null,
                parentId: null,
              },
            },
            {
              accountId: 'ast-inv',
              amount: 80,
              cashFlowDirection: null,
              flowIntention: FlowIntention.DIVEST,
              account: {
                id: 'ast-inv',
                name: 'Inversiones',
                type: 'ASSET',
                systemRole: null,
                parentId: null,
              },
            },
            {
              accountId: 'ap-ctrl',
              amount: 150,
              cashFlowDirection: null,
              flowIntention: FlowIntention.PAY,
              account: {
                id: 'ap-ctrl',
                name: 'CxP',
                type: 'LIABILITY',
                systemRole: 'ACCOUNTS_PAYABLE',
                parentId: null,
              },
            },
            {
              accountId: 'ap-ctrl',
              amount: 90,
              cashFlowDirection: null,
              flowIntention: FlowIntention.RECEIVE,
              account: {
                id: 'ap-ctrl',
                name: 'CxP',
                type: 'LIABILITY',
                systemRole: 'ACCOUNTS_PAYABLE',
                parentId: null,
              },
            },
            {
              accountId: 'other-unknown',
              amount: 25,
              cashFlowDirection: null,
              flowIntention: null,
              account: {
                id: 'other-unknown',
                name: 'Otro',
                type: 'OTHER' as never,
                systemRole: null,
                parentId: null,
              },
            },
          ];
        }
        return [];
      });

      const result = await fullUseCase.execute('user-1', 'fy-2026', false, new Date('2026-06-15'));

      expect(result.months).toHaveLength(12);
      const mayMonth = result.months.find((m) => m.periodName === '2026-05')!;
      // May uses realCashNetFlow (transaction cash path: -100 + 40 + 60 = 0)
      expect(mayMonth.netFlow).toBe(0);
      expect(mayMonth.periodStatus).toBe('REAL');

      // AR breakdown combines ct-1's two items (300 + 200 = 500)
      const arAcc = result.accounts.find((a) => a.accountId === 'ar-ctrl')!;
      expect(arAcc.contactBreakdown?.[0].amount).toBe(500);
      expect(arAcc.contactBreakdown?.[0].contactName).toBe('Contacto');

      // Parent account kept visible because child has activity
      expect(result.accounts.some((a) => a.accountId === 'exp-parent')).toBe(true);
    });

    it('covers balance-row fallback for negative INCOME, negative EXPENSE, positive LIABILITY, null balance account, and zero optional adapters', async () => {
      const bareUseCase = new CashFlowStatementForecastUseCase(
        txManagerMock as never,
        reportsQueryMock,
      );

      const mayPeriod: ReportPeriodRecord = {
        id: 'p-may',
        userId: 'user-1',
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'CLOSED',
      };
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mayPeriod);
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([mayPeriod]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        {
          id: 'inc-1',
          userId: 'user-1',
          name: 'Ventas',
          type: 'INCOME',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'exp-1',
          userId: 'user-1',
          name: 'Gasto',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
        {
          id: 'liab-1',
          userId: 'user-1',
          name: 'Préstamo',
          type: 'LIABILITY',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);
      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockResolvedValue([
        {
          accountId: 'inc-1',
          periodId: 'p-may',
          openingBalance: 0,
          totalDebits: 100,
          totalCredits: 40,
          closingBalance: -60,
          account: { id: 'inc-1', name: 'Ventas', type: 'INCOME', isCashOrBank: false },
        },
        {
          accountId: 'exp-1',
          periodId: 'p-may',
          openingBalance: 0,
          totalDebits: 20,
          totalCredits: 70,
          closingBalance: -50,
          account: { id: 'exp-1', name: 'Gasto', type: 'EXPENSE', isCashOrBank: false },
        },
        {
          accountId: 'liab-1',
          periodId: 'p-may',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 300,
          closingBalance: 300,
          account: { id: 'liab-1', name: 'Préstamo', type: 'LIABILITY', isCashOrBank: false },
        },
        {
          accountId: 'null-acc',
          periodId: 'p-may',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 0,
          account: null as never,
        },
      ]);

      const res = await bareUseCase.execute('user-1', 'fy-2026', false, new Date('2026-06-15'));
      const mayRes = res.months.find((m) => m.periodName === '2026-05')!;
      expect(mayRes.egresosOperativos).toBe(60);
      expect(mayRes.ingresosOperativos).toBe(50);
      expect(mayRes.entradasActivoPasivo).toBe(300);
    });
  });

  describe('future periods opening cash carry-forward (SCO-61)', () => {
    const bankAccount: ReportAccountRecord = {
      id: 'acc-bank',
      userId: 'user-1',
      name: 'Banco',
      parentId: null,
      type: 'ASSET',
      status: 'ACTIVE',
      isCashOrBank: true,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    };
    const cashAccount: ReportAccountRecord = {
      id: 'acc-cash',
      userId: 'user-1',
      name: 'Efectivo',
      parentId: null,
      type: 'ASSET',
      status: 'ACTIVE',
      isCashOrBank: true,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    };
    const nonLiquidAsset: ReportAccountRecord = {
      id: 'acc-stocks',
      userId: 'user-1',
      name: 'Acciones',
      parentId: null,
      type: 'ASSET',
      status: 'ACTIVE',
      isCashOrBank: false,
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    };

    it('AC-01/AC-08: carries forward latest closing cash in read-only annual 2030 without calling ensureMonthlyPeriods', async () => {
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([bankAccount, nonLiquidAsset]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-bank', closingBalance: 5000000 },
      ]);

      const result = await useCase.execute('user-1', '2030', false, new Date('2026-12-30'), 12);

      expect(reportsQueryMock.ensureMonthlyPeriods).not.toHaveBeenCalled();
      expect(reportsQueryMock.findAccountPeriodBalancesWithAccounts).not.toHaveBeenCalled();
      expect(reportsQueryMock.findLatestCashClosingBalancesBeforeDate).toHaveBeenCalledWith(
        'user-1',
        '2030-01-01',
        ['acc-bank'],
      );
      expect(result.months).toHaveLength(12);
      expect(result.months[0].initialCash).toBe(5000000);
      for (let i = 1; i < result.months.length; i++) {
        expect(result.months[i].initialCash).toBe(result.months[i - 1].finalCash);
        expect(result.months[i].finalCash).toBe(
          result.months[i].initialCash + result.months[i].netFlow,
        );
      }
    });

    it('AC-02: excludes non-liquid accounts and respects an explicit zero closing balance', async () => {
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        bankAccount,
        cashAccount,
        nonLiquidAsset,
      ]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-bank', closingBalance: 3000000 },
        { accountId: 'acc-cash', closingBalance: 0 },
        { accountId: 'acc-stocks', closingBalance: 10000000 },
      ]);

      const result = await useCase.execute('user-1', '2030', false, new Date('2026-12-30'), 12);

      expect(result.months[0].initialCash).toBe(3000000);
    });

    it('AC-03: chains scheduled outflow in 2030-03 into subsequent months', async () => {
      const commitmentAdapter = {
        getScheduledCashFlowItems: jest.fn().mockResolvedValue([
          {
            sourceType: 'COMMITMENT',
            sourceId: 'c-1',
            dueDate: '2030-03-15',
            direction: 'OUTFLOW',
            amount: 1000000,
            categoryAccountId: 'acc-exp',
            controlAccountId: null,
          },
        ]),
      };
      const scopedUseCase = new CashFlowStatementForecastUseCase(
        txManagerMock as never,
        reportsQueryMock,
        commitmentAdapter as never,
      );
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        bankAccount,
        {
          id: 'acc-exp',
          userId: 'user-1',
          name: 'Cuota',
          parentId: null,
          type: 'EXPENSE',
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: false,
          controlType: null,
        },
      ]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-bank', closingBalance: 5000000 },
      ]);

      const result = await scopedUseCase.execute(
        'user-1',
        '2030-01',
        false,
        new Date('2026-12-30'),
        12,
      );

      expect(result.months[0].initialCash).toBe(5000000);
      expect(result.months[1].initialCash).toBe(5000000);
      expect(result.months[2].periodName).toBe('2030-03');
      expect(result.months[2].initialCash).toBe(5000000);
      expect(result.months[2].netFlow).toBe(-1000000);
      expect(result.months[2].finalCash).toBe(4000000);
      for (let i = 3; i < 12; i++) {
        expect(result.months[i].initialCash).toBe(4000000);
      }
    });

    it('AC-04: carries forward latest closing cash in rolling synthetic mode', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);
      reportsQueryMock.findPeriodByStartOrName.mockResolvedValue(null);
      reportsQueryMock.findUserAccounts.mockResolvedValue([bankAccount]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-bank', closingBalance: 5000000 },
      ]);

      const result = await useCase.execute('user-1', '2030-01', true, new Date('2026-12-30'), 4);

      expect(result.months).toHaveLength(4);
      expect(result.months[0].initialCash).toBe(5000000);
      expect(reportsQueryMock.findLatestCashClosingBalancesBeforeDate).toHaveBeenCalledWith(
        'user-1',
        '2030-01-01',
        ['acc-bank'],
      );
    });

    it('AC-05: preserves explicit openingBalance (including 0) and falls back only for missing liquid accounts', async () => {
      const planningJan2030: ReportPeriodRecord = {
        id: 'p-2030-01',
        userId: 'user-1',
        name: '2030-01',
        startDate: '2030-01-01',
        endDate: '2030-01-31',
        status: 'PLANNING',
      };
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([planningJan2030]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([bankAccount, cashAccount]);
      reportsQueryMock.findAccountPeriodBalancesWithAccounts.mockResolvedValue([
        {
          accountId: 'acc-bank',
          periodId: 'p-2030-01',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 0,
          account: { id: 'acc-bank', name: 'Banco', type: 'ASSET', isCashOrBank: true },
        },
      ]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-cash', closingBalance: 750000 },
        { accountId: 'acc-bank', closingBalance: 9999999 },
      ]);

      const result = await useCase.execute('user-1', '2030', false, new Date('2026-12-30'), 12);

      expect(reportsQueryMock.findLatestCashClosingBalancesBeforeDate).toHaveBeenCalledWith(
        'user-1',
        '2030-01-01',
        ['acc-cash'],
      );
      expect(result.months[0].initialCash).toBe(750000);
    });

    it('AC-06/AC-07: preserves negative overdraft balances and returns 0 when no liquid accounts or prior snapshots exist', async () => {
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([bankAccount]);
      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([
        { accountId: 'acc-bank', closingBalance: -500000 },
      ]);

      const negResult = await useCase.execute('user-1', '2030', false, new Date('2026-12-30'), 12);
      expect(negResult.months[0].initialCash).toBe(-500000);

      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockResolvedValue([]);
      const emptyResult = await useCase.execute(
        'user-2',
        '2024',
        false,
        new Date('2026-12-30'),
        12,
      );
      expect(emptyResult.months[0].initialCash).toBe(0);
      expect(reportsQueryMock.findLatestCashClosingBalancesBeforeDate).toHaveBeenLastCalledWith(
        'user-2',
        '2024-01-01',
        ['acc-bank'],
      );

      reportsQueryMock.findLatestCashClosingBalancesBeforeDate.mockClear();
      reportsQueryMock.findUserAccounts.mockResolvedValue([nonLiquidAsset]);
      const noLiquidResult = await useCase.execute(
        'user-2',
        '2030',
        false,
        new Date('2026-12-30'),
        12,
      );
      expect(noLiquidResult.months[0].initialCash).toBe(0);
      expect(reportsQueryMock.findLatestCashClosingBalancesBeforeDate).not.toHaveBeenCalled();
    });
  });
});
