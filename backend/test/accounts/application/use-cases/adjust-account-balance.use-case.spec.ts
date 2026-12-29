import { Test, TestingModule } from '@nestjs/testing';
import { AdjustAccountBalanceUseCase } from '@/accounts/application/use-cases/adjust-account-balance.use-case';
import { AccountsSummaryQueryPort } from '@/accounts/application/ports/accounts-summary-query.port';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('AdjustAccountBalanceUseCase', () => {
  let useCase: AdjustAccountBalanceUseCase;
  let accountRepositoryMock: jest.Mocked<AccountRepository>;
  let accountsSummaryQueryMock: jest.Mocked<AccountsSummaryQueryPort>;
  let balanceUpdateServiceMock: { updateBalances: jest.Mock };
  let ensurePeriodServiceMock: { ensurePeriod: jest.Mock };
  let userCurrencyServiceMock: { getRateToBase: jest.Mock };

  beforeEach(async () => {
    accountRepositoryMock = {
      findById: jest.fn(),
      findByIdForUpdate: jest.fn(),
      findBySystemRoleForUpdate: jest.fn(),
      findByNameAndTypeForUpdate: jest.fn(),
      findByUser: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
      countJournalEntries: jest.fn(),
      countChildAccounts: jest.fn(),
    };

    accountsSummaryQueryMock = {
      listAccountsWithDetails: jest.fn(),
      getSummaryCalculationInputs: jest.fn(),
      getAccountEntrySums: jest.fn().mockResolvedValue({ debits: 1000, credits: 0 }),
      createBalanceTransaction: jest.fn().mockResolvedValue({ transactionId: 'mock-tx-id' }),
    };

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    balanceUpdateServiceMock = {
      updateBalances: jest.fn().mockResolvedValue(undefined),
    };

    ensurePeriodServiceMock = {
      ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }),
    };

    userCurrencyServiceMock = {
      getRateToBase: jest.fn().mockResolvedValue(1.0),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdjustAccountBalanceUseCase,
        { provide: TransactionManager, useValue: txManagerMock },
        { provide: AccountRepository, useValue: accountRepositoryMock },
        { provide: AccountsSummaryQueryPort, useValue: accountsSummaryQueryMock },
        { provide: BalanceUpdateService, useValue: balanceUpdateServiceMock },
        { provide: EnsurePeriodService, useValue: ensurePeriodServiceMock },
        { provide: UserCurrencyService, useValue: userCurrencyServiceMock },
      ],
    }).compile();

    useCase = module.get<AdjustAccountBalanceUseCase>(AdjustAccountBalanceUseCase);
  });

  it('should adjust ASSET balance upwards against CAPITAL successfully', async () => {
    const account = new Account('acc-bank', 'user-1', 'Banco Test', 'ASSET', 'curr-1');
    const capitalAccount = new Account(
      'acc-capital',
      'user-1',
      'Capital',
      'EQUITY',
      'curr-1',
      null,
      'ACTIVE',
      false,
      null,
      'CAPITAL',
    );

    accountRepositoryMock.findByIdForUpdate.mockResolvedValue(account);
    accountRepositoryMock.findBySystemRoleForUpdate.mockResolvedValue(capitalAccount);

    const result = await useCase.execute('user-1', 'acc-bank', {
      targetBalance: 1500,
      adjustmentType: 'CAPITAL',
    });

    expect(result.success).toBe(true);
    expect(result.delta).toBe(500);
    expect(result.currentBalance).toBe(1000);
    expect(result.targetBalance).toBe(1500);
    expect(accountsSummaryQueryMock.createBalanceTransaction).toHaveBeenCalled();
    expect(balanceUpdateServiceMock.updateBalances).toHaveBeenCalled();
  });

  it('should adjust ASSET balance downwards against CAPITAL successfully', async () => {
    const account = new Account('acc-bank', 'user-1', 'Banco Test', 'ASSET', 'curr-1');
    const capitalAccount = new Account(
      'acc-capital',
      'user-1',
      'Capital',
      'EQUITY',
      'curr-1',
      null,
      'ACTIVE',
      false,
      null,
      'CAPITAL',
    );

    accountRepositoryMock.findByIdForUpdate.mockResolvedValue(account);
    accountRepositoryMock.findBySystemRoleForUpdate.mockResolvedValue(capitalAccount);

    const result = await useCase.execute('user-1', 'acc-bank', {
      targetBalance: 800,
      adjustmentType: 'CAPITAL',
    });

    expect(result.success).toBe(true);
    expect(result.delta).toBe(-200);
    expect(result.currentBalance).toBe(1000);
    expect(result.targetBalance).toBe(800);
    expect(balanceUpdateServiceMock.updateBalances).toHaveBeenCalled();
  });

  it('should return without creating transaction when targetBalance equals currentBalance', async () => {
    const account = new Account('acc-bank', 'user-1', 'Banco Test', 'ASSET', 'curr-1');

    accountRepositoryMock.findByIdForUpdate.mockResolvedValue(account);

    const result = await useCase.execute('user-1', 'acc-bank', {
      targetBalance: 1000,
      adjustmentType: 'CAPITAL',
    });

    expect(result.success).toBe(true);
    expect(result.delta).toBe(0);
    expect(result.transactionId).toBeNull();
    expect(accountsSummaryQueryMock.createBalanceTransaction).not.toHaveBeenCalled();
  });

  it('should adjust ASSET balance upwards against INCOME category successfully', async () => {
    const account = new Account('acc-bank', 'user-1', 'Banco Test', 'ASSET', 'curr-1');
    const incomeAccount = new Account('acc-inc-1', 'user-1', 'Ingresos Varios', 'INCOME', 'curr-1');

    accountRepositoryMock.findByIdForUpdate.mockImplementation(async (id: string) => {
      if (id === 'acc-bank') return account;
      if (id === 'acc-inc-1') return incomeAccount;
      return null;
    });

    const result = await useCase.execute('user-1', 'acc-bank', {
      targetBalance: 1500,
      adjustmentType: 'CATEGORY',
      categoryId: 'acc-inc-1',
    });

    expect(result.success).toBe(true);
    expect(result.delta).toBe(500);
    expect(balanceUpdateServiceMock.updateBalances).toHaveBeenCalled();
  });

  it('should throw DomainValidationException when trying to adjust ASSET upwards against EXPENSE category', async () => {
    const account = new Account('acc-bank', 'user-1', 'Banco Test', 'ASSET', 'curr-1');
    const expenseAccount = new Account('acc-exp-1', 'user-1', 'Alquiler', 'EXPENSE', 'curr-1');

    accountRepositoryMock.findByIdForUpdate.mockImplementation(async (id: string) => {
      if (id === 'acc-bank') return account;
      if (id === 'acc-exp-1') return expenseAccount;
      return null;
    });

    await expect(
      useCase.execute('user-1', 'acc-bank', {
        targetBalance: 1500,
        adjustmentType: 'CATEGORY',
        categoryId: 'acc-exp-1',
      }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('should throw EntityNotFoundException when account does not exist', async () => {
    accountRepositoryMock.findByIdForUpdate.mockResolvedValue(null);

    await expect(
      useCase.execute('user-1', 'acc-none', {
        targetBalance: 500,
        adjustmentType: 'CAPITAL',
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('should reject direct balance adjustment on CREDIT_CARD control account', async () => {
    accountRepositoryMock.findByIdForUpdate.mockResolvedValue(
      new Account(
        'acc-cc',
        'user-1',
        'Visa Itaú',
        'LIABILITY',
        'curr-1',
        null,
        'ACTIVE',
        false,
        null,
        null,
        true,
        'CREDIT_CARD',
      ),
    );

    await expect(
      useCase.execute('user-1', 'acc-cc', {
        targetBalance: 500,
        adjustmentType: 'CAPITAL',
      }),
    ).rejects.toThrow(/Tarjetas de Crédito/i);
  });
});
