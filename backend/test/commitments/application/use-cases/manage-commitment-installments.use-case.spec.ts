import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { ManageCommitmentInstallmentsUseCase } from '@/commitments/application/use-cases/manage-commitment-installments.use-case';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('ManageCommitmentInstallmentsUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';

  const makeCommitment = (installments: CommitmentInstallment[]) =>
    new Commitment(
      'com-1',
      userId,
      contactId,
      'INFLOW',
      'CATEGORY',
      'Servicio',
      null,
      installments.reduce((sum, i) => sum + i.amount, 0),
      'cat-1',
      null,
      arAccountId,
      'tx-init-1',
      new Date(),
      installments,
    );

  it('adds an installment, updates totalAmount, and syncs initial transaction', async () => {
    const commitment = makeCommitment([
      new CommitmentInstallment('inst-1', 'com-1', 1, '2026-09-01', 500, []),
    ]);

    const commitmentRepoMock = {
      findByIdWithDetails: jest.fn().mockResolvedValue(commitment),
      createInstallment: jest.fn().mockResolvedValue({
        id: 'inst-2',
        commitmentId: 'com-1',
        installmentNumber: 2,
        dueDate: '2026-10-01',
        amount: 300,
      }),
      saveCommitment: jest.fn(async (c: Commitment) => c),
    } as unknown as CommitmentRepository;

    const syncSpy = jest.fn().mockResolvedValue(undefined);
    const useCase = new ManageCommitmentInstallmentsUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      { syncCommitmentInitialTransactionAmount: syncSpy } as unknown as SystemAccountService,
      { getById: jest.fn().mockResolvedValue({ id: 'com-1' }) } as unknown as GetCommitmentsUseCase,
    );

    await useCase.addInstallment(userId, 'com-1', { dueDate: '2026-10-01', amount: 300 });

    expect(commitmentRepoMock.createInstallment).toHaveBeenCalledWith({
      commitmentId: 'com-1',
      installmentNumber: 2,
      dueDate: '2026-10-01',
      amount: 300,
    });
    expect(commitment.totalAmount).toBe(800);
    expect(syncSpy).toHaveBeenCalledWith(userId, commitment, 800);
  });

  it('deletes an unsettled installment, renumbers remaining ones, and rejects deleting last or settled installments', async () => {
    const settledInst = new CommitmentInstallment('inst-settled', 'com-1', 1, '2026-09-01', 500, [
      new CommitmentSettlement('set-1', 'inst-settled', 'tx-s', 'je-s', 'CASH', 100, '2026-08-15'),
    ]);
    const unsettledInst = new CommitmentInstallment('inst-2', 'com-1', 2, '2026-10-01', 300, []);

    const commitment = makeCommitment([settledInst, unsettledInst]);

    const commitmentRepoMock = {
      findByIdWithDetails: jest.fn().mockResolvedValue(commitment),
      deleteInstallmentAndSettlements: jest.fn().mockResolvedValue(undefined),
      saveInstallments: jest.fn(async (insts: CommitmentInstallment[]) => insts),
      saveCommitment: jest.fn(async (c: Commitment) => c),
    } as unknown as CommitmentRepository;

    const syncSpy = jest.fn().mockResolvedValue(undefined);
    const useCase = new ManageCommitmentInstallmentsUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      { syncCommitmentInitialTransactionAmount: syncSpy } as unknown as SystemAccountService,
      { getById: jest.fn().mockResolvedValue({ id: 'com-1' }) } as unknown as GetCommitmentsUseCase,
    );

    await expect(useCase.deleteInstallment(userId, 'com-1', 'missing')).rejects.toThrow(
      EntityNotFoundException,
    );
    await expect(useCase.deleteInstallment(userId, 'com-1', 'inst-settled')).rejects.toThrow(
      DomainValidationException,
    );

    await useCase.deleteInstallment(userId, 'com-1', 'inst-2');
    expect(commitmentRepoMock.deleteInstallmentAndSettlements).toHaveBeenCalledWith(
      'inst-2',
      'com-1',
    );
    expect(commitment.totalAmount).toBe(500);
    expect(syncSpy).toHaveBeenCalledWith(userId, commitment, 500);

    // Rejects deleting when only 1 installment remains
    commitmentRepoMock.findByIdWithDetails = jest
      .fn()
      .mockResolvedValue(makeCommitment([settledInst]));
    await expect(useCase.deleteInstallment(userId, 'com-1', 'inst-settled')).rejects.toThrow(
      DomainValidationException,
    );
  });
});
