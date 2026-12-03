import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DeleteLoanResponse } from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { AccountPeriodBalanceEntity } from '../../infrastructure/database/entities/account-period-balance.entity';
import { BudgetItemEntity } from '../../infrastructure/database/entities/budget-item.entity';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanChargeColumnEntity } from '../../infrastructure/database/entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { SystemAccountService } from '../commitments/system-account.service';

@Injectable()
export class DeleteLoanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
  ) {}

  async execute(userId: string, loanId: string): Promise<DeleteLoanResponse> {
    return this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const loan = await em.findOne(LoanEntity, {
        where: { id: loanId, userId },
        relations: ['installments', 'installments.allocations'],
      });

      if (!loan) {
        throw new NotFoundException(`Préstamo con ID ${loanId} no encontrado`);
      }

      const allAllocations = (loan.installments || []).flatMap((i) => i.allocations || []);
      if (allAllocations.length > 0) {
        throw new BadRequestException(
          'No se puede eliminar el préstamo mientras existan pagos de cuotas registrados. Eliminá primero esos pagos desde el detalle del préstamo.',
        );
      }

      const loanTransactions =
        (await em.find(TransactionEntity, {
          where: { userId, originModule: 'LOAN', originEntityId: loan.id },
        })) || [];

      const adjustmentTxs = loanTransactions.filter((tx) => tx.id !== loan.initialTransactionId);

      await em.delete(LoanInstallmentEntity, { loanId: loan.id });
      await em.delete(LoanChargeColumnEntity, { loanId: loan.id });
      await em.delete(LoanEntity, { id: loan.id, userId });

      await this.systemAccountService.deleteTransactionWithBalances(
        em,
        userId,
        loan.initialTransactionId,
      );

      for (const adjTx of adjustmentTxs) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, adjTx.id);
      }

      await em.delete(AccountPeriodBalanceEntity, { accountId: loan.liabilityAccountId });
      await em.delete(BudgetItemEntity, { accountId: loan.liabilityAccountId });
      await em.delete(AccountEntity, { id: loan.liabilityAccountId, userId });

      return { success: true, action: 'DELETED' };
    });
  }
}
