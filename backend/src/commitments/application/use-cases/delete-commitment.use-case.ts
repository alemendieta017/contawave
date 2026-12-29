import { Injectable } from '@nestjs/common';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  calculateCommitmentDerived,
  calculateInstallmentDerived,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';

@Injectable()
export class DeleteCommitmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly systemAccountService: SystemAccountService,
  ) {}

  async execute(userId: string, commitmentId: string): Promise<{ success: boolean }> {
    await this.txManager.runInTransaction(
      async () => {
        const commitment = await this.commitmentRepository.findByIdWithDetails(
          commitmentId,
          userId,
        );

        if (!commitment) {
          throw new EntityNotFoundException(`Compromiso con ID ${commitmentId} no encontrado`);
        }

        const allSettlements = (commitment.installments || []).flatMap((i) => i.settlements || []);
        const derivedInsts = (commitment.installments || []).map((inst) => ({
          dueDate: inst.dueDate ? String(inst.dueDate) : null,
          ...calculateInstallmentDerived(inst),
        }));
        const derived = calculateCommitmentDerived(commitment.totalAmount, derivedInsts);

        if (allSettlements.length > 0 || derived.settledAmount > 0.0001) {
          throw new DomainValidationException(
            'No se puede eliminar un compromiso con movimientos registrados. Eliminá primero los cobros, pagos o condonaciones desde el detalle.',
          );
        }

        const initialTxId = commitment.initialTransactionId;
        await this.commitmentRepository.deleteCommitmentGraph(commitmentId, userId);
        await this.systemAccountService.deleteTransactionWithBalances(userId, initialTxId);
      },
      { isolation: 'SERIALIZABLE' },
    );

    return { success: true };
  }
}
