import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { UpdatePeriodUseCase } from '@/periods/application/use-cases/update-period.use-case';
import { Period } from '@/periods/domain/models/period.model';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('UpdatePeriodUseCase', () => {
  const userId = 'user-1';
  const periodId = 'period-1';
  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let balanceUpdateMock: { propagateBalancesFromPeriod: jest.Mock };
  let txManagerMock: TransactionManager;
  let useCase: UpdatePeriodUseCase;

  beforeEach(() => {
    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn(async (p: Period) => p),
      saveMany: jest.fn(),
    };

    balanceUpdateMock = {
      propagateBalancesFromPeriod: jest.fn().mockResolvedValue(undefined),
    };

    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    useCase = new UpdatePeriodUseCase(
      periodRepoMock,
      balanceUpdateMock as unknown as BalanceUpdateService,
      txManagerMock,
    );
  });

  it('throws EntityNotFoundException when period does not exist for user', async () => {
    periodRepoMock.findByIdAndUser.mockResolvedValue(null);

    await expect(useCase.execute(userId, periodId, { status: 'CLOSED' })).rejects.toThrow(
      EntityNotFoundException,
    );
    expect(periodRepoMock.save).not.toHaveBeenCalled();
  });

  it('returns idempotently without saving or propagating when status is unchanged', async () => {
    const period = new Period(periodId, userId, '2026-08', '2026-08-01', '2026-08-31', 'OPEN');
    periodRepoMock.findByIdAndUser.mockResolvedValue(period);

    const result = await useCase.execute(userId, periodId, { status: 'OPEN' });

    expect(result).toEqual({
      id: periodId,
      userId,
      name: '2026-08',
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      status: 'OPEN',
    });
    expect(periodRepoMock.save).not.toHaveBeenCalled();
    expect(balanceUpdateMock.propagateBalancesFromPeriod).not.toHaveBeenCalled();
  });

  it('updates status from OPEN to CLOSED without balance propagation', async () => {
    const period = new Period(periodId, userId, '2026-08', '2026-08-01', '2026-08-31', 'OPEN');
    periodRepoMock.findByIdAndUser.mockResolvedValue(period);

    const result = await useCase.execute(userId, periodId, { status: 'CLOSED' });

    expect(result.status).toBe('CLOSED');
    expect(periodRepoMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: periodId, status: 'CLOSED' }),
    );
    expect(balanceUpdateMock.propagateBalancesFromPeriod).not.toHaveBeenCalled();
  });

  it('propagates balances forward when reopening a CLOSED period', async () => {
    const period = new Period(periodId, userId, '2026-08', '2026-08-01', '2026-08-31', 'CLOSED');
    periodRepoMock.findByIdAndUser.mockResolvedValue(period);

    const result = await useCase.execute(userId, periodId, { status: 'OPEN' });

    expect(result.status).toBe('OPEN');
    expect(periodRepoMock.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: periodId, status: 'OPEN' }),
    );
    expect(balanceUpdateMock.propagateBalancesFromPeriod).toHaveBeenCalledWith(userId, periodId);
  });
});
