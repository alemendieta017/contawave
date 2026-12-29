import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { UpdatePeriodUseCase } from '@/periods/application/use-cases/update-period.use-case';
import { Period } from '@/periods/domain/models/period.model';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { PeriodController } from '@/periods/infrastructure/http/period.controller';

describe('PeriodController', () => {
  let controller: PeriodController;
  let ensurePeriodServiceMock: { execute: jest.Mock };
  let updatePeriodUseCaseMock: { execute: jest.Mock };
  let periodRepoMock: jest.Mocked<PeriodRepository>;

  const mockUser = { id: 'user-period-1' };

  beforeEach(async () => {
    ensurePeriodServiceMock = { execute: jest.fn() };
    updatePeriodUseCaseMock = { execute: jest.fn() };
    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn(),
      saveMany: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PeriodController],
      providers: [
        { provide: EnsurePeriodService, useValue: ensurePeriodServiceMock },
        { provide: UpdatePeriodUseCase, useValue: updatePeriodUseCaseMock },
        { provide: PeriodRepository, useValue: periodRepoMock },
      ],
    }).compile();

    controller = module.get<PeriodController>(PeriodController);
  });

  describe('listPeriods', () => {
    it('maps domain periods from PeriodRepository to PeriodResponse[]', async () => {
      periodRepoMock.findAllByUserOrdered.mockResolvedValue([
        new Period('p-1', mockUser.id, '2026-01', '2026-01-01', '2026-01-31', 'CLOSED'),
        new Period('p-2', mockUser.id, '2026-02', '2026-02-01', '2026-02-28', 'OPEN'),
      ]);

      const result = await controller.listPeriods(mockUser);

      expect(periodRepoMock.findAllByUserOrdered).toHaveBeenCalledWith('user-period-1');
      expect(result).toEqual([
        {
          id: 'p-1',
          name: '2026-01',
          startDate: '2026-01-01',
          endDate: '2026-01-31',
          status: 'CLOSED',
          userId: 'user-period-1',
        },
        {
          id: 'p-2',
          name: '2026-02',
          startDate: '2026-02-01',
          endDate: '2026-02-28',
          status: 'OPEN',
          userId: 'user-period-1',
        },
      ]);
    });
  });

  describe('ensurePeriod', () => {
    it('validates body via Zod and delegates to EnsurePeriodService.execute', async () => {
      const expected = {
        id: 'p-8',
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
        userId: mockUser.id,
        created: true,
      };
      ensurePeriodServiceMock.execute.mockResolvedValue(expected);

      const result = await controller.ensurePeriod(mockUser, { period: '2026-08' });

      expect(ensurePeriodServiceMock.execute).toHaveBeenCalledWith('user-period-1', {
        period: '2026-08',
      });
      expect(result).toEqual(expected);
    });

    it('throws BadRequestException when body fails EnsurePeriodRequestSchema', async () => {
      await expect(controller.ensurePeriod(mockUser, { period: 'invalid' })).rejects.toThrow(
        BadRequestException,
      );
      expect(ensurePeriodServiceMock.execute).not.toHaveBeenCalled();
    });
  });

  describe('updatePeriod', () => {
    it('validates body via Zod and delegates to UpdatePeriodUseCase.execute', async () => {
      const expected = {
        id: 'p-1',
        name: '2026-01',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        status: 'CLOSED',
        userId: mockUser.id,
      };
      updatePeriodUseCaseMock.execute.mockResolvedValue(expected);

      const result = await controller.updatePeriod(mockUser, 'p-1', { status: 'CLOSED' });

      expect(updatePeriodUseCaseMock.execute).toHaveBeenCalledWith('user-period-1', 'p-1', {
        status: 'CLOSED',
      });
      expect(result).toEqual(expected);
    });

    it('throws BadRequestException when body fails UpdatePeriodRequestSchema', async () => {
      await expect(controller.updatePeriod(mockUser, 'p-1', { status: 'UNKNOWN' })).rejects.toThrow(
        BadRequestException,
      );
      expect(updatePeriodUseCaseMock.execute).not.toHaveBeenCalled();
    });
  });
});
