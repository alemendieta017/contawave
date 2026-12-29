import { Injectable } from '@nestjs/common';
import { CommitmentDto } from '@sistema-contable/shared';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class DeleteCommitmentSettlementUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  async execute(userId: string, settlementId: string): Promise<CommitmentDto> {
    const commitmentId = await this.txManager.runInTransaction(
      async () => {
        const found =
          await this.commitmentRepository.findSettlementByIdWithCommitment(settlementId);

        if (!found || found.userId !== userId) {
          throw new EntityNotFoundException(`Liquidación con ID ${settlementId} no encontrada`);
        }

        const { settlement, commitmentId: targetCommitmentId } = found;
        const transactionId = settlement.transactionId;

        // 1. Eliminar físicamente la liquidación para liberar FKs ON DELETE RESTRICT
        await this.commitmentRepository.deleteSettlement(settlement.id);

        // 2. Eliminar físicamente el asiento del Libro Diario y revertir saldos en su fecha original
        await this.systemAccountService.deleteTransactionWithBalances(userId, transactionId);

        return targetCommitmentId;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
