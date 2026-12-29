import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { RescheduleCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/reschedule-commitment-installment.use-case';
import { Commitment, CommitmentInstallment } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('RescheduleCommitmentInstallmentUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';

  it('reschedules dueDate (including null) and syncs initial tx when amount changes', async () => {
    const syncSpy = jest.fn().mockResolvedValue(undefined);
    const installment = new CommitmentInstallment('inst-3', 'com-3', 1, '2026-08-20', 200, []);
    const commitment = new Commitment(
      'com-3',
      userId,
      contactId,
      'INFLOW',
      'CATEGORY',
      'Servicio',
      null,
      500,
      'cat-1',
      null,
      arAccountId,
      'tx-init-3',
    );

    const commitmentRepoMock = {
      findInstallmentByIdWithDetails: jest.fn(async () => ({ installment, commitment })),
      findInstallmentsByCommitment: jest.fn(async () => [
        new CommitmentInstallment('inst-3', 'com-3', 1, null, 350, []),
        new CommitmentInstallment('inst-4', 'com-3', 2, '2026-09-20', 300, []),
      ]),
      saveInstallment: jest.fn(async (inst: CommitmentInstallment) => inst),
      saveCommitment: jest.fn(async (c: Commitment) => c),
    } as unknown as CommitmentRepository;

    const rescheduleUseCase = new RescheduleCommitmentInstallmentUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      { syncCommitmentInitialTransactionAmount: syncSpy } as unknown as SystemAccountService,
      { getById: jest.fn().mockResolvedValue({ id: 'com-3' }) } as unknown as GetCommitmentsUseCase,
    );

    await rescheduleUseCase.execute(userId, 'inst-3', { dueDate: null, amount: 350 });

    expect(installment.dueDate).toBeNull();
    expect(installment.amount).toBe(350);
    expect(commitment.totalAmount).toBe(650);
    expect(syncSpy).toHaveBeenCalledWith(userId, commitment, 650);
  });
});
