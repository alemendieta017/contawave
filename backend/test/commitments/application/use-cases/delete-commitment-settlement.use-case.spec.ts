import { DeleteCommitmentSettlementUseCase } from '@/commitments/application/use-cases/delete-commitment-settlement.use-case';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { CommitmentSettlement } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('DeleteCommitmentSettlementUseCase', () => {
  const userId = 'user-1';

  it('deletes a settlement cleanly before deleting its ledger transaction', async () => {
    const callOrder: string[] = [];

    const commitmentRepoMock = {
      findSettlementByIdWithCommitment: jest.fn(async (id: string) => {
        if (id === 'missing') return null;
        return {
          settlement: new CommitmentSettlement(
            'set-1',
            'inst-4',
            'tx-set-1',
            'je-1',
            'CASH',
            400,
            '2026-08-15',
          ),
          commitmentId: 'com-4',
          userId,
        };
      }),
      deleteSettlement: jest.fn(async () => {
        callOrder.push('delete-settlement');
      }),
    } as unknown as CommitmentRepository;

    const systemAccountServiceMock = {
      deleteTransactionWithBalances: jest.fn(async () => {
        callOrder.push('delete-tx');
      }),
    } as unknown as SystemAccountService;

    const deleteSettlementUseCase = new DeleteCommitmentSettlementUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      systemAccountServiceMock,
      { getById: jest.fn().mockResolvedValue({ id: 'com-4' }) } as unknown as GetCommitmentsUseCase,
    );

    await expect(deleteSettlementUseCase.execute(userId, 'missing')).rejects.toThrow(
      EntityNotFoundException,
    );

    await deleteSettlementUseCase.execute(userId, 'set-1');
    expect(commitmentRepoMock.deleteSettlement).toHaveBeenCalledWith('set-1');
    expect(systemAccountServiceMock.deleteTransactionWithBalances).toHaveBeenCalledWith(
      userId,
      'tx-set-1',
    );
    expect(callOrder).toEqual(['delete-settlement', 'delete-tx']);
  });
});
