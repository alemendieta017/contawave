import { Test, TestingModule } from '@nestjs/testing';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { UpdatePeriodUseCase } from '@/periods/application/use-cases/update-period.use-case';
import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceRepository } from '@/periods/domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Balance Roll Forward Integration Tests', () => {
  let updateUseCase: UpdatePeriodUseCase;
  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let balanceRepoMock: jest.Mocked<AccountPeriodBalanceRepository>;
  let periodBalanceQueryMock: jest.Mocked<PeriodBalanceQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn().mockImplementation(async (p) => p),
      saveMany: jest.fn().mockImplementation(async (ps) => ps),
    };

    balanceRepoMock = {
      findOneByAccountAndPeriod: jest.fn(),
      findByPeriod: jest.fn(),
      findByAccountsAndPeriods: jest.fn(),
      save: jest.fn().mockImplementation(async (b) => b),
      saveMany: jest.fn().mockImplementation(async (bs) => bs),
    };

    periodBalanceQueryMock = {
      findUserAccounts: jest.fn(),
      ensureDefaultBudget: jest.fn().mockResolvedValue(undefined),
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdatePeriodUseCase,
        BalanceUpdateService,
        {
          provide: PeriodRepository,
          useValue: periodRepoMock,
        },
        {
          provide: AccountPeriodBalanceRepository,
          useValue: balanceRepoMock,
        },
        {
          provide: PeriodBalanceQueryPort,
          useValue: periodBalanceQueryMock,
        },
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
      ],
    }).compile();

    updateUseCase = module.get<UpdatePeriodUseCase>(UpdatePeriodUseCase);
  });

  it('should trigger balance propagation when reopening a period (CLOSED -> OPEN)', async () => {
    const userId = 'user-1';
    const periodId = 'p-1';

    const mockPeriod = new Period(
      periodId,
      userId,
      '2026-01',
      '2026-01-01',
      '2026-01-31',
      'CLOSED',
    );
    periodRepoMock.findByIdAndUser.mockResolvedValue(mockPeriod);

    const periodsMock = [
      new Period('p-1', userId, '2026-01', '2026-01-01', '2026-01-31', 'OPEN'),
      new Period('p-2', userId, '2026-02', '2026-02-01', '2026-02-28', 'OPEN'),
      new Period('p-3', userId, '2027-01', '2027-01-01', '2027-01-31', 'OPEN'),
    ];
    periodRepoMock.findAllByUserOrdered.mockResolvedValue(periodsMock);

    periodBalanceQueryMock.findUserAccounts.mockResolvedValue([
      { id: 'acc-asset', userId, type: 'ASSET' },
      { id: 'acc-expense', userId, type: 'EXPENSE' },
    ]);

    const currentBalances = [
      new AccountPeriodBalance('b-1', 'acc-asset', 'p-1', 100, 50, 20, 130),
      new AccountPeriodBalance('b-2', 'acc-expense', 'p-1', 0, 40, 10, 30),
    ];
    balanceRepoMock.findByPeriod.mockResolvedValue(currentBalances);

    const futureBalances = [
      new AccountPeriodBalance('b-3', 'acc-asset', 'p-2', 0, 10, 5, 5),
      new AccountPeriodBalance('b-4', 'acc-expense', 'p-2', 0, 20, 0, 20),
    ];
    balanceRepoMock.findByAccountsAndPeriods.mockResolvedValue(futureBalances);

    const savedBalances: AccountPeriodBalance[] = [];
    balanceRepoMock.saveMany.mockImplementation(async (items) => {
      savedBalances.push(...items);
      return items;
    });

    const result = await updateUseCase.execute(userId, periodId, { status: 'OPEN' });

    expect(result.status).toBe('OPEN');

    // Asset account propagation checks:
    const assetP2 = savedBalances.find((b) => b.accountId === 'acc-asset' && b.periodId === 'p-2');
    expect(assetP2).toBeDefined();
    expect(assetP2!.openingBalance).toBe(130);
    expect(assetP2!.closingBalance).toBe(135);

    const assetP3 = savedBalances.find((b) => b.accountId === 'acc-asset' && b.periodId === 'p-3');
    expect(assetP3).toBeDefined();
    expect(assetP3!.openingBalance).toBe(135);
    expect(assetP3!.closingBalance).toBe(135);

    // Expense account propagation checks:
    const expenseP2 = savedBalances.find(
      (b) => b.accountId === 'acc-expense' && b.periodId === 'p-2',
    );
    expect(expenseP2).toBeDefined();
    expect(expenseP2!.openingBalance).toBe(0);
    expect(expenseP2!.closingBalance).toBe(20);

    const expenseP3 = savedBalances.find(
      (b) => b.accountId === 'acc-expense' && b.periodId === 'p-3',
    );
    expect(expenseP3).toBeDefined();
    expect(expenseP3!.openingBalance).toBe(0);
    expect(expenseP3!.closingBalance).toBe(0);
  });
});
