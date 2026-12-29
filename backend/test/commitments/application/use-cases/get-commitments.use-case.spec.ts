import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { Commitment, CommitmentInstallment } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('GetCommitmentsUseCase', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const commitmentId = '22222222-2222-4222-8222-222222222222';

  let commitmentRepository: jest.Mocked<CommitmentRepository>;
  let useCase: GetCommitmentsUseCase;

  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-11-16T01:30:00.000Z'));

    commitmentRepository = {
      findAllByUserWithDetails: jest.fn(),
      findByIdWithDetails: jest.fn(),
    } as unknown as jest.Mocked<CommitmentRepository>;

    useCase = new GetCommitmentsUseCase(commitmentRepository);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('lists commitments with derived statuses and KPIs respecting timezoneOffset', async () => {
    // At 2026-11-16T01:30:00Z, offset 180 (UTC-3) is 2026-11-15 local
    commitmentRepository.findAllByUserWithDetails.mockResolvedValue([
      new Commitment(
        commitmentId,
        userId,
        'contact-1',
        'INFLOW',
        'CATEGORY',
        'Honorarios',
        null,
        500,
        'cat-1',
        null,
        'ctrl-ar',
        'tx-1',
        new Date('2026-11-01T10:00:00.000Z'),
        [new CommitmentInstallment('inst-1', commitmentId, 1, '2026-11-15', 500, [])],
        'Cliente Uno',
        'Honorarios',
      ),
    ]);

    const res = await useCase.list(userId, 180);

    expect(commitmentRepository.findAllByUserWithDetails).toHaveBeenCalledWith(userId);
    expect(res.commitments).toHaveLength(1);
    expect(res.commitments[0].status).toBe('PENDING');
    expect(res.kpis).toEqual(
      expect.objectContaining({
        receivableTotal: 500,
        payableTotal: 0,
        netBalance: 500,
        overdueReceivableCount: 0,
      }),
    );
  });

  it('returns commitment DTO by ID', async () => {
    commitmentRepository.findByIdWithDetails.mockResolvedValue(
      new Commitment(
        commitmentId,
        userId,
        'contact-1',
        'OUTFLOW',
        'CATEGORY',
        'Alquiler',
        null,
        800,
        'cat-exp',
        null,
        'ctrl-ap',
        'tx-2',
        new Date('2026-11-01T10:00:00.000Z'),
        [new CommitmentInstallment('inst-2', commitmentId, 1, '2026-11-10', 800, [])],
      ),
    );

    const dto = await useCase.getById(userId, commitmentId, 180);

    expect(commitmentRepository.findByIdWithDetails).toHaveBeenCalledWith(commitmentId, userId);
    expect(dto.id).toBe(commitmentId);
    expect(dto.status).toBe('OVERDUE');
  });

  it('throws EntityNotFoundException when commitment is not found', async () => {
    commitmentRepository.findByIdWithDetails.mockResolvedValue(null);

    await expect(useCase.getById(userId, commitmentId)).rejects.toThrow(EntityNotFoundException);
  });
});
