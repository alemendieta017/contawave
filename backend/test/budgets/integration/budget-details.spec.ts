import { Test, TestingModule } from '@nestjs/testing';
import { CopyPreviousBudgetUseCase } from '@/budgets/application/use-cases/copy-previous-budget.use-case';
import { GetBudgetDetailUseCase } from '@/budgets/application/use-cases/get-budget-detail.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { UpdateBudgetItemsUseCase } from '@/budgets/application/use-cases/update-budget-items.use-case';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('Budget Details and Items Update Integration Tests', () => {
  let getDetailUseCase: GetBudgetDetailUseCase;
  let updateItemsUseCase: UpdateBudgetItemsUseCase;
  let copyPreviousUseCase: CopyPreviousBudgetUseCase;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest.fn(),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest
        .fn()
        .mockImplementation(
          async (e) => new BudgetEnvelope(e.id || 'mock-id', e.userId, e.periodId, e.name, e.items),
        ),
      saveEnvelopes: jest.fn(),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest.fn(),
      saveItems: jest.fn().mockImplementation(async (items) => items),
      deleteItems: jest.fn().mockResolvedValue(undefined),
      deleteItemsByBudgetId: jest.fn().mockResolvedValue(undefined),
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
        GetBudgetDetailUseCase,
        UpdateBudgetItemsUseCase,
        CopyPreviousBudgetUseCase,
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

    getDetailUseCase = module.get<GetBudgetDetailUseCase>(GetBudgetDetailUseCase);
    updateItemsUseCase = module.get<UpdateBudgetItemsUseCase>(UpdateBudgetItemsUseCase);
    copyPreviousUseCase = module.get<CopyPreviousBudgetUseCase>(CopyPreviousBudgetUseCase);
  });

  describe('GetBudgetDetailUseCase', () => {
    it('should return budget details and eligible accounts with saved amounts', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('budget-1', userId, periodId, 'Junio 2026'),
      );

      analyticsQueryMock.findEligibleBudgetAccounts.mockResolvedValue([
        {
          id: 'acc-1',
          userId,
          name: 'Inversión',
          type: 'ASSET',
          isCashOrBank: false,
          parentId: 'parent-1',
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
        {
          id: 'acc-2',
          userId,
          name: 'Comida',
          type: 'EXPENSE',
          isCashOrBank: false,
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
      ]);

      budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
        new BudgetItem('item-1', 'budget-1', 'acc-1', -500000.0),
      ]);

      const result = await getDetailUseCase.execute(userId, periodId);

      expect(result).toBeDefined();
      expect(result.id).toBe('budget-1');
      expect(result.periodName).toBe('2026-06');
      expect(result.friendlyName).toBe('Junio 2026');
      expect(result.isLocked).toBe(false);
      expect(result.items).toHaveLength(2);
      expect(result.items).toEqual(
        expect.arrayContaining([
          {
            accountId: 'acc-1',
            accountName: 'Inversión',
            accountType: 'ASSET',
            parentId: 'parent-1',
            isCashOrBank: false,
            amount: -500000.0,
          },
          {
            accountId: 'acc-2',
            accountName: 'Comida',
            accountType: 'EXPENSE',
            parentId: null,
            isCashOrBank: false,
            amount: 0,
          },
        ]),
      );
    });

    it('should dynamically create a budget if it does not exist but the period exists and belongs to the user', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });
      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(null);
      analyticsQueryMock.findEligibleBudgetAccounts.mockResolvedValue([]);
      budgetRepoMock.findItemsByBudgetId.mockResolvedValue([]);

      const result = await getDetailUseCase.execute(userId, periodId);

      expect(result).toBeDefined();
      expect(budgetRepoMock.saveEnvelope).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          periodId,
          name: 'Junio 2026',
        }),
      );
    });

    it('should throw EntityNotFoundException if period does not exist or does not belong to user', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue(null);

      await expect(getDetailUseCase.execute(userId, periodId)).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('UpdateBudgetItemsUseCase', () => {
    it('should batch insert/update budget items for an open period', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';
      const dto = {
        items: [
          { accountId: 'acc-1', amount: 3000000 },
          { accountId: 'acc-2', amount: -500000 },
        ],
      };

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('budget-1', userId, periodId, 'Junio 2026'),
      );

      analyticsQueryMock.findUserAccountsByIds.mockResolvedValue([
        {
          id: 'acc-1',
          userId,
          name: 'Alquiler',
          type: 'EXPENSE',
          isCashOrBank: false,
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
        {
          id: 'acc-2',
          userId,
          name: 'Ahorro',
          type: 'ASSET',
          isCashOrBank: false,
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
      ]);

      budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
        new BudgetItem('item-1', 'budget-1', 'acc-1', 2500000),
      ]);

      const result = await updateItemsUseCase.execute(userId, periodId, dto);

      expect(result).toBeDefined();
      expect(result.success).toBe(true);
      expect(result.updatedCount).toBe(2);
      expect(budgetRepoMock.saveItems).toHaveBeenCalled();
    });

    it('should throw DomainValidationException if any account is ineligible (e.g. cash/bank or EQUITY)', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';
      const dto = {
        items: [{ accountId: 'acc-equity', amount: 1000 }],
      };

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('budget-1', userId, periodId, 'Junio 2026'),
      );

      analyticsQueryMock.findUserAccountsByIds.mockResolvedValue([
        {
          id: 'acc-equity',
          userId,
          name: 'Patrimonio',
          type: 'EQUITY',
          isCashOrBank: false,
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
      ]);

      await expect(updateItemsUseCase.execute(userId, periodId, dto)).rejects.toThrow(
        DomainValidationException,
      );
    });

    it('should delete existing items that are omitted from the update payload', async () => {
      const userId = 'user-1';
      const periodId = 'period-1';
      const dto = {
        items: [{ accountId: 'acc-1', amount: 3000000 }],
      };

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(
        new BudgetEnvelope('budget-1', userId, periodId, 'Junio 2026'),
      );

      analyticsQueryMock.findUserAccountsByIds.mockResolvedValue([
        {
          id: 'acc-1',
          userId,
          name: 'Alquiler',
          type: 'EXPENSE',
          isCashOrBank: false,
          parentId: null,
          status: 'ACTIVE',
          isControlAccount: false,
          systemRole: null,
        },
      ]);

      const existingItems = [
        new BudgetItem('item-1', 'budget-1', 'acc-1', 2500000),
        new BudgetItem('item-2', 'budget-1', 'acc-2', 1200000),
      ];
      budgetRepoMock.findItemsByBudgetId.mockResolvedValue(existingItems);

      const result = await updateItemsUseCase.execute(userId, periodId, dto);

      expect(result.success).toBe(true);
      expect(budgetRepoMock.deleteItems).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ accountId: 'acc-2' })]),
      );
    });
  });

  describe('CopyPreviousBudgetUseCase', () => {
    it('should successfully copy budget items from previous period', async () => {
      const userId = 'user-1';
      const periodId = 'period-2';

      analyticsQueryMock.findPeriodByIdAndUser.mockResolvedValue({
        id: periodId,
        userId,
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      });

      analyticsQueryMock.findPreviousPeriod.mockResolvedValue({
        id: 'period-1',
        userId,
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'OPEN',
      });

      budgetRepoMock.findByUserAndPeriodId
        .mockResolvedValueOnce(new BudgetEnvelope('budget-1', userId, 'period-1', 'Mayo 2026'))
        .mockResolvedValueOnce(null);

      budgetRepoMock.findItemsByBudgetId.mockResolvedValue([
        new BudgetItem('item-1', 'budget-1', 'acc-1', 3000000.0),
      ]);

      const result = await copyPreviousUseCase.execute(userId, periodId);

      expect(result.success).toBe(true);
      expect(result.copiedCount).toBe(1);
      expect(budgetRepoMock.deleteItemsByBudgetId).toHaveBeenCalledWith('mock-id');
      expect(budgetRepoMock.saveItems).toHaveBeenCalled();
    });
  });
});
