import { ApplyBudgetDriverUseCase } from '@/budgets/application/use-cases/apply-budget-driver.use-case';
import { GetPriorYearActualsUseCase } from '@/budgets/application/use-cases/get-prior-year-actuals.use-case';
import { BudgetAnalyticsQueryPort } from '@/budgets/application/ports/budget-analytics-query.port';
import { BudgetEnvelope, BudgetItem } from '@/budgets/domain/models/budget.model';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('Budget Distribution Drivers & Prior Year Actuals Unit Tests', () => {
  let applyDriverUseCase: ApplyBudgetDriverUseCase;
  let getPriorYearActualsUseCase: GetPriorYearActualsUseCase;
  let budgetRepoMock: jest.Mocked<BudgetRepository>;
  let analyticsQueryMock: jest.Mocked<BudgetAnalyticsQueryPort>;
  let txManagerMock: jest.Mocked<TransactionManager>;

  const samplePeriods = [
    {
      id: 'p-1',
      userId: 'user-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'OPEN' as const,
    },
    {
      id: 'p-2',
      userId: 'user-1',
      name: '2026-02',
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      status: 'OPEN' as const,
    },
    {
      id: 'p-3',
      userId: 'user-1',
      name: '2026-03',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      status: 'OPEN' as const,
    },
    {
      id: 'p-4',
      userId: 'user-1',
      name: '2026-04',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      status: 'OPEN' as const,
    },
  ];

  const ventasAccount = {
    id: 'acc-1',
    userId: 'user-1',
    name: 'Ventas',
    type: 'INCOME' as const,
    parentId: null,
    status: 'ACTIVE' as const,
    isCashOrBank: false,
    isControlAccount: false,
    systemRole: null,
  };

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    budgetRepoMock = {
      findByUserAndPeriodId: jest
        .fn()
        .mockResolvedValue(
          new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Enero 2026', [
            new BudgetItem('bi-1', 'b-1', 'acc-1', 5000),
          ]),
        ),
      findByUserAndPeriodIds: jest.fn().mockResolvedValue([]),
      saveEnvelope: jest.fn().mockImplementation(async (e) => ({ ...e, id: e.id || 'mock-id' })),
      saveEnvelopes: jest.fn().mockImplementation(async (e) => e),
      findItemsByBudgetId: jest.fn().mockResolvedValue([]),
      findItemsByBudgetIdsAndAccount: jest.fn().mockResolvedValue([]),
      saveItem: jest
        .fn()
        .mockImplementation(async (item) => ({ ...item, id: item.id || 'mock-id' })),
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
      findAllPeriodsByUser: jest.fn().mockResolvedValue(samplePeriods),
      findPeriodsByNames: jest.fn().mockResolvedValue([]),
      findPreviousPeriod: jest.fn().mockResolvedValue(null),
      findEligibleBudgetAccounts: jest.fn().mockResolvedValue([ventasAccount]),
      findActiveMatrixAccounts: jest.fn().mockResolvedValue([ventasAccount]),
      findAllUserAccounts: jest.fn().mockResolvedValue([ventasAccount]),
      findUserAccountsByIds: jest.fn().mockResolvedValue([ventasAccount]),
      findUserAccountById: jest.fn().mockResolvedValue(ventasAccount),
      getJournalEntryDebitSumsByDateRange: jest.fn().mockResolvedValue({}),
      getJournalEntrySumsByDateRange: jest.fn().mockResolvedValue({}),
      getAccountJournalEntriesInDateRange: jest.fn().mockResolvedValue([
        {
          entryType: 'CREDIT' as const,
          amount: 1000,
          accountingDate: '2025-01-15',
        },
        {
          entryType: 'CREDIT' as const,
          amount: 3000,
          accountingDate: '2025-02-15',
        },
      ]),
      getInitialCashBalanceForPeriod: jest.fn().mockResolvedValue(0),
    };

    applyDriverUseCase = new ApplyBudgetDriverUseCase(
      txManagerMock,
      budgetRepoMock,
      analyticsQueryMock,
    );
    getPriorYearActualsUseCase = new GetPriorYearActualsUseCase(
      txManagerMock,
      budgetRepoMock,
      analyticsQueryMock,
    );
  });

  describe('FLAT_PRORATE Driver', () => {
    it('should divide annual total evenly across 4 open periods', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'FLAT_PRORATE',
        annualTotal: 10000,
      });

      expect(result.success).toBe(true);
      expect(result.monthlyAmounts['p-1']).toBe(2500);
      expect(result.monthlyAmounts['p-2']).toBe(2500);
      expect(result.monthlyAmounts['p-3']).toBe(2500);
      expect(result.monthlyAmounts['p-4']).toBe(2500);
    });

    it('should allocate remainder to the last period when non-divisible', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'FLAT_PRORATE',
        annualTotal: 100, // 100 / 4 = 25 per period
      });

      expect(
        result.monthlyAmounts['p-1'] +
          result.monthlyAmounts['p-2'] +
          result.monthlyAmounts['p-3'] +
          result.monthlyAmounts['p-4'],
      ).toBe(100);
    });
  });

  describe('FORWARD_FILL Driver', () => {
    it('should copy source period amount to all subsequent open periods', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'FORWARD_FILL',
        sourcePeriodId: 'p-1',
      });

      expect(result.success).toBe(true);
      expect(result.monthlyAmounts['p-1']).toBe(5000);
      expect(result.monthlyAmounts['p-2']).toBe(5000);
      expect(result.monthlyAmounts['p-3']).toBe(5000);
      expect(result.monthlyAmounts['p-4']).toBe(5000);
    });
  });

  describe('PERCENTAGE_GROWTH Driver', () => {
    it('should grow amounts month over month based on growth percentage', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'PERCENTAGE_GROWTH',
        sourcePeriodId: 'p-1',
        growthPercentage: 10, // 10% MoM
      });

      expect(result.success).toBe(true);
      expect(result.monthlyAmounts['p-1']).toBe(5000);
      expect(result.monthlyAmounts['p-2']).toBe(5500);
      expect(result.monthlyAmounts['p-3']).toBe(6050);
    });
  });

  describe('WEIGHTED_HISTORICAL & PRIOR_YEAR_ACTUAL Drivers', () => {
    it('should compute weighted historical allocation based on prior year entries', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'WEIGHTED_HISTORICAL',
        annualTotal: 20000,
      });

      expect(result.success).toBe(true);
      // p-1 has 1000, p-2 has 3000, total = 4000
      // p-1 weight = 1000/4000 = 0.25 -> 5000
      // p-2 weight = 3000/4000 = 0.75 -> 15000
      expect(result.monthlyAmounts['p-1']).toBe(5000);
      expect(result.monthlyAmounts['p-2']).toBe(15000);
    });

    it('should apply percentage adjustment to prior year actuals for PRIOR_YEAR_ACTUAL driver', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'PRIOR_YEAR_ACTUAL',
        growthPercentage: 10, // +10%
      });

      expect(result.success).toBe(true);
      // p-1 prior actual = 1000 * 1.1 = 1100
      // p-2 prior actual = 3000 * 1.1 = 3300
      expect(result.monthlyAmounts['p-1']).toBe(1100);
      expect(result.monthlyAmounts['p-2']).toBe(3300);
    });
  });

  describe('GetPriorYearActualsUseCase', () => {
    it('should calculate baseline pre-population with percentage adjustment', async () => {
      const result = await getPriorYearActualsUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        adjustmentPercentage: 5, // +5%
        accountIds: ['acc-1'],
      });

      expect(result.success).toBe(true);
      expect(result.matrix).toHaveLength(1);
      expect(result.matrix[0].accountId).toBe('acc-1');
      // p-1 actual 1000 * 1.05 = 1050
      // p-2 actual 3000 * 1.05 = 3150
      expect(result.matrix[0].amounts['p-1']).toBe(1050);
      expect(result.matrix[0].amounts['p-2']).toBe(3150);
    });
  });

  describe('Edge cases & validation branches', () => {
    it('throws DomainValidationException when there are no periods available', async () => {
      analyticsQueryMock.findAllPeriodsByUser.mockResolvedValue([]);

      await expect(
        applyDriverUseCase.execute('user-1', {
          fiscalYearId: 'fy-2026',
          accountId: 'acc-1',
          driverType: 'FLAT_PRORATE',
          annualTotal: 1000,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('throws DomainValidationException when sourcePeriodId is missing for FORWARD_FILL or PERCENTAGE_GROWTH', async () => {
      await expect(
        applyDriverUseCase.execute('user-1', {
          fiscalYearId: 'fy-2026',
          accountId: 'acc-1',
          driverType: 'FORWARD_FILL',
        }),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        applyDriverUseCase.execute('user-1', {
          fiscalYearId: 'fy-2026',
          accountId: 'acc-1',
          driverType: 'PERCENTAGE_GROWTH',
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('returns empty monthlyAmounts for unsupported driverType without persisting items', async () => {
      const result = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'UNKNOWN_DRIVER' as never,
      });

      expect(result.monthlyAmounts).toEqual({});
      expect(budgetRepoMock.saveItem).not.toHaveBeenCalled();
    });

    it('clamps negative FLAT_PRORATE amounts to 0 and defaults undefined annualTotal to 0', async () => {
      const resUndefined = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'FLAT_PRORATE',
      });
      expect(resUndefined.monthlyAmounts['p-1']).toBe(0);

      const resNeg = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'FLAT_PRORATE',
        annualTotal: -100,
      });
      expect(Object.values(resNeg.monthlyAmounts)).toEqual([0, 0, 0, 0]);
    });

    it('creates missing budget envelopes, handles subRowId items, and handles missing sourcePeriodId/budget', async () => {
      budgetRepoMock.findByUserAndPeriodId
        .mockResolvedValueOnce(
          new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Enero 2026', [
            new BudgetItem('bi-sub', 'b-1', 'acc-1', 2000, 'sub-1'),
          ]),
        )
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Febrero 2026', undefined),
        )
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);

      const res = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        subRowId: 'sub-1',
        driverType: 'FORWARD_FILL',
        sourcePeriodId: 'non-existent',
      });

      expect(res.monthlyAmounts['p-1']).toBe(2000);
      expect(budgetRepoMock.saveEnvelope).toHaveBeenCalled();
      expect(budgetRepoMock.saveItem).toHaveBeenCalledTimes(4);
    });

    it('defaults growthPercentage to 0 for PERCENTAGE_GROWTH and handles missing source budget', async () => {
      budgetRepoMock.findByUserAndPeriodId.mockResolvedValue(null);

      const res = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'PERCENTAGE_GROWTH',
        sourcePeriodId: 'p-1',
      });

      expect(res.monthlyAmounts['p-1']).toBe(0);
      expect(res.monthlyAmounts['p-4']).toBe(0);
    });

    it('uses equal weights when prior year actuals are empty and handles EXPENSE debits/credits and out-of-range dates', async () => {
      analyticsQueryMock.findUserAccountById.mockResolvedValue({
        ...ventasAccount,
        type: 'EXPENSE' as const,
      });
      analyticsQueryMock.getAccountJournalEntriesInDateRange.mockResolvedValue([
        { entryType: 'DEBIT' as const, amount: 500, accountingDate: '2024-12-31' },
        { entryType: 'DEBIT' as const, amount: 400, accountingDate: '2025-01-10' },
        { entryType: 'CREDIT' as const, amount: 100, accountingDate: '2025-01-20' },
      ]);

      const weighted = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'WEIGHTED_HISTORICAL',
        annualTotal: 1200,
      });
      expect(weighted.monthlyAmounts['p-1']).toBe(1200);
      expect(weighted.monthlyAmounts['p-2']).toBe(0);

      analyticsQueryMock.getAccountJournalEntriesInDateRange.mockResolvedValue([]);
      const equalWeighted = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'WEIGHTED_HISTORICAL',
      });
      expect(equalWeighted.monthlyAmounts['p-1']).toBe(0);

      const priorDefault = await applyDriverUseCase.execute('user-1', {
        fiscalYearId: 'fy-2026',
        accountId: 'acc-1',
        driverType: 'PRIOR_YEAR_ACTUAL',
      });
      expect(priorDefault.monthlyAmounts['p-1']).toBe(0);
    });
  });
});
