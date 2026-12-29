import { Injectable } from '@nestjs/common';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import { assertTransactionMutationAllowed } from '../helpers/transaction-guards.helper';

@Injectable()
export class DeleteTransactionUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly ledgerRepository: LedgerRepository,
    private readonly balanceUpdateService: BalanceUpdateService,
  ) {}

  async execute(userId: string, transactionId: string) {
    return this.txManager.runInTransaction(
      async () => {
        const transaction = await this.ledgerRepository.findTransactionById(transactionId, userId);

        if (!transaction || !transaction.id) {
          throw new EntityNotFoundException(`Transaction with ID ${transactionId} not found`);
        }

        await assertTransactionMutationAllowed(this.ledgerRepository, transaction);

        const txDate = transaction.accountingDate;
        const balanceChanges = transaction.entries.map((e) => ({
          accountId: e.accountId,
          debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
          creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
        }));

        await this.balanceUpdateService.updateBalances(userId, txDate, balanceChanges);
        await this.ledgerRepository.deleteTransaction(transaction.id, userId);

        return { id: transactionId, success: true };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
