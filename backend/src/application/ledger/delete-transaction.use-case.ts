import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { assertTransactionMutationAllowed } from './transaction-guards';
import {
  CreditCardStatementTouch,
  markClosedCreditCardStatementsForReview,
} from './credit-card-review-trigger';

@Injectable()
export class DeleteTransactionUseCase {
  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactionRepository: Repository<TransactionEntity>,
    private readonly dataSource: DataSource,
    private readonly balanceUpdateService: BalanceUpdateService,
  ) {}

  async execute(userId: string, transactionId: string) {
    return this.dataSource.transaction('SERIALIZABLE', async (entityManager) => {
      const transaction = await entityManager.findOne(TransactionEntity, {
        where: { id: transactionId, userId },
        relations: ['entries'],
      });

      if (!transaction) {
        throw new NotFoundException(`Transaction with ID ${transactionId} not found`);
      }

      await assertTransactionMutationAllowed(entityManager, transaction);

      // 1. Call balance-update.service to subtract debits/credits
      const txDate = transaction.accountingDate;
      const accountIds = Array.from(new Set(transaction.entries.map((e) => e.accountId)));
      const accountsList =
        accountIds.length > 0 && typeof entityManager.find === 'function'
          ? (await entityManager.find(AccountEntity, {
              where: { id: In(accountIds), userId },
            })) || []
          : [];
      const hasCreditCard = accountsList.some((a) => a.controlType === 'CREDIT_CARD');
      // Read cycle override BEFORE entityManager.remove triggers ON DELETE CASCADE
      const existingOverride =
        hasCreditCard && typeof entityManager.findOne === 'function'
          ? await entityManager.findOne(CreditCardTransactionCycleOverrideEntity, {
              where: { transactionId: transaction.id },
            })
          : null;

      const balanceChanges = transaction.entries.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
      }));

      await this.balanceUpdateService.updateBalances(entityManager, userId, txDate, balanceChanges);

      await entityManager.remove(TransactionEntity, transaction);

      if (hasCreditCard) {
        const cardTouches: CreditCardStatementTouch[] = accountsList.map((acc) => ({
          account: acc,
          accountingDate: txDate,
          overridePeriod: existingOverride?.targetStatementPeriod || null,
        }));
        await markClosedCreditCardStatementsForReview(entityManager, userId, cardTouches);
      }

      return { id: transactionId, success: true };
    });
  }
}
