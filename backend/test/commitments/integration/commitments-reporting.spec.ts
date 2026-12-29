import { Test, TestingModule } from '@nestjs/testing';
import {
  BudgetMatrixSectionKey,
  CashFlowCommitmentSource,
  CashFlowDirection,
} from '@sistema-contable/shared';
import { GetBudgetControlUseCase } from '@/budgets/application/use-cases/get-budget-control.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { CommitmentCashFlowAdapter } from '@/commitments/application/adapters/commitment-cash-flow.adapter';
import { ScheduledCommitmentInstallment } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { BalanceSheetUseCase } from '@/reports/application/use-cases/balance-sheet.use-case';
import { CashFlowStatementForecastUseCase } from '@/reports/application/use-cases/cash-flow-statement.use-case';
import {
  ReportAccountRecord,
  ReportBudgetItemRecord,
  ReportPeriodBalanceWithAccountRecord,
  ReportPeriodRecord,
  ReportTransactionRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Spec 00 Integration (CashFlowAdapter, BudgetControl & BalanceSheet)', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const apAccountId = '33333333-3333-4333-8333-333333333333';
  const incomeCatId = '55555555-5555-4555-8555-555555555555';
  const expenseCatId = '66666666-6666-4666-8666-666666666666';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';

  const txManagerMock: TransactionManager = {
    runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
  } as unknown as TransactionManager;

  it('projects dated pending/overdue installments in CommitmentCashFlowAdapter and populates Budget committed', async () => {
    const scheduledRecords: ScheduledCommitmentInstallment[] = [
      {
        id: 'i-dated',
        commitmentId: 'c-1',
        installmentNumber: 1,
        dueDate: '2026-08-25',
        amount: 3000,
        settlements: [],
        commitmentDirection: 'OUTFLOW',
        commitmentDescription: 'Servicio Cloud',
        commitmentCategoryAccountId: expenseCatId,
        commitmentControlAccountId: apAccountId,
        commitmentContactId: contactId,
        commitmentContactName: 'Proveedor IT',
      },
      {
        id: 'i-nodate',
        commitmentId: 'c-2',
        installmentNumber: 1,
        dueDate: null,
        amount: 9999,
        settlements: [],
        commitmentDirection: 'OUTFLOW',
        commitmentDescription: 'Sin fecha',
        commitmentCategoryAccountId: expenseCatId,
        commitmentControlAccountId: apAccountId,
        commitmentContactId: contactId,
        commitmentContactName: 'Sin Fecha',
      },
    ];

    const commitmentRepoMock = {
      findScheduledInstallments: jest.fn().mockResolvedValue(scheduledRecords),
    } as unknown as CommitmentRepository;

    const adapterModule: TestingModule = await Test.createTestingModule({
      providers: [
        CommitmentCashFlowAdapter,
        {
          provide: CommitmentRepository,
          useValue: commitmentRepoMock,
        },
      ],
    }).compile();

    const adapter = adapterModule.get<CommitmentCashFlowAdapter>(CommitmentCashFlowAdapter);
    const scheduled = await adapter.getScheduledCashFlowItems(userId, '2026-08-01', '2026-08-31');

    expect(commitmentRepoMock.findScheduledInstallments).toHaveBeenCalledWith(
      userId,
      '2026-08-01',
      '2026-08-31',
    );
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({
      sourceId: 'i-dated',
      categoryAccountId: expenseCatId,
      amount: 3000,
      direction: 'OUTFLOW',
    });

    // Verify GetBudgetControlUseCase aggregates adapter committed amounts once per account/direction
    const budgetAnalyticsMock: Partial<jest.Mocked<BudgetAnalyticsQueryPort>> = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue({
        id: 'p-aug',
        userId,
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      }),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue([
        {
          id: expenseCatId,
          userId,
          name: 'Proveedor IT',
          type: 'EXPENSE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          isControlAccount: false,
          systemRole: null,
        },
      ]),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
    };

    const budgetRepoMock: Partial<jest.Mocked<BudgetRepository>> = {
      findByUserAndPeriodId: jest
        .fn()
        .mockResolvedValue(
          new BudgetEnvelope('b-aug', userId, 'p-aug', '2026-08', [
            new BudgetItem(
              'bi-1',
              'b-aug',
              expenseCatId,
              5000,
              null,
              null,
              CashFlowDirection.EGRESO_EFECTIVO,
            ),
          ]),
        ),
    };

    const budgetModule: TestingModule = await Test.createTestingModule({
      providers: [
        GetBudgetControlUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: BudgetRepository, useValue: budgetRepoMock },
        { provide: BudgetAnalyticsQueryPort, useValue: budgetAnalyticsMock },
        { provide: CommitmentCashFlowAdapter, useValue: adapter },
      ],
    }).compile();

    const budgetControl = budgetModule.get<GetBudgetControlUseCase>(GetBudgetControlUseCase);
    const controlResult = await budgetControl.execute(userId, 'p-aug');
    const lifeSec = controlResult.sections?.find(
      (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
    );
    const expenseItem = lifeSec?.items.find((i) => i.accountId === expenseCatId);
    expect(expenseItem?.committed).toBe(3000);
  });

  it('attaches contactBreakdown with hasNoDate flag on ACCOUNTS_RECEIVABLE in BalanceSheetUseCase', async () => {
    const reportsQueryMock: Partial<jest.Mocked<ReportsQueryPort>> = {
      findPeriodByIdOrName: jest.fn().mockResolvedValue({
        id: 'p-1',
        name: '2026-08',
        userId,
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      }),
      findUserAccounts: jest.fn().mockResolvedValue([
        {
          id: arAccountId,
          userId,
          name: 'Cuentas por Cobrar',
          type: 'ASSET',
          systemRole: 'ACCOUNTS_RECEIVABLE',
          parentId: null,
          status: 'ACTIVE',
          isCashOrBank: false,
          isControlAccount: true,
          controlType: null,
        },
      ]),
      findAccountPeriodBalances: jest.fn().mockResolvedValue([
        {
          accountId: arAccountId,
          periodId: 'p-1',
          openingBalance: 0,
          totalDebits: 1000,
          totalCredits: 0,
          closingBalance: 1000,
        },
      ]),
      findCommitmentsForBreakdown: jest.fn().mockResolvedValue([
        {
          contactId,
          contactName: 'Cliente Alfa',
          controlAccountId: arAccountId,
          initialAccountingDate: '2026-08-01',
          installments: [
            { amount: 800, dueDate: '2026-09-01', settlements: [] },
            { amount: 200, dueDate: null, settlements: [] },
          ],
        },
      ]),
    };

    const bsModule: TestingModule = await Test.createTestingModule({
      providers: [BalanceSheetUseCase, { provide: ReportsQueryPort, useValue: reportsQueryMock }],
    }).compile();

    const balanceSheetUseCase = bsModule.get<BalanceSheetUseCase>(BalanceSheetUseCase);
    const bs = (await balanceSheetUseCase.execute(userId, {
      mode: 'period',
      periodId: 'p-1',
    })) as any;

    expect(bs.assets[0].contactBreakdown).toEqual([
      {
        contactId,
        contactName: 'Cliente Alfa',
        amount: 1000,
        hasNoDate: true,
      },
    ]);
  });

  it('computes Spec 00 Rolling Forecast (non-cash exclusion, CATEGORY cash attribution, ACTUAL & PROYECTADO max)', async () => {
    const periods: ReportPeriodRecord[] = [
      {
        id: 'p-jul',
        userId,
        name: '2026-07',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        status: 'CLOSED',
      },
      {
        id: 'p-aug',
        userId,
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      },
      {
        id: 'p-sep',
        userId,
        name: '2026-09',
        startDate: '2026-09-01',
        endDate: '2026-09-30',
        status: 'PLANNING',
      },
    ];

    const accounts: ReportAccountRecord[] = [
      {
        id: cashAccountId,
        userId,
        name: 'Banco',
        type: 'ASSET',
        isCashOrBank: true,
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: expenseCatId,
        userId,
        name: 'Nube AWS',
        type: 'EXPENSE',
        isCashOrBank: false,
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: incomeCatId,
        userId,
        name: 'Honorarios',
        type: 'INCOME',
        isCashOrBank: false,
        parentId: null,
        status: 'ACTIVE',
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: apAccountId,
        userId,
        name: 'Cuentas por Pagar',
        type: 'LIABILITY',
        isCashOrBank: false,
        systemRole: 'ACCOUNTS_PAYABLE',
        parentId: null,
        status: 'ACTIVE',
        isControlAccount: true,
        controlType: null,
      },
      {
        id: arAccountId,
        userId,
        name: 'Cuentas por Cobrar',
        type: 'ASSET',
        isCashOrBank: false,
        systemRole: 'ACCOUNTS_RECEIVABLE',
        parentId: null,
        status: 'ACTIVE',
        isControlAccount: true,
        controlType: null,
      },
    ];

    const adapterMock: CashFlowCommitmentSource = {
      getScheduledCashFlowItems: jest.fn().mockResolvedValue([
        {
          dueDate: '2026-08-05',
          periodName: '2026-08',
          amount: 400,
          direction: 'OUTFLOW',
          categoryAccountId: expenseCatId,
          controlAccountId: apAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-aug-overdue',
          commitmentId: 'com-a',
          contactId,
          contactName: 'Proveedor Nube',
        },
        {
          dueDate: '2026-08-25',
          periodName: '2026-08',
          amount: 300,
          direction: 'OUTFLOW',
          categoryAccountId: expenseCatId,
          controlAccountId: apAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-aug-rem',
          commitmentId: 'com-b',
          contactId,
          contactName: 'Proveedor Nube',
        },
        {
          dueDate: '2026-08-22',
          periodName: '2026-08',
          amount: 600,
          direction: 'INFLOW',
          categoryAccountId: arAccountId,
          controlAccountId: arAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-aug-ar',
          commitmentId: 'com-c',
          contactId,
          contactName: 'Cliente Norte',
        },
        {
          dueDate: '2026-09-10',
          periodName: '2026-09',
          amount: 1500,
          direction: 'OUTFLOW',
          categoryAccountId: expenseCatId,
          controlAccountId: apAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-sep-out',
          commitmentId: 'com-d',
          contactId,
          contactName: 'Proveedor Nube',
        },
        {
          dueDate: '2026-09-10',
          periodName: '2026-09',
          amount: 800,
          direction: 'INFLOW',
          categoryAccountId: incomeCatId,
          controlAccountId: arAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-sep-in',
          commitmentId: 'com-e',
          contactId: 'contact-sur',
          contactName: 'Cliente Sur',
        },
      ]),
    };

    const reportsQueryMock: Partial<jest.Mocked<ReportsQueryPort>> = {
      findLatestClosedPeriod: jest.fn().mockResolvedValue(periods[0]),
      findPeriodByIdOrName: jest.fn(async (_uid: string, nameOrId: string) => {
        return periods.find((p) => p.name === nameOrId || p.id === nameOrId) ?? null;
      }),
      findPeriodByStartOrName: jest.fn(async (_uid: string, startDate: string, name: string) => {
        return periods.find((p) => p.startDate === startDate || p.name === name) ?? null;
      }),
      findUserAccounts: jest.fn().mockResolvedValue(accounts),
      findAccountPeriodBalancesWithAccounts: jest.fn(
        async (periodId: string): Promise<ReportPeriodBalanceWithAccountRecord[]> => {
          if (periodId === 'p-jul') {
            return [
              {
                accountId: cashAccountId,
                periodId: 'p-jul',
                openingBalance: 1000,
                totalDebits: 0,
                totalCredits: 0,
                closingBalance: 1000,
                account: { id: cashAccountId, name: 'Banco', type: 'ASSET', isCashOrBank: true },
              },
            ];
          }
          return [];
        },
      ),
      findTransactionsWithEntriesInRange: jest.fn(
        async (
          _uid: string,
          startDate: string,
          _endDate: string,
        ): Promise<ReportTransactionRecord[]> => {
          if (startDate.startsWith('2026-07')) {
            return [
              // Non-cash accrual must be excluded from EjecutadoEnCaja
              {
                id: 'tx-accrual-jul',
                accountingDate: '2026-07-05',
                entries: [
                  {
                    accountId: expenseCatId,
                    entryType: 'DEBIT',
                    amountBase: 500,
                    account: {
                      id: expenseCatId,
                      type: 'EXPENSE',
                      isCashOrBank: false,
                      controlType: null,
                    },
                  },
                  {
                    accountId: apAccountId,
                    entryType: 'CREDIT',
                    amountBase: 500,
                    account: {
                      id: apAccountId,
                      type: 'LIABILITY',
                      isCashOrBank: false,
                      controlType: null,
                    },
                  },
                ],
              },
              // CATEGORY settlement cash tx attributes back to expenseCatId (200)
              {
                id: 'tx-set-cat-jul',
                accountingDate: '2026-07-20',
                entries: [
                  {
                    accountId: apAccountId,
                    entryType: 'DEBIT',
                    amountBase: 200,
                    account: {
                      id: apAccountId,
                      type: 'LIABILITY',
                      isCashOrBank: false,
                      controlType: null,
                    },
                  },
                  {
                    accountId: cashAccountId,
                    entryType: 'CREDIT',
                    amountBase: 200,
                    account: {
                      id: cashAccountId,
                      type: 'ASSET',
                      isCashOrBank: true,
                      controlType: null,
                    },
                  },
                ],
              },
            ];
          }
          if (startDate.startsWith('2026-08')) {
            return [
              {
                id: 'tx-exp-aug',
                accountingDate: '2026-08-03',
                entries: [
                  {
                    accountId: expenseCatId,
                    entryType: 'DEBIT',
                    amountBase: 500,
                    account: {
                      id: expenseCatId,
                      type: 'EXPENSE',
                      isCashOrBank: false,
                      controlType: null,
                    },
                  },
                  {
                    accountId: cashAccountId,
                    entryType: 'CREDIT',
                    amountBase: 500,
                    account: {
                      id: cashAccountId,
                      type: 'ASSET',
                      isCashOrBank: true,
                      controlType: null,
                    },
                  },
                ],
              },
            ];
          }
          return [];
        },
      ),
      findSettlementCategoryMetaByTransactionIds: jest.fn(async (txIds: string[]) => {
        if (txIds.includes('tx-set-cat-jul')) {
          return [
            {
              transactionId: 'tx-set-cat-jul',
              categoryAccountId: expenseCatId,
              controlAccountId: apAccountId,
              direction: 'OUTFLOW',
            },
          ];
        }
        return [];
      }),
      findBudgetItemsForPeriod: jest.fn(
        async (_uid: string, periodId: string): Promise<ReportBudgetItemRecord[]> => {
          if (periodId === 'p-aug') {
            return [
              {
                accountId: expenseCatId,
                amount: 900,
                cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
                flowIntention: null,
                account: {
                  id: expenseCatId,
                  name: 'Nube AWS',
                  type: 'EXPENSE',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: incomeCatId,
                amount: 3000,
                cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
                flowIntention: null,
                account: {
                  id: incomeCatId,
                  name: 'Honorarios',
                  type: 'INCOME',
                  systemRole: null,
                  parentId: null,
                },
              },
            ];
          }
          if (periodId === 'p-sep') {
            return [
              {
                accountId: expenseCatId,
                amount: 1000,
                cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
                flowIntention: null,
                account: {
                  id: expenseCatId,
                  name: 'Nube AWS',
                  type: 'EXPENSE',
                  systemRole: null,
                  parentId: null,
                },
              },
              {
                accountId: incomeCatId,
                amount: 2000,
                cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
                flowIntention: null,
                account: {
                  id: incomeCatId,
                  name: 'Honorarios',
                  type: 'INCOME',
                  systemRole: null,
                  parentId: null,
                },
              },
            ];
          }
          return [];
        },
      ),
    };

    const forecastModule: TestingModule = await Test.createTestingModule({
      providers: [
        CashFlowStatementForecastUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: ReportsQueryPort, useValue: reportsQueryMock },
        { provide: CommitmentCashFlowAdapter, useValue: adapterMock },
      ],
    }).compile();

    const forecastUseCase = forecastModule.get<CashFlowStatementForecastUseCase>(
      CashFlowStatementForecastUseCase,
    );
    const res = await forecastUseCase.execute(userId, '2026-07', true, new Date('2026-08-15'), 3);

    expect(res.months.map((m: any) => m.periodStatus)).toEqual(['REAL', 'ACTUAL', 'PROYECTADO']);

    const expAcc = res.accounts.find((a: any) => a.accountId === expenseCatId)!;
    const incAcc = res.accounts.find((a: any) => a.accountId === incomeCatId)!;
    const arAcc = res.accounts.find((a: any) => a.accountId === arAccountId)!;
    const apAcc = res.accounts.find((a: any) => a.accountId === apAccountId)!;

    // REAL (Jul): accrual 500 ignored; settlement 200 appears under Cuentas por Pagar
    expect(apAcc.outflowValues['p-jul']).toBe(200);
    expect(res.months[0].initialCash).toBe(1000);
    expect(res.months[0].finalCash).toBe(800);

    // ACTUAL (Aug): Cuentas por Pagar absorbs 700 (400 + 300) from Nube AWS budget 900 -> remaining 200 vs exec 500 = 500; total = 500 + 700 = 1200
    expect(expAcc.outflowValues['p-aug']).toBe(500);
    expect(apAcc.outflowValues['p-aug']).toBe(700);
    expect(incAcc.inflowValues['p-aug']).toBe(3000);
    expect(arAcc.inflowValues['p-aug']).toBe(600);
    expect(arAcc.contactBreakdown).toEqual([
      {
        contactId: 'contact-sur',
        contactName: 'Cliente Sur',
        amount: 800,
        valuesByPeriod: { 'p-sep': 800 },
      },
      {
        contactId,
        contactName: 'Cliente Norte',
        amount: 600,
        valuesByPeriod: { 'p-aug': 600 },
      },
    ]);

    // PROYECTADO (Sep):
    // Nube AWS budget 1000 absorbed by 1500 AP commitment -> expAcc=0, apAcc=1500
    // Honorarios budget 2000 absorbed by 800 AR commitment -> incAcc=1200, arAcc=800 (total=2000, zero double counting)
    expect(expAcc.outflowValues['p-sep']).toBe(0);
    expect(apAcc.outflowValues['p-sep']).toBe(1500);
    expect(incAcc.inflowValues['p-sep']).toBe(1200);
    expect(arAcc.inflowValues['p-sep']).toBe(800);
    expect(apAcc.contactBreakdown).toEqual([
      {
        contactId,
        contactName: 'Proveedor Nube',
        amount: 2200,
        valuesByPeriod: { 'p-aug': 700, 'p-sep': 1500 },
      },
    ]);
  });

  it('skips DB queries on synthetic future periods (p-YYYY-MM) while projecting commitments cleanly', async () => {
    const reportsQueryMock: Partial<jest.Mocked<ReportsQueryPort>> = {
      findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
      findPeriodByIdOrName: jest.fn().mockResolvedValue(null),
      findPeriodByStartOrName: jest.fn().mockResolvedValue(null),
      findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
      findUserAccounts: jest.fn().mockResolvedValue([
        {
          id: arAccountId,
          userId,
          name: 'Cuentas por Cobrar',
          type: 'ASSET',
          isCashOrBank: false,
          systemRole: 'ACCOUNTS_RECEIVABLE',
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: true,
          controlType: null,
        },
      ]),
      findAccountPeriodBalancesWithAccounts: jest.fn(
        async (periodId: string): Promise<ReportPeriodBalanceWithAccountRecord[]> => {
          if (String(periodId).startsWith('p-')) {
            throw new Error(`Invalid UUID passed to balances query: ${periodId}`);
          }
          return [];
        },
      ),
      findBudgetItemsForPeriod: jest.fn(
        async (_uid: string, periodId: string): Promise<ReportBudgetItemRecord[]> => {
          if (String(periodId).startsWith('p-')) {
            throw new Error(`Invalid UUID passed to budget query: ${periodId}`);
          }
          return [];
        },
      ),
      findTransactionsWithEntriesInRange: jest.fn().mockResolvedValue([]),
    };

    const adapterMock: CashFlowCommitmentSource = {
      getScheduledCashFlowItems: jest.fn().mockResolvedValue([
        {
          dueDate: '2026-12-15',
          periodName: '2026-12',
          amount: 500000,
          direction: 'INFLOW',
          categoryAccountId: incomeCatId,
          controlAccountId: arAccountId,
          sourceType: 'COMMITMENT',
          sourceId: 'inst-dec',
          commitmentId: 'com-dec',
          contactId,
          contactName: 'Jessica Ciancio',
          label: 'Jessica Ciancio — Prestamo personal (Cuota 2)',
        },
      ]),
    };

    const forecastModule: TestingModule = await Test.createTestingModule({
      providers: [
        CashFlowStatementForecastUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: ReportsQueryPort, useValue: reportsQueryMock },
        { provide: CommitmentCashFlowAdapter, useValue: adapterMock },
      ],
    }).compile();

    const forecastUseCase = forecastModule.get<CashFlowStatementForecastUseCase>(
      CashFlowStatementForecastUseCase,
    );
    const res = await forecastUseCase.execute(userId, '2026-11', true, new Date('2026-11-15'), 2);
    expect(res.months).toHaveLength(2);
    const arAcc = res.accounts.find((a: any) => a.accountId === arAccountId)!;
    expect(arAcc.inflowValues['p-2026-12']).toBe(500000);
    expect(arAcc.contactBreakdown?.[0]?.contactName).toBe('Jessica Ciancio');
    expect(reportsQueryMock.findBudgetItemsForPeriod).not.toHaveBeenCalled();
    expect(reportsQueryMock.findAccountPeriodBalancesWithAccounts).not.toHaveBeenCalled();
  });
});
