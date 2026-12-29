import {
  ReportAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { ReconstructBalancesUseCase } from '@/reports/application/use-cases/reconstruct-balances.use-case';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('ReconstructBalancesUseCase', () => {
  let useCase: ReconstructBalancesUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let reportsQueryMock: jest.Mocked<
    Pick<
      ReportsQueryPort,
      | 'deleteAllAccountPeriodBalancesForUser'
      | 'findAllPeriodsOrdered'
      | 'findUserAccounts'
      | 'findAllTransactionsWithEntriesOrdered'
      | 'saveReconstructedBalances'
    >
  >;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    reportsQueryMock = {
      deleteAllAccountPeriodBalancesForUser: jest.fn().mockResolvedValue(undefined),
      findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
      findUserAccounts: jest.fn().mockResolvedValue([]),
      findAllTransactionsWithEntriesOrdered: jest.fn().mockResolvedValue([]),
      saveReconstructedBalances: jest.fn().mockResolvedValue(undefined),
    };

    useCase = new ReconstructBalancesUseCase(
      txManagerMock,
      reportsQueryMock as unknown as ReportsQueryPort,
    );
  });

  it('wipes balances and returns early message when no periods are configured', async () => {
    const result = await useCase.execute('user-1');

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(reportsQueryMock.deleteAllAccountPeriodBalancesForUser).toHaveBeenCalledWith('user-1');
    expect(reportsQueryMock.saveReconstructedBalances).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      message: 'No periods configured. Balances wiped, but nothing to reconstruct.',
    });
  });

  it('reconstructs balances chronologically, rolling permanent accounts forward and resetting INCOME/EXPENSE each period', async () => {
    const periods: ReportPeriodRecord[] = [
      {
        id: 'p-1',
        userId: 'user-1',
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'CLOSED',
      },
      {
        id: 'p-2',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      },
    ];

    const accounts: ReportAccountRecord[] = [
      {
        id: 'acc-cash',
        userId: 'user-1',
        name: 'Caja',
        parentId: null,
        type: 'ASSET',
        status: 'ACTIVE',
        isCashOrBank: true,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-loan',
        userId: 'user-1',
        name: 'Préstamo',
        parentId: null,
        type: 'LIABILITY',
        status: 'ACTIVE',
        isCashOrBank: false,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
      {
        id: 'acc-inc',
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
        id: 'acc-exp',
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
        id: 'acc-unused',
        userId: 'user-1',
        name: 'Sin movimientos',
        parentId: null,
        type: 'ASSET',
        status: 'ACTIVE',
        isCashOrBank: false,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
      },
    ];

    reportsQueryMock.findAllPeriodsOrdered.mockResolvedValue(periods);
    reportsQueryMock.findUserAccounts.mockResolvedValue(accounts);
    reportsQueryMock.findAllTransactionsWithEntriesOrdered.mockResolvedValue([
      // May: +1000 salary into cash, +500 loan into cash
      {
        id: 'tx-1',
        accountingDate: '2026-05-10',
        entries: [
          { accountId: 'acc-cash', entryType: 'DEBIT', amountBase: 1000 },
          { accountId: 'acc-inc', entryType: 'CREDIT', amountBase: 1000 },
        ],
      },
      {
        id: 'tx-2',
        accountingDate: '2026-05-20',
        entries: [
          { accountId: 'acc-cash', entryType: 'DEBIT', amountBase: 500 },
          { accountId: 'acc-loan', entryType: 'CREDIT', amountBase: 500 },
        ],
      },
      // June: spend 300 on food, repay 200 on loan
      {
        id: 'tx-3',
        accountingDate: '2026-06-05',
        entries: [
          { accountId: 'acc-exp', entryType: 'DEBIT', amountBase: 300 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amountBase: 300 },
        ],
      },
      {
        id: 'tx-4',
        accountingDate: '2026-06-15',
        entries: [
          { accountId: 'acc-loan', entryType: 'DEBIT', amountBase: 200 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amountBase: 200 },
        ],
      },
    ]);

    const result = await useCase.execute('user-1');

    expect(result).toEqual({
      success: true,
      message: 'Balances successfully reconstructed for 2 periods.',
    });

    const saved = reportsQueryMock.saveReconstructedBalances.mock.calls[0][0];
    // acc-unused has 0 opening, 0 debits, 0 credits so omitted
    expect(saved.find((b) => b.accountId === 'acc-unused')).toBeUndefined();

    // May snapshots
    expect(saved).toContainEqual({
      accountId: 'acc-cash',
      periodId: 'p-1',
      openingBalance: 0,
      totalDebits: 1500,
      totalCredits: 0,
      closingBalance: 1500,
    });
    expect(saved).toContainEqual({
      accountId: 'acc-loan',
      periodId: 'p-1',
      openingBalance: 0,
      totalDebits: 0,
      totalCredits: 500,
      closingBalance: 500,
    });
    expect(saved).toContainEqual({
      accountId: 'acc-inc',
      periodId: 'p-1',
      openingBalance: 0,
      totalDebits: 0,
      totalCredits: 1000,
      closingBalance: 1000,
    });

    // June snapshots: permanent accounts carry openingBalance, temporary accounts reset to 0
    expect(saved).toContainEqual({
      accountId: 'acc-cash',
      periodId: 'p-2',
      openingBalance: 1500,
      totalDebits: 0,
      totalCredits: 500,
      closingBalance: 1000,
    });
    expect(saved).toContainEqual({
      accountId: 'acc-loan',
      periodId: 'p-2',
      openingBalance: 500,
      totalDebits: 200,
      totalCredits: 0,
      closingBalance: 300,
    });
    expect(saved).toContainEqual({
      accountId: 'acc-exp',
      periodId: 'p-2',
      openingBalance: 0,
      totalDebits: 300,
      totalCredits: 0,
      closingBalance: 300,
    });
    // acc-inc has 0 opening (reset) and 0 movements in June so omitted in June
    expect(saved.find((b) => b.accountId === 'acc-inc' && b.periodId === 'p-2')).toBeUndefined();
  });
});
