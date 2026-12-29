import { Injectable } from '@nestjs/common';
import { DeleteLoanResponse } from '@sistema-contable/shared';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { LoanRepository } from '../../domain/repositories/loan.repository';

@Injectable()
export class DeleteLoanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly loanRepository: LoanRepository,
    private readonly systemAccountService: SystemAccountService,
  ) {}

  async execute(userId: string, loanId: string): Promise<DeleteLoanResponse> {
    return this.txManager.runInTransaction(
      async () => {
        const loan = await this.loanRepository.findById(loanId, userId);

        if (!loan) {
          throw new EntityNotFoundException(`Préstamo con ID ${loanId} no encontrado`);
        }

        const allAllocations = (loan.installments || []).flatMap((i) => i.allocations || []);
        if (allAllocations.length > 0) {
          throw new DomainValidationException(
            'No se puede eliminar el préstamo mientras existan pagos de cuotas registrados. Eliminá primero esos pagos desde el detalle del préstamo.',
          );
        }

        const loanTransactions = await this.loanRepository.findLoanTransactionRefs(userId, loan.id);
        const adjustmentTxs = loanTransactions.filter((tx) => tx.id !== loan.initialTransactionId);

        await this.loanRepository.deleteLoanGraph(
          userId,
          loan.id,
          loan.liabilityAccountId,
          async () => {
            await this.systemAccountService.deleteTransactionWithBalances(
              userId,
              loan.initialTransactionId,
            );

            for (const adjTx of adjustmentTxs) {
              await this.systemAccountService.deleteTransactionWithBalances(userId, adjTx.id);
            }
          },
        );

        return { success: true, action: 'DELETED' };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
