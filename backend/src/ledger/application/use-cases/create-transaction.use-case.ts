import { Injectable } from '@nestjs/common';
import { CreateTransactionRequest } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { Transaction } from '../../domain/models/ledger.model';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import { markClosedCreditCardStatementsForReview } from '../helpers/credit-card-review-trigger.helper';
import { CreditCardReviewPort } from '../ports/credit-card-review.port';
import {
  buildValidatedJournalEntries,
  collectCreditCardTouches,
  formatSavedTransactionResponse,
} from '../helpers/transaction-entry.helper';

@Injectable()
export class CreateTransactionUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly ledgerRepository: LedgerRepository,
    private readonly creditCardReviewPort: CreditCardReviewPort,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string, dto: CreateTransactionRequest) {
    if (!dto.entries || dto.entries.length < 2) {
      throw new DomainValidationException('Transaction must contain at least two entries');
    }

    // Run within a database transaction with SERIALIZABLE isolation to ensure ledger consistency
    return this.txManager.runInTransaction(
      async () => {
        const txDate = dto.accountingDate;
        await this.ensurePeriodService.ensurePeriod(userId, txDate.substring(0, 7));

        const rateMap = await this.userCurrencyService.getRateMapForUser(userId);
        const { journalEntries, accountsById: loadedAccountsById } =
          await buildValidatedJournalEntries(this.ledgerRepository, userId, dto.entries, rateMap);

        const transactionModel = new Transaction(
          undefined,
          userId,
          txDate,
          dto.description,
          journalEntries,
        );

        if (!transactionModel.isBalanced()) {
          throw new DomainValidationException(
            `Transaction is unbalanced by ${transactionModel.getDiscrepancy()}`,
          );
        }

        const savedTx = await this.ledgerRepository.saveTransaction(transactionModel);

        const balanceChanges = savedTx.entries.map((e) => ({
          accountId: e.accountId,
          debitDiff: e.entryType === 'DEBIT' ? Number(e.amountBase) : 0,
          creditDiff: e.entryType === 'CREDIT' ? Number(e.amountBase) : 0,
        }));

        await this.balanceUpdateService.updateBalances(userId, txDate, balanceChanges);

        const cardTouches = collectCreditCardTouches(savedTx.entries, loadedAccountsById, txDate);
        await markClosedCreditCardStatementsForReview(
          this.creditCardReviewPort,
          userId,
          cardTouches,
        );

        return formatSavedTransactionResponse(savedTx);
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
