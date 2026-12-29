import { Test, TestingModule } from '@nestjs/testing';
import { DeleteAccountUseCase } from '@/accounts/application/use-cases/delete-account.use-case';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('DeleteAccountUseCase (US2)', () => {
  let useCase: DeleteAccountUseCase;
  let accountRepositoryMock: jest.Mocked<AccountRepository>;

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

  it('should physically delete the account and return DELETED when entriesCount === 0', async () => {
    const account = new Account('acc-1', 'user-1', 'Unused Account', 'ASSET', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);
    accountRepositoryMock.countChildAccounts.mockResolvedValue(0);
    accountRepositoryMock.delete.mockResolvedValue(undefined);

    const result = await useCase.execute('user-1', 'acc-1');

    expect(result).toEqual({ success: true, action: 'DELETED' });
    expect(accountRepositoryMock.countJournalEntries).toHaveBeenCalledWith('acc-1');
    expect(accountRepositoryMock.delete).toHaveBeenCalledWith('acc-1');
    expect(accountRepositoryMock.save).not.toHaveBeenCalled();
  });

  it('should throw DomainValidationException when entriesCount > 0 without deactivating', async () => {
    const account = new Account('acc-1', 'user-1', 'Account With History', 'ASSET', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(3);
    accountRepositoryMock.countChildAccounts.mockResolvedValue(0);

    await expect(useCase.execute('user-1', 'acc-1')).rejects.toThrow(
      new DomainValidationException(
        'Cannot delete account with existing transactions. Deactivate the account instead.',
      ),
    );

    expect(accountRepositoryMock.countJournalEntries).toHaveBeenCalledWith('acc-1');
    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
    expect(accountRepositoryMock.save).not.toHaveBeenCalled();
  });

  it('should throw DomainValidationException when account has child accounts (sub-accounts)', async () => {
    const account = new Account('acc-parent-1', 'user-1', 'Parent Category', 'EXPENSE', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);
    accountRepositoryMock.countChildAccounts.mockResolvedValue(2);

    await expect(useCase.execute('user-1', 'acc-parent-1')).rejects.toThrow(
      new DomainValidationException(
        'Cannot delete account because it contains sub-accounts. Please reassign or delete sub-accounts first.',
      ),
    );

    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });

  it('should throw EntityNotFoundException when account does not exist', async () => {
    accountRepositoryMock.findById.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'non-existent')).rejects.toThrow(
      new EntityNotFoundException('Account with ID non-existent not found'),
    );

    expect(accountRepositoryMock.countJournalEntries).not.toHaveBeenCalled();
    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });

  it('should reject deleting a LOAN control account', async () => {
    accountRepositoryMock.findById.mockResolvedValue(
      new Account(
        'acc-loan-ctrl',
        'user-1',
        'Préstamo Personal',
        'LIABILITY',
        'curr-1',
        null,
        'ACTIVE',
        false,
        null,
        null,
        true,
        'LOAN',
      ),
    );

    await expect(useCase.execute('user-1', 'acc-loan-ctrl')).rejects.toThrow(/Préstamos|control/i);

    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });

  it('should reject deleting a CREDIT_CARD control account', async () => {
    accountRepositoryMock.findById.mockResolvedValue(
      new Account(
        'acc-cc-ctrl',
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

    await expect(useCase.execute('user-1', 'acc-cc-ctrl')).rejects.toThrow(/Tarjetas de Crédito/i);

    expect(accountRepositoryMock.delete).not.toHaveBeenCalled();
  });
});
