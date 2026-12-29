import { Test, TestingModule } from '@nestjs/testing';
import {
  DangerZoneAction,
  DELETE_ACCOUNT_PHRASE,
  FACTORY_RESET_PHRASE,
} from '@sistema-contable/shared';
import type { Response } from 'express';
import { User } from '@/auth/domain/models/user.model';
import {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
} from '@/auth/infrastructure/http/helpers/auth-cookie.helper';
import { DeleteUserAccountUseCase } from '@/settings/application/use-cases/delete-account.use-case';
import { FactoryResetUseCase } from '@/settings/application/use-cases/factory-reset.use-case';
import { DangerZoneController } from '@/settings/infrastructure/http/danger-zone.controller';

describe('DangerZoneController', () => {
  let controller: DangerZoneController;
  let factoryResetUseCase: { execute: jest.Mock };
  let deleteAccountUseCase: { execute: jest.Mock };

  const user = { id: 'user-dz-1', email: 'dz@example.com' } as User;

  beforeEach(async () => {
    factoryResetUseCase = { execute: jest.fn() };
    deleteAccountUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DangerZoneController],
      providers: [
        { provide: FactoryResetUseCase, useValue: factoryResetUseCase },
        { provide: DeleteUserAccountUseCase, useValue: deleteAccountUseCase },
      ],
    }).compile();

    controller = module.get<DangerZoneController>(DangerZoneController);
  });

  it('delegates resetData to FactoryResetUseCase', async () => {
    const dto = {
      confirmationPhrase: FACTORY_RESET_PHRASE as typeof FACTORY_RESET_PHRASE,
      currentPassword: 'secret',
    };
    const expected = {
      success: true,
      action: DangerZoneAction.FACTORY_RESET,
      message: 'Datos reiniciados',
    };
    factoryResetUseCase.execute.mockResolvedValue(expected);

    const result = await controller.resetData(user, dto);

    expect(factoryResetUseCase.execute).toHaveBeenCalledWith(user, dto);
    expect(result).toEqual(expected);
  });

  it('delegates deleteAccount to DeleteUserAccountUseCase and clears the refresh cookie', async () => {
    const dto = {
      confirmationPhrase: DELETE_ACCOUNT_PHRASE as typeof DELETE_ACCOUNT_PHRASE,
      currentPassword: 'secret',
    };
    const expected = {
      success: true,
      action: DangerZoneAction.DELETE_ACCOUNT,
      message: 'Cuenta eliminada',
    };
    deleteAccountUseCase.execute.mockResolvedValue(expected);
    const resMock = {
      clearCookie: jest.fn(),
    } as unknown as Response;

    const result = await controller.deleteAccount(user, dto, resMock);

    expect(deleteAccountUseCase.execute).toHaveBeenCalledWith(user, dto);
    expect(resMock.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.objectContaining({
        httpOnly: true,
        path: REFRESH_COOKIE_PATH,
      }),
    );
    expect(result).toEqual(expected);
  });

  it('does not clear refresh cookie if DeleteUserAccountUseCase throws', async () => {
    deleteAccountUseCase.execute.mockRejectedValue(new Error('Reauth failed'));
    const resMock = {
      clearCookie: jest.fn(),
    } as unknown as Response;

    await expect(
      controller.deleteAccount(
        user,
        {
          confirmationPhrase: DELETE_ACCOUNT_PHRASE as typeof DELETE_ACCOUNT_PHRASE,
          currentPassword: 'bad',
        },
        resMock,
      ),
    ).rejects.toThrow('Reauth failed');
    expect(resMock.clearCookie).not.toHaveBeenCalled();
  });
});
