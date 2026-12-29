import { Injectable } from '@nestjs/common';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import {
  CreditCardStatementTouch,
  markClosedCreditCardStatementsForReview,
} from '../helpers/credit-card-review-trigger.helper';
import { CreditCardReviewPort } from '../ports/credit-card-review.port';
import { assertTransactionMutationAllowed } from '../helpers/transaction-guards.helper';

@Injectable()
export class DeleteTransactionUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly ledgerRepository: LedgerRepository,
    private readonly creditCardReviewPort: CreditCardReviewPort,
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
        const accountIds = Array.from(new Set(transaction.entries.map((e) => e.accountId)));
        const accountsList =
          accountIds.length > 0
            ? await this.ledgerRepository.findAccountsByIds(accountIds, userId)
            : [];
        const hasCreditCard = accountsList.some((a) => a.controlType === 'CREDIT_CARD');

        // Read cycle override BEFORE deleting transaction triggers ON DELETE CASCADE
        const overridePeriod = hasCreditCard
          ? await this.creditCardReviewPort.getCycleOverridePeriod(transaction.id)
          : null;

        const balanceChanges = transaction.entries.map((e) => ({
          accountId: e.accountId,
          debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
          creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
        }));

        await this.balanceUpdateService.updateBalances(userId, txDate, balanceChanges);
        await this.ledgerRepository.deleteTransaction(transaction.id, userId);

        if (hasCreditCard) {
          const cardTouches: CreditCardStatementTouch[] = accountsList.map((acc) => ({
            account: acc,
            accountingDate: txDate,
            overridePeriod,
          }));
          await markClosedCreditCardStatementsForReview(
            this.creditCardReviewPort,
            userId,
            cardTouches,
          );
        }

        return { id: transactionId, success: true };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
