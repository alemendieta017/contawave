import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { User } from '@/auth/domain/models/user.model';
import { CompleteOnboardingUseCase } from '@/onboarding/application/use-cases/complete-onboarding.use-case';
import { OnboardingController } from '@/onboarding/infrastructure/http/onboarding.controller';

describe('OnboardingController', () => {
  let controller: OnboardingController;
  let completeOnboardingUseCase: { execute: jest.Mock };

  const user = { id: 'user-onb-1' } as User;

  beforeEach(async () => {
    completeOnboardingUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OnboardingController],
      providers: [
        {
          provide: CompleteOnboardingUseCase,
          useValue: completeOnboardingUseCase,
        },
      ],
    }).compile();

    controller = module.get<OnboardingController>(OnboardingController);
  });

  it('validates payload with CompleteOnboardingRequestSchema and throws BadRequestException with issues on invalid input', async () => {
    await expect(
      controller.complete(user, { baseCurrencyId: 'not-a-uuid', accounts: [] }),
    ).rejects.toThrow(BadRequestException);

    try {
      await controller.complete(user, { baseCurrencyId: 'not-a-uuid', accounts: [] });
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      const response = (err as BadRequestException).getResponse() as {
        message: string;
        issues: unknown[];
      };
      expect(response.message).toBeTruthy();
      expect(Array.isArray(response.issues)).toBe(true);
      expect(response.issues.length).toBeGreaterThan(0);
    }

    expect(completeOnboardingUseCase.execute).not.toHaveBeenCalled();
  });

  it('delegates parsed valid onboarding payload to CompleteOnboardingUseCase', async () => {
    const validPayload = {
      baseCurrencyId: '11111111-1111-4111-8111-111111111111',
      accounts: [
        {
          name: 'Efectivo',
          currencyId: '11111111-1111-4111-8111-111111111111',
          initialBalance: 50000,
        },
      ],
      creditCards: [],
    };
    const expectedResponse = { success: true, accountsCreated: 1 };
    completeOnboardingUseCase.execute.mockResolvedValue(expectedResponse);

    const result = await controller.complete(user, validPayload);

    expect(completeOnboardingUseCase.execute).toHaveBeenCalledWith(
      'user-onb-1',
      validPayload,
      undefined,
    );
    expect(result).toEqual(expectedResponse);
  });
});
