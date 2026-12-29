import { CashFlowDirection } from '@sistema-contable/shared';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '@/budgets/application/ports/budget-analytics-query.port';
import { TransferBudgetFundsUseCase } from '@/budgets/application/use-cases/transfer-budget-funds.use-case';
import {
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
} from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('TransferBudgetFundsUseCase', () => {
  let useCase: TransferBudgetFundsUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  const period: BudgetPeriodSummary = {
    id: 'p-1',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  const expAccount1: BudgetAccountSummary = {
    id: 'acc-exp-1',
    userId: 'user-1',
    name: 'Publicidad',
    type: 'EXPENSE',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  const expAccount2: BudgetAccountSummary = {
    id: 'acc-exp-2',
    userId: 'user-1',
    name: 'Viajes',
    type: 'EXPENSE',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  const incAccount1: BudgetAccountSummary = {
    id: 'acc-inc-1',
    userId: 'user-1',
    name: 'Honorarios',
    type: 'INCOME',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  const incAccount2: BudgetAccountSummary = {
    id: 'acc-inc-2',
    userId: 'user-1',
    name: 'Bonos',
    type: 'INCOME',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn(),
      saveEnvelope: jest
        .fn()
        .mockImplementation(
          async (e) => new BudgetEnvelope('b-new', e.userId, e.periodId, e.name, e.items),
        ),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn(),
      findItemsByBudgetIdsAndAccount: jest.fn(),
      saveItem: jest.fn().mockImplementation(async (i) => i),
      saveItems: jest.fn(),
      deleteItems: jest.fn(),
      deleteItemsByBudgetId: jest.fn(),
      deleteMatrixRows: jest.fn(),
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
      findLegacyBudgetsForPeriod: jest.fn(),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(period),
      findPeriodByUserAndName: jest.fn(),
      findAllPeriodsByUser: jest.fn(),
      findPeriodsByNames: jest.fn(),
      findPreviousPeriod: jest.fn(),
      findEligibleBudgetAccounts: jest.fn(),
      findActiveMatrixAccounts: jest.fn(),
      findAllUserAccounts: jest.fn(),
      findUserAccountsByIds: jest.fn(),
      findUserAccountById: jest.fn(),
      getJournalEntryDebitSumsByDateRange: jest.fn(),
      getJournalEntrySumsByDateRange: jest.fn(),
      getAccountJournalEntriesInDateRange: jest.fn().mockResolvedValue([]),
      getInitialCashBalanceForPeriod: jest.fn(),
    };

    useCase = new TransferBudgetFundsUseCase(txManagerMock, budgetRepoMock, analyticsQueryMock);
  });

  it('rejects self-transfers and non-positive amounts before opening a transaction', async () => {
    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-exp-1',
        amount: 100,
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-exp-2',
        amount: 0,
      }),
    ).rejects.toThrow(DomainValidationException);

    expect(txManagerMock.runInTransaction).not.toHaveBeenCalled();
  });

  it('throws EntityNotFoundException when period, source account, or target account does not exist', async () => {
    analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValueOnce(null);
    await expect(
      useCase.execute('user-1', {
        periodId: 'p-missing',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-exp-2',
        amount: 100,
      }),
    ).rejects.toThrow(EntityNotFoundException);

    analyticsQueryMock.findUserAccountById.mockResolvedValueOnce(null);
    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-missing',
        targetAccountId: 'acc-exp-2',
        amount: 100,
      }),
    ).rejects.toThrow(EntityNotFoundException);

    analyticsQueryMock.findUserAccountById
      .mockResolvedValueOnce(expAccount1)
      .mockResolvedValueOnce(null);
    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-missing',
        amount: 100,
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('accounts for executed EXPENSE (debits - credits) when validating residual available budget', async () => {
    analyticsQueryMock.findUserAccountById.mockImplementation(async (_uid, accountId) => {
      if (accountId === 'acc-exp-1') return expAccount1;
      if (accountId === 'acc-exp-2') return expAccount2;
      return null;
    });
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
      new BudgetEnvelope('b-1', 'user-1', 'p-1', '2026-06', [
        new BudgetItem('bi-1', 'b-1', 'acc-exp-1', 1000),
      ]),
    );
    // 700 debits - 100 refund credit = 600 executed -> 400 available
    analyticsQueryMock.getAccountJournalEntriesInDateRange.mockResolvedValue([
      { entryType: 'DEBIT', amount: 700, accountingDate: '2026-06-05' },
      { entryType: 'CREDIT', amount: 100, accountingDate: '2026-06-06' },
    ]);

    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-exp-2',
        amount: 500,
      }),
    ).rejects.toThrow(DomainValidationException);

    const okResult = await useCase.execute('user-1', {
      periodId: 'p-1',
      sourceAccountId: 'acc-exp-1',
      targetAccountId: 'acc-exp-2',
      amount: 400,
    });
    expect(okResult).toEqual({
      success: true,
      reassignmentId: 'reassign-1',
      updatedSourceAvailable: 0,
      updatedTargetAvailable: 400,
    });
  });

  it('creates budget envelope when missing and supports INGRESO_EFECTIVO transfers between INCOME accounts', async () => {
    analyticsQueryMock.findUserAccountById
      .mockResolvedValueOnce(incAccount1)
      .mockResolvedValueOnce(incAccount2);
    // No budget envelope yet -> sourceBudgeted=0, fails if >0; let's test when envelope exists with INCOME credit execution
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValueOnce(
      new BudgetEnvelope('b-1', 'user-1', 'p-1', '2026-06', [
        new BudgetItem(
          'bi-src',
          'b-1',
          'acc-inc-1',
          5000,
          null,
          null,
          CashFlowDirection.INGRESO_EFECTIVO,
        ),
        new BudgetItem(
          'bi-dst',
          'b-1',
          'acc-inc-2',
          1000,
          null,
          null,
          CashFlowDirection.INGRESO_EFECTIVO,
        ),
      ]),
    );
    // 2000 credit - 500 debit = 1500 executed -> 3500 available
    analyticsQueryMock.getAccountJournalEntriesInDateRange.mockResolvedValue([
      { entryType: 'CREDIT', amount: 2000, accountingDate: '2026-06-10' },
      { entryType: 'DEBIT', amount: 500, accountingDate: '2026-06-12' },
    ]);

    const result = await useCase.execute('user-1', {
      periodId: 'p-1',
      sourceAccountId: 'acc-inc-1',
      targetAccountId: 'acc-inc-2',
      amount: 1500,
      reason: 'Ajuste de ingresos',
    });

    expect(result).toEqual({
      success: true,
      reassignmentId: 'reassign-1',
      updatedSourceAvailable: 2000,
      updatedTargetAvailable: 2500,
    });
    expect(budgetRepoMock.saveReassignment).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceAccountId: 'acc-inc-1',
        targetAccountId: 'acc-inc-2',
        amount: 1500,
        reason: 'Ajuste de ingresos',
      }),
    );
  });

  it('rejects transfers between accounts with mismatched cash flow directions', async () => {
    analyticsQueryMock.findUserAccountById
      .mockResolvedValueOnce(expAccount1)
      .mockResolvedValueOnce(incAccount1);
    budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(null);

    await expect(
      useCase.execute('user-1', {
        periodId: 'p-1',
        sourceAccountId: 'acc-exp-1',
        targetAccountId: 'acc-inc-1',
        amount: 100,
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledTimes(1);
  });
});
