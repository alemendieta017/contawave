import { Test, TestingModule } from '@nestjs/testing';
import { CurrencySummary } from '@sistema-contable/shared';
import { User } from '@/auth/domain/models/user.model';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CurrencyController } from '@/currencies/infrastructure/http/currency.controller';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('CurrencyController', () => {
  let controller: CurrencyController;
  let userCurrencyServiceMock: {
    getCurrenciesForUser: jest.Mock;
    upsertUserRate: jest.Mock;
  };

  const mockUser: User = {
    id: 'user-cur-1',
    fullName: 'Test User',
    email: 'test@contawave.dev',
    passwordHash: 'hashed',
    googleId: null,
    avatarUrl: null,
    isOnboarded: true,
    baseCurrencyId: 'cur-pyg',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  beforeEach(async () => {
    userCurrencyServiceMock = {
      getCurrenciesForUser: jest.fn(),
      upsertUserRate: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CurrencyController],
      providers: [
        {
          provide: UserCurrencyService,
          useValue: userCurrencyServiceMock,
        },
      ],
    }).compile();

    controller = module.get<CurrencyController>(CurrencyController);
  });

  describe('list', () => {
    it('delegates to UserCurrencyService.getCurrenciesForUser with current user id', async () => {
      const summaries: CurrencySummary[] = [
        {
          id: 'cur-pyg',
          code: 'PYG',
          name: 'Guaraní',
          symbol: '₲',
          decimalPlaces: 0,
          isBase: true,
          rateToBase: 1,
        },
      ];
      userCurrencyServiceMock.getCurrenciesForUser.mockResolvedValue(summaries);

      const result = await controller.list(mockUser);

      expect(userCurrencyServiceMock.getCurrenciesForUser).toHaveBeenCalledWith('user-cur-1');
      expect(result).toEqual(summaries);
    });
  });

  describe('updateRate', () => {
    it('delegates to UserCurrencyService.upsertUserRate and returns updated summary', async () => {
      const updated: CurrencySummary = {
        id: 'cur-usd',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
        decimalPlaces: 2,
        isBase: false,
        rateToBase: 7600,
      };
      userCurrencyServiceMock.upsertUserRate.mockResolvedValue(updated);

      const result = await controller.updateRate(mockUser, 'cur-usd', { rateToBase: 7600 });

      expect(userCurrencyServiceMock.upsertUserRate).toHaveBeenCalledWith(
        'user-cur-1',
        'cur-usd',
        7600,
      );
      expect(result).toEqual(updated);
    });

    it('propagates domain validation errors from UserCurrencyService', async () => {
      userCurrencyServiceMock.upsertUserRate.mockRejectedValue(
        new DomainValidationException('Invalid rate'),
      );

      await expect(controller.updateRate(mockUser, 'cur-pyg', { rateToBase: 5 })).rejects.toThrow(
        DomainValidationException,
      );
    });
  });
});
