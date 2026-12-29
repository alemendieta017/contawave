import { DeleteCommitmentUseCase } from '@/commitments/application/use-cases/delete-commitment.use-case';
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

describe('DeleteCommitmentUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';

  it('blocks deletion of settled commitments and deletes unsettled commitments cleanly without orphans', async () => {
    let hasSettlement = true;
    const callOrder: string[] = [];

    const commitmentRepoMock = {
      findByIdWithDetails: jest.fn(async (id: string) => {
        if (id === 'missing') return null;
        return new Commitment(
          'com-4',
          userId,
          contactId,
          'INFLOW',
          'CATEGORY',
          'Venta crédito',
          null,
          1000,
          'cat-1',
          null,
          arAccountId,
          'tx-init-4',
          new Date(),
          [
            new CommitmentInstallment(
              'inst-4',
              'com-4',
              1,
              '2026-08-30',
              1000,
              hasSettlement
                ? [
                    new CommitmentSettlement(
                      'set-1',
                      'inst-4',
                      'tx-set-1',
                      'je-1',
                      'CASH',
                      400,
                      '2026-08-15',
                    ),
                  ]
                : [],
            ),
          ],
        );
      }),
      deleteCommitmentGraph: jest.fn(async () => {
        callOrder.push('delete-commitment-graph');
      }),
    } as unknown as CommitmentRepository;

    const systemAccountServiceMock = {
      deleteTransactionWithBalances: jest.fn(async () => {
        callOrder.push('delete-tx');
      }),
    } as unknown as SystemAccountService;

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const useCase = new DeleteCommitmentUseCase(
      txManagerMock,
      commitmentRepoMock,
      systemAccountServiceMock,
    );

    await expect(useCase.execute(userId, 'missing')).rejects.toThrow(EntityNotFoundException);

    // Blocked while settlement exists
    await expect(useCase.execute(userId, 'com-4')).rejects.toThrow(DomainValidationException);

    // Now commitment has 0 settlements and deletes cleanly without orphans
    hasSettlement = false;
    const delRes = await useCase.execute(userId, 'com-4');
    expect(delRes).toEqual({ success: true });
    expect(commitmentRepoMock.deleteCommitmentGraph).toHaveBeenCalledWith('com-4', userId);
    expect(systemAccountServiceMock.deleteTransactionWithBalances).toHaveBeenCalledWith(
      userId,
      'tx-init-4',
    );
    expect(callOrder).toEqual(['delete-commitment-graph', 'delete-tx']);
  });
});
