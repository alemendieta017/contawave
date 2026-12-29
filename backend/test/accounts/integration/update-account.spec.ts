import { Test, TestingModule } from '@nestjs/testing';
import { UpdateAccountUseCase } from '@/accounts/application/use-cases/update-account.use-case';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('Update Account Details Integration Tests', () => {
  let useCase: UpdateAccountUseCase;
  let accountRepositoryMock: jest.Mocked<AccountRepository>;

  beforeEach(async () => {
    accountRepositoryMock = {
      findById: jest.fn(),
      findByIdForUpdate: jest.fn(),
      findBySystemRoleForUpdate: jest.fn(),
      findByNameAndTypeForUpdate: jest.fn(),
      findByUser: jest.fn(),
      save: jest.fn().mockImplementation(async (account) => account),
      delete: jest.fn().mockResolvedValue(undefined),
      countJournalEntries: jest.fn().mockResolvedValue(0),
      countChildAccounts: jest.fn().mockResolvedValue(0),
    };

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateAccountUseCase,
        {
          provide: AccountRepository,
          useValue: accountRepositoryMock,
        },
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
      ],
    }).compile();

    useCase = module.get<UpdateAccountUseCase>(UpdateAccountUseCase);
  });

  it('should successfully toggle isCashOrBank flag from false to true if there are no journal entries associated', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';
    const account = new Account(
      accountId,
      userId,
      'General Savings',
      'ASSET',
      'curr-1',
      null,
      'ACTIVE',
      false,
    );

    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);

    const result = await useCase.execute(userId, accountId, { isCashOrBank: true });

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(account.isCashOrBank).toBe(true);
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(account);
  });

  it('should successfully toggle isCashOrBank flag from true to false if there are no journal entries associated', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';
    const account = new Account(
      accountId,
      userId,
      'Petty Cash',
      'ASSET',
      'curr-1',
      null,
      'ACTIVE',
      true,
    );

    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);

    const result = await useCase.execute(userId, accountId, { isCashOrBank: false });

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(account.isCashOrBank).toBe(false);
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(account);
  });

  it('should throw DomainValidationException when trying to toggle isCashOrBank flag if journal entries exist', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';
    const account = new Account(
      accountId,
      userId,
      'Credit Card Account',
      'ASSET',
      'curr-1',
      null,
      'ACTIVE',
      false,
    );

    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(5);

    await expect(useCase.execute(userId, accountId, { isCashOrBank: true })).rejects.toThrow(
      new DomainValidationException(
        'Cannot change the Cash/Bank flag of an account that already has transactions associated',
      ),
    );

    expect(accountRepositoryMock.save).not.toHaveBeenCalled();
  });

  it('should successfully save other account details (like name) and NOT throw an exception if the isCashOrBank flag is not changed, even if journal entries exist', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';
    const account = new Account(
      accountId,
      userId,
      'Main Cash Account',
      'ASSET',
      'curr-1',
      null,
      'ACTIVE',
      true,
    );

    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(10);

    const result = await useCase.execute(userId, accountId, {
      name: 'Updated Main Cash Account',
      isCashOrBank: true,
    });

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(account.name).toBe('Updated Main Cash Account');
    expect(account.isCashOrBank).toBe(true);
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(account);
  });

  it('should throw EntityNotFoundException if trying to update an account that does not exist', async () => {
    const userId = 'user-123';
    const accountId = 'non-existent';

    accountRepositoryMock.findById.mockResolvedValue(null);

    await expect(useCase.execute(userId, accountId, { isCashOrBank: true })).rejects.toThrow(
      new EntityNotFoundException(`Account with ID ${accountId} not found`),
    );

    expect(accountRepositoryMock.countJournalEntries).not.toHaveBeenCalled();
    expect(accountRepositoryMock.save).not.toHaveBeenCalled();
  });
});
