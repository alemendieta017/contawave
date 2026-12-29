import { Test, TestingModule } from '@nestjs/testing';
import { User } from '@/auth/domain/models/user.model';
import { GetDashboardSummaryUseCase } from '@/dashboard/application/use-cases/get-dashboard-summary.use-case';
import { DashboardController } from '@/dashboard/infrastructure/http/dashboard.controller';

describe('DashboardController', () => {
  let controller: DashboardController;
  let getDashboardSummaryUseCase: { execute: jest.Mock };

  const user = { id: 'user-dash-1' } as User;

  beforeEach(async () => {
    getDashboardSummaryUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        {
          provide: GetDashboardSummaryUseCase,
          useValue: getDashboardSummaryUseCase,
        },
      ],
    }).compile();

    controller = module.get<DashboardController>(DashboardController);
  });

  it('delegates getSummary with default timezoneOffset 0 when omitted', async () => {
    const expected = { netWorth: 12000 };
    getDashboardSummaryUseCase.execute.mockResolvedValue(expected);

    const result = await controller.getSummary(user, '2026-06');

    expect(getDashboardSummaryUseCase.execute).toHaveBeenCalledWith('user-dash-1', '2026-06', 0);
    expect(result).toEqual(expected);
  });

  it('parses numeric timezoneOffset query parameter cleanly', async () => {
    getDashboardSummaryUseCase.execute.mockResolvedValue({ netWorth: 500 });

    await controller.getSummary(user, undefined, '-180');

    expect(getDashboardSummaryUseCase.execute).toHaveBeenCalledWith('user-dash-1', undefined, -180);
  });
});
