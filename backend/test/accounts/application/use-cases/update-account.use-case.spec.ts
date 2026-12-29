import { Test, TestingModule } from '@nestjs/testing';
import { UpdateAccountUseCase } from '@/accounts/application/use-cases/update-account.use-case';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('UpdateAccountUseCase (US3)', () => {
  let useCase: UpdateAccountUseCase;
  let accountRepositoryMock: jest.Mocked<AccountRepository>;

  beforeEach(async () => {
    accountRepositoryMock = {
      findById: jest.fn(),
      findByIdForUpdate: jest.fn(),
      findBySystemRoleForUpdate: jest.fn(),
      findByNameAndTypeForUpdate: jest.fn(),
      findByUser: jest.fn(),
      save: jest.fn(async (acc: Account) => acc),
      delete: jest.fn(),
      countJournalEntries: jest.fn(),
      countChildAccounts: jest.fn(),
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

  it('should update name when account has no transactions', async () => {
    const account = new Account('acc-1', 'user-1', 'Old Name', 'ASSET', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);

    const result = await useCase.execute('user-1', 'acc-1', { name: 'New Name' });
    expect(result.success).toBe(true);
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'New Name' }),
    );
  });

  it('should allow changing isCashOrBank if account has 0 journal entries', async () => {
    const account = new Account('acc-1', 'user-1', 'Caja', 'ASSET', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(0);

    const result = await useCase.execute('user-1', 'acc-1', { isCashOrBank: true });
    expect(result.success).toBe(true);
    expect(accountRepositoryMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ isCashOrBank: true }),
    );
  });

  it('should throw DomainValidationException if altering isCashOrBank on account with journal entries', async () => {
    const account = new Account('acc-1', 'user-1', 'Caja', 'ASSET', 'curr-1');
    accountRepositoryMock.findById.mockResolvedValue(account);
    accountRepositoryMock.countJournalEntries.mockResolvedValue(5);

    await expect(useCase.execute('user-1', 'acc-1', { isCashOrBank: true })).rejects.toThrow(
      DomainValidationException,
    );
    expect(accountRepositoryMock.save).not.toHaveBeenCalled();
  });

  it('should throw EntityNotFoundException if account does not exist', async () => {
    accountRepositoryMock.findById.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'non-existent', { name: 'Test' })).rejects.toThrow(
      EntityNotFoundException,
    );
  });

  describe('Status Transitions (US1)', () => {
    it('should deactivate an active account (ACTIVE -> INACTIVE)', async () => {
      const account = new Account('acc-1', 'user-1', 'Sales Account', 'INCOME', 'curr-1');
      accountRepositoryMock.findById.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-1', { status: 'INACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('INACTIVE');
      expect(accountRepositoryMock.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acc-1', status: 'INACTIVE' }),
      );
    });

    it('should reactivate an inactive account (INACTIVE -> ACTIVE)', async () => {
      const account = new Account(
        'acc-2',
        'user-1',
        'Old Account',
        'INCOME',
        'curr-1',
        null,
        'INACTIVE',
      );
      accountRepositoryMock.findById.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-2', { status: 'ACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('ACTIVE');
      expect(accountRepositoryMock.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acc-2', status: 'ACTIVE' }),
      );
    });

    it('should idempotently handle setting ACTIVE on already ACTIVE account', async () => {
      const account = new Account('acc-3', 'user-1', 'Active Account', 'INCOME', 'curr-1');
      accountRepositoryMock.findById.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-3', { status: 'ACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('ACTIVE');
      expect(accountRepositoryMock.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acc-3', status: 'ACTIVE' }),
      );
    });

    it('should idempotently handle setting INACTIVE on already INACTIVE account', async () => {
      const account = new Account(
        'acc-4',
        'user-1',
        'Inactive Account',
        'INCOME',
        'curr-1',
        null,
        'INACTIVE',
      );
      accountRepositoryMock.findById.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-4', { status: 'INACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('INACTIVE');
      expect(accountRepositoryMock.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acc-4', status: 'INACTIVE' }),
      );
    });

    it('should update name and status simultaneously', async () => {
      const account = new Account(
        'acc-5',
        'user-1',
        'Old Name',
        'INCOME',
        'curr-1',
        null,
        'INACTIVE',
      );
      accountRepositoryMock.findById.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-5', {
        name: 'New Name',
        status: 'ACTIVE',
      });
      expect(result.success).toBe(true);
      expect(account.name).toBe('New Name');
      expect(account.status).toBe('ACTIVE');
      expect(accountRepositoryMock.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'New Name', status: 'ACTIVE' }),
      );
    });

    it('should reject renaming or status changes on LOAN control accounts', async () => {
      const loanControlAcc = new Account(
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
      );
      accountRepositoryMock.findById.mockResolvedValue(loanControlAcc);

      await expect(
        useCase.execute('user-1', 'acc-loan-ctrl', { name: 'Otro Nombre' }),
      ).rejects.toThrow(/Préstamos|control/i);

      await expect(
        useCase.execute('user-1', 'acc-loan-ctrl', { status: 'INACTIVE' }),
      ).rejects.toThrow(/Préstamos|control/i);

      expect(accountRepositoryMock.save).not.toHaveBeenCalled();
    });

    it('should reject renaming or status changes on CREDIT_CARD control accounts', async () => {
      const ccAccount = new Account(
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
      );
      accountRepositoryMock.findById.mockResolvedValue(ccAccount);

      await expect(
        useCase.execute('user-1', 'acc-cc-ctrl', { name: 'Otro Nombre' }),
      ).rejects.toThrow(/Tarjetas de Crédito/i);

      expect(accountRepositoryMock.save).not.toHaveBeenCalled();
    });
  });
});
