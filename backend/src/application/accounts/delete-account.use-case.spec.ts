import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DeleteAccountUseCase } from './delete-account.use-case';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';

describe('DeleteAccountUseCase (US2)', () => {
  let useCase: DeleteAccountUseCase;
  let entityManagerMock: any;

  beforeEach(async () => {
    entityManagerMock = {
      findOne: jest.fn(),
      count: jest.fn(),
      delete: jest.fn(),
      save: jest.fn(),
    };

    const dataSourceMock = {
      transaction: jest.fn((isolationOrCb, maybeCb) => {
        const cb = typeof isolationOrCb === 'function' ? isolationOrCb : maybeCb;
        return cb(entityManagerMock);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeleteAccountUseCase,
        {
          provide: getRepositoryToken(AccountEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(JournalEntryEntity),
          useValue: {},
        },
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
      ],
    }).compile();

    useCase = module.get<DeleteAccountUseCase>(DeleteAccountUseCase);
  });

  it('should physically delete the account and return DELETED when entriesCount === 0', async () => {
    const account = { id: 'acc-1', userId: 'user-1', name: 'Unused Account' };
    entityManagerMock.findOne.mockResolvedValue(account);
    entityManagerMock.count.mockResolvedValue(0);
    entityManagerMock.delete.mockResolvedValue({ affected: 1 });

    const result = await useCase.execute('user-1', 'acc-1');

    expect(result).toEqual({ success: true, action: 'DELETED' });
    expect(entityManagerMock.count).toHaveBeenCalledWith(JournalEntryEntity, {
      where: { accountId: 'acc-1' },
    });
    expect(entityManagerMock.delete).toHaveBeenCalledWith(AccountEntity, { id: 'acc-1' });
    expect(entityManagerMock.save).not.toHaveBeenCalled();
  });

  it('should throw BadRequestException when entriesCount > 0 without deactivating', async () => {
    const account = {
      id: 'acc-1',
      userId: 'user-1',
      name: 'Account With History',
      status: 'ACTIVE',
    };
    entityManagerMock.findOne.mockResolvedValue(account);
    entityManagerMock.count.mockResolvedValue(3);

    await expect(useCase.execute('user-1', 'acc-1')).rejects.toThrow(
      new BadRequestException(
        'Cannot delete account with existing transactions. Deactivate the account instead.',
      ),
    );

    expect(entityManagerMock.count).toHaveBeenCalledWith(JournalEntryEntity, {
      where: { accountId: 'acc-1' },
    });
    expect(entityManagerMock.delete).not.toHaveBeenCalled();
    expect(entityManagerMock.save).not.toHaveBeenCalled();
  });

  it('should throw BadRequestException when account has child accounts (sub-accounts)', async () => {
    const account = {
      id: 'acc-parent-1',
      userId: 'user-1',
      name: 'Parent Category',
      status: 'ACTIVE',
    };
    entityManagerMock.findOne.mockResolvedValue(account);
    // entriesCount = 0, childrenCount = 2
    entityManagerMock.count.mockImplementation((entity: any) => {
      if (entity === JournalEntryEntity) return Promise.resolve(0);
      if (entity === AccountEntity) return Promise.resolve(2);
      return Promise.resolve(0);
    });

    await expect(useCase.execute('user-1', 'acc-parent-1')).rejects.toThrow(
      new BadRequestException(
        'Cannot delete account because it contains sub-accounts. Please reassign or delete sub-accounts first.',
      ),
    );

    expect(entityManagerMock.delete).not.toHaveBeenCalled();
  });

  it('should throw NotFoundException when account does not exist', async () => {
    entityManagerMock.findOne.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'non-existent')).rejects.toThrow(
      new NotFoundException('Account with ID non-existent not found'),
    );

    expect(entityManagerMock.count).not.toHaveBeenCalled();
    expect(entityManagerMock.delete).not.toHaveBeenCalled();
  });

  it('should reject deleting a LOAN control account', async () => {
    entityManagerMock.findOne.mockResolvedValue({
      id: 'acc-loan-ctrl',
      userId: 'user-1',
      name: 'Préstamo Personal',
      type: 'LIABILITY',
      isControlAccount: true,
      controlType: 'LOAN',
    });

    await expect(useCase.execute('user-1', 'acc-loan-ctrl')).rejects.toThrow(/Préstamos|control/i);

    expect(entityManagerMock.delete).not.toHaveBeenCalled();
  });

  it('should reject deleting a CREDIT_CARD control account', async () => {
    entityManagerMock.findOne.mockResolvedValue({
      id: 'acc-cc-ctrl',
      userId: 'user-1',
      name: 'Visa Itaú',
      type: 'LIABILITY',
      isControlAccount: true,
      controlType: 'CREDIT_CARD',
    });

    await expect(useCase.execute('user-1', 'acc-cc-ctrl')).rejects.toThrow(/Tarjetas de Crédito/i);

    expect(entityManagerMock.delete).not.toHaveBeenCalled();
  });
});
