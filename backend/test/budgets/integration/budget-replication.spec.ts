import { Test, TestingModule } from '@nestjs/testing';
import { ExtendBudgetMatrixUseCase } from '@/budgets/application/use-cases/extend-budget-matrix.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { ReplicateBudgetItemUseCase } from '@/budgets/application/use-cases/replicate-budget-item.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('Budget Replication & Timeline Extension Integration Tests', () => {
  let replicateUseCase: ReplicateBudgetItemUseCase;
  let extendUseCase: ExtendBudgetMatrixUseCase;
  let mockEnsurePeriodService: { ensurePeriod: jest.Mock };
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    mockEnsurePeriodService = {
      ensurePeriod: jest.fn().mockImplementation((userId: string, targetPeriod: string) => {
        return Promise.resolve({
          id: `p-${targetPeriod}`,
          name: targetPeriod,
          startDate: `${targetPeriod}-01`,
          endDate: `${targetPeriod}-28`,
          status: 'OPEN',
          userId,
        });
      }),
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn().mockResolvedValue(null),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest
        .fn()
        .mockImplementation(
          async (e) =>
            new BudgetEnvelope(e.id || 'mock-saved-id', e.userId, e.periodId, e.name, e.items),
        ),
      saveEnvelopes: jest
        .fn()
        .mockImplementation(async (es) =>
          es.map(
            (e, idx) =>
              new BudgetEnvelope(
                e.id || `mock-saved-id-${idx}`,
                e.userId,
                e.periodId,
                e.name,
                e.items,
              ),
          ),
        ),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest.fn().mockImplementation(async (item) => item),
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn().mockResolvedValue(undefined),
      deleteMatrixRows: jest.fn().mockResolvedValue(0),
      saveReassignment: jest.fn(),
      findLegacyBudgetsForPeriod: jest.fn().mockResolvedValue([]),
      upsertLegacyBudgetLimit: jest.fn(),
    };

    analyticsQueryMock = {
      findPeriodByIdAndUser: jest.fn().mockResolvedValue(null),
      findPeriodByUserAndName: jest.fn().mockResolvedValue(null),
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
        ReplicateBudgetItemUseCase,
        ExtendBudgetMatrixUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: EnsurePeriodService, useValue: mockEnsurePeriodService },
        { provide: BudgetRepository, useValue: budgetRepoMock },
        { provide: BudgetAnalyticsQueryPort, useValue: analyticsQueryMock },
      ],
    }).compile();

    replicateUseCase = module.get<ReplicateBudgetItemUseCase>(ReplicateBudgetItemUseCase);
    extendUseCase = module.get<ExtendBudgetMatrixUseCase>(ExtendBudgetMatrixUseCase);
  });

  describe('ReplicateBudgetItemUseCase', () => {
    it('should replicate the budgeted amount across all 12 periods of the calendar year', async () => {
      const userId = 'user-1';
      const periodId = 'period-6';
      const accountId = 'acc-1';
      const amount = 3000000.0;

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      analyticsQueryMock.findUserAccountById.mockResolvedValue({
        id: accountId,
        userId,
        name: 'Alquileres',
        type: 'EXPENSE',
        isCashOrBank: false,
        parentId: null,
        status: 'ACTIVE',
        isControlAccount: false,
        systemRole: null,
      });

      const periods = Array.from({ length: 12 }, (_, i) => ({
        id: `period-${i + 1}`,
        userId,
        name: `2026-${String(i + 1).padStart(2, '0')}`,
        startDate: `2026-${String(i + 1).padStart(2, '0')}-01`,
        endDate: `2026-${String(i + 1).padStart(2, '0')}-28`,
        status: 'OPEN' as const,
      }));
      analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue(periods);

      budgetRepoMock.findByUserAndPeriodIds.mockResolvedValue([
        new BudgetEnvelope('budget-1', userId, 'period-1', 'Enero 2026'),
      ]);
      budgetRepoMock.findItemsByBudgetIdsAndAccount.mockResolvedValue([
        new BudgetItem('item-1', 'budget-1', accountId, 2000000.0),
      ]);

      const result = await replicateUseCase.execute(userId, { periodId, accountId, amount });

      expect(result).toBeDefined();
      expect(result.success).toBe(true);
      expect(result.replicatedPeriods).toHaveLength(12);
      expect(result.replicatedPeriods).toEqual([
        '2026-01',
        '2026-02',
        '2026-03',
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
      ]);
      expect(budgetRepoMock.saveItems).toHaveBeenCalled();
    });

    it('should throw EntityNotFoundException if origin period is not found', async () => {
      const userId = 'user-1';
      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

      await expect(
        replicateUseCase.execute(userId, {
          periodId: 'invalid-period',
          accountId: 'acc-1',
          amount: 100,
        }),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('should throw DomainValidationException if account is inactive or ineligible', async () => {
      const userId = 'user-1';
      const periodId = 'period-6';

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      analyticsQueryMock.findUserAccountById.mockResolvedValue({
        id: 'acc-1',
        userId,
        name: 'Inactive Acc',
        type: 'EXPENSE',
        isCashOrBank: false,
        parentId: null,
        status: 'INACTIVE',
        isControlAccount: false,
        systemRole: null,
      });

      await expect(
        replicateUseCase.execute(userId, { periodId, accountId: 'acc-1', amount: 100 }),
      ).rejects.toThrow(DomainValidationException);
    });
  });

  describe('ExtendBudgetMatrixUseCase', () => {
    it('should dynamically provision target month and copy items from previous month', async () => {
      const userId = 'user-1';
      const targetPeriod = '2027-08';

      analyticsQueryMock.findPeriodByUserAndName.mockResolvedValue({
        id: 'p-prev',
        userId,
        name: '2027-07',
        startDate: '2027-07-01',
        endDate: '2027-07-31',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId
        .mockResolvedValueOnce(
          new BudgetEnvelope('b-prev', userId, 'p-prev', '2027-07', [
            new BudgetItem('bi-1', 'b-prev', 'acc-1', 3500, null),
            new BudgetItem('bi-2', 'b-prev', 'acc-2', 1200, 'sub-1', 'Internet'),
          ]),
        )
        .mockResolvedValueOnce(null);

      const result = await extendUseCase.execute(userId, {
        targetPeriod,
        copyFromPrevious: true,
      });

      expect(result.success).toBe(true);
      expect(result.provisionedPeriod.name).toBe('2027-08');
      expect(result.itemsCopied).toBe(2);
      expect(mockEnsurePeriodService.ensurePeriod).toHaveBeenCalledWith(userId, targetPeriod);
      expect(budgetRepoMock.saveItems).toHaveBeenCalled();
    });

    it('should provision target month without copying items when copyFromPrevious is false', async () => {
      const userId = 'user-1';
      const targetPeriod = '2027-09';

      const result = await extendUseCase.execute(userId, {
        targetPeriod,
        copyFromPrevious: false,
      });

      expect(result.success).toBe(true);
      expect(result.provisionedPeriod.name).toBe('2027-09');
      expect(result.itemsCopied).toBe(0);
      expect(mockEnsurePeriodService.ensurePeriod).toHaveBeenCalledWith(userId, targetPeriod);
    });
  });
});
