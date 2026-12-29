import { Test, TestingModule } from '@nestjs/testing';
import { DeleteAccountUseCase } from '@/accounts/application/use-cases/delete-account.use-case';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('Account Deletion/Deactivation Integration Tests', () => {
  let useCase: DeleteAccountUseCase;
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
        DeleteAccountUseCase,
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

    useCase = module.get<DeleteAccountUseCase>(DeleteAccountUseCase);
  });

  it('should physically delete the account if it has no journal entries associated', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';

    accountRepositoryMock.findById.mockResolvedValue(
      new Account(accountId, userId, 'Account', 'ASSET', 'curr-1', null, 'ACTIVE'),
    );
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);
    accountRepositoryMock.countChildAccounts.mockResolvedValue(0);

    const result = await useCase.execute(userId, accountId);

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(result.action).toBe('DELETED');
    expect(accountRepositoryMock.delete).toHaveBeenCalledWith(accountId);
  });

  it('should throw DomainValidationException when trying to delete account with journal entries associated', async () => {
    const userId = 'user-123';
    const accountId = 'acc-123';

    accountRepositoryMock.findById.mockResolvedValue(
      new Account(accountId, userId, 'Account', 'ASSET', 'curr-1', null, 'ACTIVE'),
    );
    accountRepositoryMock.countJournalEntries.mockResolvedValue(5);

    await expect(useCase.execute(userId, accountId)).rejects.toThrow(
      new DomainValidationException(
        'Cannot delete account with existing transactions. Deactivate the account instead.',
      ),
    );
    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });

  it('should throw DomainValidationException when trying to delete account with child accounts', async () => {
    const userId = 'user-123';
    const accountId = 'acc-parent-123';

    accountRepositoryMock.findById.mockResolvedValue(
      new Account(accountId, userId, 'Parent Account', 'ASSET', 'curr-1', null, 'ACTIVE'),
    );
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);
    accountRepositoryMock.countChildAccounts.mockResolvedValue(2);

    await expect(useCase.execute(userId, accountId)).rejects.toThrow(
      new DomainValidationException(
        'Cannot delete account because it contains sub-accounts. Please reassign or delete sub-accounts first.',
      ),
    );
    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });

  it('should throw EntityNotFoundException if account does not exist', async () => {
    accountRepositoryMock.findById.mockResolvedValue(null);

    await expect(useCase.execute('user-123', 'non-existent')).rejects.toThrow(
      EntityNotFoundException,
    );
  });
});
