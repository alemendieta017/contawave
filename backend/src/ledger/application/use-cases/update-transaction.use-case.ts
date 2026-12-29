import { Injectable } from '@nestjs/common';
import { CreateTransactionRequest } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { Transaction } from '../../domain/models/ledger.model';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import {
  buildValidatedJournalEntries,
  formatSavedTransactionResponse,
} from '../helpers/transaction-entry.helper';
import { assertTransactionMutationAllowed } from '../helpers/transaction-guards.helper';

@Injectable()
export class UpdateTransactionUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly ledgerRepository: LedgerRepository,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string, transactionId: string, dto: CreateTransactionRequest) {
    if (!dto.entries || dto.entries.length < 2) {
      throw new DomainValidationException('Transaction must contain at least two entries');
    }

    // Run within a database transaction with SERIALIZABLE isolation to ensure ledger consistency
    return this.txManager.runInTransaction(
      async () => {
        const originalTx = await this.ledgerRepository.findTransactionById(transactionId, userId);

        if (!originalTx || !originalTx.id) {
          throw new EntityNotFoundException(`Transaction with ID ${transactionId} not found`);
        }

        await assertTransactionMutationAllowed(this.ledgerRepository, originalTx);

        const oldTxDate = originalTx.accountingDate;
        const newTxDate = dto.accountingDate;
        await this.ensurePeriodService.ensurePeriod(userId, newTxDate.substring(0, 7));

        // Subtract old balances
        const oldBalanceChanges = originalTx.entries.map((e) => ({
          accountId: e.accountId,
          debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
          creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
        }));

        await this.balanceUpdateService.updateBalances(userId, oldTxDate, oldBalanceChanges);

        const rateMap = await this.userCurrencyService.getRateMapForUser(userId);
        const journalEntries = await buildValidatedJournalEntries(
          this.ledgerRepository,
          userId,
          dto.entries,
          rateMap,
        );

        const transactionModel = new Transaction(
          originalTx.id,
          userId,
          newTxDate,
          dto.description,
          journalEntries,
        );

        if (!transactionModel.isBalanced()) {
          throw new DomainValidationException(
            `Transaction is unbalanced by ${transactionModel.getDiscrepancy()}`,
          );
        }

        const savedTx = await this.ledgerRepository.rebuildTransactionEntries(
          userId,
          originalTx.id,
          journalEntries,
          dto.description,
          newTxDate,
        );

        const newBalanceChanges = savedTx.entries.map((e) => ({
          accountId: e.accountId,
          debitDiff: e.entryType === 'DEBIT' ? Number(e.amountBase) : 0,
          creditDiff: e.entryType === 'CREDIT' ? Number(e.amountBase) : 0,
        }));

        await this.balanceUpdateService.updateBalances(userId, newTxDate, newBalanceChanges);

        return formatSavedTransactionResponse(savedTx);
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
