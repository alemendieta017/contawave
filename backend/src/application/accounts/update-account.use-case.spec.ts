import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UpdateAccountUseCase } from './update-account.use-case';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';

describe('UpdateAccountUseCase (US3)', () => {
  let useCase: UpdateAccountUseCase;
  let entityManagerMock: any;

  beforeEach(async () => {
    entityManagerMock = {
      findOne: jest.fn(),
      count: jest.fn(),
      save: jest.fn(),
    };

    const dataSourceMock = {
      transaction: jest.fn((cb) => cb(entityManagerMock)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UpdateAccountUseCase,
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

    useCase = module.get<UpdateAccountUseCase>(UpdateAccountUseCase);
  });

  it('should update name when account has no transactions', async () => {
    const account = { id: 'acc-1', userId: 'user-1', name: 'Old Name', isCashOrBank: false };
    entityManagerMock.findOne.mockResolvedValue(account);
    entityManagerMock.save.mockResolvedValue({ ...account, name: 'New Name' });

    const result = await useCase.execute('user-1', 'acc-1', { name: 'New Name' });
    expect(result.success).toBe(true);
    expect(entityManagerMock.save).toHaveBeenCalledWith(
      AccountEntity,
      expect.objectContaining({ name: 'New Name' }),
    );
  });

  it('should allow changing isCashOrBank if account has 0 journal entries', async () => {
    const account = { id: 'acc-1', userId: 'user-1', name: 'Caja', isCashOrBank: false };
    entityManagerMock.findOne.mockResolvedValue(account);
    entityManagerMock.count.mockResolvedValue(0);
    entityManagerMock.save.mockResolvedValue({ ...account, isCashOrBank: true });

    const result = await useCase.execute('user-1', 'acc-1', { isCashOrBank: true });
    expect(result.success).toBe(true);
    expect(entityManagerMock.save).toHaveBeenCalledWith(
      AccountEntity,
      expect.objectContaining({ isCashOrBank: true }),
    );
  });

  it('should throw BadRequestException if altering isCashOrBank on account with journal entries', async () => {
    const account = { id: 'acc-1', userId: 'user-1', name: 'Caja', isCashOrBank: false };
    entityManagerMock.findOne.mockResolvedValue(account);
    entityManagerMock.count.mockResolvedValue(5);

    await expect(useCase.execute('user-1', 'acc-1', { isCashOrBank: true })).rejects.toThrow(
      BadRequestException,
    );
    expect(entityManagerMock.save).not.toHaveBeenCalled();
  });

  it('should throw NotFoundException if account does not exist', async () => {
    entityManagerMock.findOne.mockResolvedValue(null);

    await expect(useCase.execute('user-1', 'non-existent', { name: 'Test' })).rejects.toThrow(
      NotFoundException,
    );
  });

  describe('Status Transitions (US1)', () => {
    it('should deactivate an active account (ACTIVE -> INACTIVE)', async () => {
      const account = { id: 'acc-1', userId: 'user-1', name: 'Sales Account', status: 'ACTIVE' };
      entityManagerMock.findOne.mockResolvedValue(account);
      entityManagerMock.save.mockResolvedValue({ ...account, status: 'INACTIVE' });

      const result = await useCase.execute('user-1', 'acc-1', { status: 'INACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('INACTIVE');
      expect(entityManagerMock.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ id: 'acc-1', status: 'INACTIVE' }),
      );
    });

    it('should reactivate an inactive account (INACTIVE -> ACTIVE)', async () => {
      const account = { id: 'acc-2', userId: 'user-1', name: 'Old Account', status: 'INACTIVE' };
      entityManagerMock.findOne.mockResolvedValue(account);
      entityManagerMock.save.mockResolvedValue({ ...account, status: 'ACTIVE' });

      const result = await useCase.execute('user-1', 'acc-2', { status: 'ACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('ACTIVE');
      expect(entityManagerMock.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ id: 'acc-2', status: 'ACTIVE' }),
      );
    });

    it('should idempotently handle setting ACTIVE on already ACTIVE account', async () => {
      const account = { id: 'acc-3', userId: 'user-1', name: 'Active Account', status: 'ACTIVE' };
      entityManagerMock.findOne.mockResolvedValue(account);
      entityManagerMock.save.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-3', { status: 'ACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('ACTIVE');
      expect(entityManagerMock.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ id: 'acc-3', status: 'ACTIVE' }),
      );
    });

    it('should idempotently handle setting INACTIVE on already INACTIVE account', async () => {
      const account = {
        id: 'acc-4',
        userId: 'user-1',
        name: 'Inactive Account',
        status: 'INACTIVE',
      };
      entityManagerMock.findOne.mockResolvedValue(account);
      entityManagerMock.save.mockResolvedValue(account);

      const result = await useCase.execute('user-1', 'acc-4', { status: 'INACTIVE' });
      expect(result.success).toBe(true);
      expect(account.status).toBe('INACTIVE');
      expect(entityManagerMock.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ id: 'acc-4', status: 'INACTIVE' }),
      );
    });

    it('should update name and status simultaneously', async () => {
      const account = { id: 'acc-5', userId: 'user-1', name: 'Old Name', status: 'INACTIVE' };
      entityManagerMock.findOne.mockResolvedValue(account);
      entityManagerMock.save.mockResolvedValue({ ...account, name: 'New Name', status: 'ACTIVE' });

      const result = await useCase.execute('user-1', 'acc-5', {
        name: 'New Name',
        status: 'ACTIVE',
      });
      expect(result.success).toBe(true);
      expect(account.name).toBe('New Name');
      expect(account.status).toBe('ACTIVE');
      expect(entityManagerMock.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ name: 'New Name', status: 'ACTIVE' }),
      );
    });

    it('should reject renaming or status changes on LOAN control accounts', async () => {
      const loanControlAcc = {
        id: 'acc-loan-ctrl',
        userId: 'user-1',
        name: 'Préstamo Personal',
        type: 'LIABILITY',
        status: 'ACTIVE',
        isControlAccount: true,
        controlType: 'LOAN',
      };
      entityManagerMock.findOne.mockResolvedValue(loanControlAcc);

      await expect(
        useCase.execute('user-1', 'acc-loan-ctrl', { name: 'Otro Nombre' }),
      ).rejects.toThrow(/Préstamos|control/i);

      await expect(
        useCase.execute('user-1', 'acc-loan-ctrl', { status: 'INACTIVE' }),
      ).rejects.toThrow(/Préstamos|control/i);

      expect(entityManagerMock.save).not.toHaveBeenCalled();
    });

    it('should reject renaming or status changes on CREDIT_CARD control accounts', async () => {
      const ccAccount = {
        id: 'acc-cc-ctrl',
        userId: 'user-1',
        name: 'Visa Itaú',
        type: 'LIABILITY',
        status: 'ACTIVE',
        isControlAccount: true,
        controlType: 'CREDIT_CARD',
      };
      entityManagerMock.findOne.mockResolvedValue(ccAccount);

      await expect(
        useCase.execute('user-1', 'acc-cc-ctrl', { name: 'Otro Nombre' }),
      ).rejects.toThrow(/Tarjetas de Crédito/i);

      expect(entityManagerMock.save).not.toHaveBeenCalled();
    });
  });
});
