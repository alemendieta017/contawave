import { Test, TestingModule } from '@nestjs/testing';
import { DeleteAccountUseCase } from '@/accounts/application/use-cases/delete-account.use-case';
import { UpdateAccountUseCase } from '@/accounts/application/use-cases/update-account.use-case';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('Account Lifecycle Integration Tests (US1 & US2)', () => {
  let updateUseCase: UpdateAccountUseCase;
  let deleteUseCase: DeleteAccountUseCase;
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

    updateUseCase = module.get<UpdateAccountUseCase>(UpdateAccountUseCase);
    deleteUseCase = module.get<DeleteAccountUseCase>(DeleteAccountUseCase);
  });

  it('should execute complete lifecycle: deactivate, reactivate, block deletion with movements, and delete without movements', async () => {
    const userId = 'user-lifecycle-1';
    const accountId = 'acc-lifecycle-1';
    const account = new Account(
      accountId,
      userId,
      'Operations Account',
      'ASSET',
      'curr-1',
      null,
      'ACTIVE',
      false,
    );

    // 1. Deactivate account
    accountRepositoryMock.findById.mockResolvedValue(account);
    const deactResult = await updateUseCase.execute(userId, accountId, { status: 'INACTIVE' });
    expect(deactResult.success).toBe(true);
    expect(account.status).toBe('INACTIVE');
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'INACTIVE' }),
    );

    // 2. Reactivate account
    const reactResult = await updateUseCase.execute(userId, accountId, { status: 'ACTIVE' });
    expect(reactResult.success).toBe(true);
    expect(account.status).toBe('ACTIVE');
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ACTIVE' }),
    );

    // 3. Attempt delete when journal entries exist -> blocked with DomainValidationException
    accountRepositoryMock.countJournalEntries.mockResolvedValue(3);
    await expect(deleteUseCase.execute(userId, accountId)).rejects.toThrow(
      new DomainValidationException(
        'Cannot delete account with existing transactions. Deactivate the account instead.',
      ),
    );
    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();

    // 4. Delete when 0 journal entries exist -> physically deleted
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);
    const deleteResult = await deleteUseCase.execute(userId, accountId);
    expect(deleteResult).toEqual({ success: true, action: 'DELETED' });
    expect(accountRepositoryMock.delete).toHaveBeenCalledWith(accountId);
  });

  it('should throw EntityNotFoundException on non-existent account update or delete', async () => {
    accountRepositoryMock.findById.mockResolvedValue(null);

    await expect(
      updateUseCase.execute('user-1', 'non-existent', { status: 'ACTIVE' }),
    ).rejects.toThrow(EntityNotFoundException);

    await expect(deleteUseCase.execute('user-1', 'non-existent')).rejects.toThrow(
      EntityNotFoundException,
    );
  });
});
