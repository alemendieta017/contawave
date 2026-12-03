import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CommitmentDto } from '@sistema-contable/shared';
import { CommitmentSettlementEntity } from '../../infrastructure/database/entities/commitment-settlement.entity';
import { SystemAccountService } from './system-account.service';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class DeleteCommitmentSettlementUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  async execute(userId: string, settlementId: string): Promise<CommitmentDto> {
    const commitmentId = await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const settlement = await em.findOne(CommitmentSettlementEntity, {
        where: { id: settlementId },
        relations: ['installment', 'installment.commitment'],
      });

      if (!settlement || settlement.installment?.commitment?.userId !== userId) {
        throw new NotFoundException(`Liquidación con ID ${settlementId} no encontrada`);
      }

      const targetCommitmentId = settlement.installment.commitmentId;
      const transactionId = settlement.transactionId;

      // 1. Eliminar físicamente la liquidación para liberar FKs ON DELETE RESTRICT
      await em.delete(CommitmentSettlementEntity, { id: settlement.id });

      // 2. Eliminar físicamente el asiento del Libro Diario y revertir saldos en su fecha original
      await this.systemAccountService.deleteTransactionWithBalances(em, userId, transactionId);

      return targetCommitmentId;
    });

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
