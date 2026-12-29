import { Test, TestingModule } from '@nestjs/testing';
import { AccountStatus, AccountType, getAccountCapabilities } from '@sistema-contable/shared';
import { AdjustAccountBalanceUseCase } from '@/accounts/application/use-cases/adjust-account-balance.use-case';
import { CreateAccountUseCase } from '@/accounts/application/use-cases/create-account.use-case';
import { DeleteAccountUseCase } from '@/accounts/application/use-cases/delete-account.use-case';
import { GetAccountsSummaryUseCase } from '@/accounts/application/use-cases/get-accounts-summary.use-case';
import { AccountsSummaryQueryPort } from '@/accounts/application/ports/accounts-summary-query.port';
import { UpdateAccountUseCase } from '@/accounts/application/use-cases/update-account.use-case';
import { AccountController } from '@/accounts/infrastructure/http/account.controller';

describe('AccountController (US3)', () => {
  let controller: AccountController;
  let accountsSummaryQueryMock: jest.Mocked<AccountsSummaryQueryPort>;
  let createUseCaseMock: { execute: jest.Mock };
  let getSummaryUseCaseMock: { execute: jest.Mock };
  let deleteUseCaseMock: { execute: jest.Mock };
  let updateUseCaseMock: { execute: jest.Mock };
  let adjustBalanceUseCaseMock: { execute: jest.Mock };

  const mockUser = {
    id: 'user-ctrl-1',
    email: 'test@example.com',
  };

  beforeEach(async () => {
    accountsSummaryQueryMock = {
      listAccountsWithDetails: jest.fn(),
      getSummaryCalculationInputs: jest.fn(),
      getAccountEntrySums: jest.fn(),
      createBalanceTransaction: jest.fn(),
    };

    createUseCaseMock = {
      execute: jest.fn(),
    };

    getSummaryUseCaseMock = {
      execute: jest.fn(),
    };

    deleteUseCaseMock = {
      execute: jest.fn(),
    };

    updateUseCaseMock = {
      execute: jest.fn(),
    };

    adjustBalanceUseCaseMock = {
      execute: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AccountController],
      providers: [
        {
          provide: AccountsSummaryQueryPort,
          useValue: accountsSummaryQueryMock,
        },
        {
          provide: CreateAccountUseCase,
          useValue: createUseCaseMock,
        },
        {
          provide: GetAccountsSummaryUseCase,
          useValue: getSummaryUseCaseMock,
        },
        {
          provide: DeleteAccountUseCase,
          useValue: deleteUseCaseMock,
        },
        {
          provide: UpdateAccountUseCase,
          useValue: updateUseCaseMock,
        },
        {
          provide: AdjustAccountBalanceUseCase,
          useValue: adjustBalanceUseCaseMock,
        },
      ],
    }).compile();

    controller = module.get<AccountController>(AccountController);
  });

  describe('list', () => {
    it('delegates to AccountsSummaryQueryPort with omitted status', async () => {
      const expected = [
        {
          id: '1',
          name: 'Active Account',
          status: 'ACTIVE',
          capabilities: getAccountCapabilities({}),
          linkedCreditCardId: null,
        },
      ];
      accountsSummaryQueryMock.listAccountsWithDetails.mockResolvedValue(expected as never);

      const result = await controller.list(mockUser);

      expect(accountsSummaryQueryMock.listAccountsWithDetails).toHaveBeenCalledWith(
        'user-ctrl-1',
        undefined,
      );
      expect(result).toEqual(expected);
    });

    it('delegates to AccountsSummaryQueryPort with explicit status filter', async () => {
      accountsSummaryQueryMock.listAccountsWithDetails.mockResolvedValue([]);

      await controller.list(mockUser, 'ACTIVE');
      expect(accountsSummaryQueryMock.listAccountsWithDetails).toHaveBeenCalledWith(
        'user-ctrl-1',
        'ACTIVE',
      );

      await controller.list(mockUser, 'INACTIVE');
      expect(accountsSummaryQueryMock.listAccountsWithDetails).toHaveBeenCalledWith(
        'user-ctrl-1',
        'INACTIVE',
      );

      await controller.list(mockUser, 'ALL');
      expect(accountsSummaryQueryMock.listAccountsWithDetails).toHaveBeenCalledWith(
        'user-ctrl-1',
        'ALL',
      );
    });
  });

  describe('summary', () => {
    it('delegates summary request to GetAccountsSummaryUseCase', async () => {
      const summary = { netWorth: 1000, totalAssets: 1000, totalLiabilities: 0, accounts: [] };
      getSummaryUseCaseMock.execute.mockResolvedValue(summary);

      const result = await controller.summary(mockUser);

      expect(getSummaryUseCaseMock.execute).toHaveBeenCalledWith('user-ctrl-1');
      expect(result).toEqual(summary);
    });
  });

  describe('create', () => {
    it('delegates account creation to CreateAccountUseCase preserving payload', async () => {
      const dto = {
        name: 'Banco Atlas',
        type: AccountType.ASSET,
        currencyId: '22222222-2222-4222-8222-222222222222',
        isCashOrBank: true,
      };
      createUseCaseMock.execute.mockResolvedValue({ id: 'saved-id', ...dto });

      const result = await controller.create(mockUser, dto);

      expect(createUseCaseMock.execute).toHaveBeenCalledWith('user-ctrl-1', dto);
      expect(result.isCashOrBank).toBe(true);
      expect(result.name).toBe('Banco Atlas');
    });
  });

  describe('update', () => {
    it('should delegate status and details updates to UpdateAccountUseCase', async () => {
      updateUseCaseMock.execute.mockResolvedValue({ success: true });

      const dto = { name: 'Updated Name', status: AccountStatus.ACTIVE, isCashOrBank: false };
      const result = await controller.update(mockUser, 'acc-123', dto);

      expect(updateUseCaseMock.execute).toHaveBeenCalledWith('user-ctrl-1', 'acc-123', dto);
      expect(result).toEqual({ success: true });
    });
  });

  describe('adjustBalance', () => {
    it('should delegate balance adjustment to AdjustAccountBalanceUseCase', async () => {
      adjustBalanceUseCaseMock.execute.mockResolvedValue({
        success: true,
        message: 'Saldo ajustado exitosamente.',
      });

      const dto = { targetBalance: 5000, adjustmentType: 'CAPITAL' as const };
      const result = await controller.adjustBalance(mockUser, 'acc-123', dto);

      expect(adjustBalanceUseCaseMock.execute).toHaveBeenCalledWith('user-ctrl-1', 'acc-123', dto);
      expect(result).toEqual({ success: true, message: 'Saldo ajustado exitosamente.' });
    });
  });

  describe('delete', () => {
    it('should delegate deletion to DeleteAccountUseCase', async () => {
      deleteUseCaseMock.execute.mockResolvedValue({ success: true, action: 'DELETED' });

      const result = await controller.delete(mockUser, 'acc-123');

      expect(deleteUseCaseMock.execute).toHaveBeenCalledWith('user-ctrl-1', 'acc-123');
      expect(result).toEqual({ success: true, action: 'DELETED' });
    });
  });
});
