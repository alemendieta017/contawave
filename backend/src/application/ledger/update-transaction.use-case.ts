import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, DataSource } from 'typeorm';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { Transaction, JournalEntry } from '../../domain/ledger/ledger.model';
import { CreateTransactionDto } from './create-transaction.use-case';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import {
  assertAccountOperableForManualEntry,
  assertTransactionMutationAllowed,
} from './transaction-guards';
import {
  CreditCardStatementTouch,
  markClosedCreditCardStatementsForReview,
} from './credit-card-review-trigger';

@Injectable()
export class UpdateTransactionUseCase {
  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactionRepository: Repository<TransactionEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepository: Repository<AccountEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly journalEntryRepository: Repository<JournalEntryEntity>,
    private readonly dataSource: DataSource,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string, transactionId: string, dto: CreateTransactionDto) {
    if (!dto.entries || dto.entries.length < 2) {
      throw new BadRequestException('Transaction must contain at least two entries');
    }

    // Run within a database transaction with SERIALIZABLE isolation to ensure ledger consistency
    return this.dataSource.transaction('SERIALIZABLE', async (entityManager) => {
      // Find the existing transaction first
      const originalTx = await entityManager.findOne(TransactionEntity, {
        where: { id: transactionId, userId },
        relations: ['entries'],
      });

      if (!originalTx) {
        throw new NotFoundException(`Transaction with ID ${transactionId} not found`);
      }

      await assertTransactionMutationAllowed(entityManager, originalTx);

      // 1. Ensure period exists for new transaction date
      const oldTxDate = originalTx.accountingDate;
      const newTxDate = dto.accountingDate;
      await this.ensurePeriodService.ensurePeriod(entityManager, userId, newTxDate.substring(0, 7));

      const oldAccountIds = Array.from(new Set(originalTx.entries.map((e) => e.accountId)));
      const oldAccountsList =
        oldAccountIds.length > 0 && typeof entityManager.find === 'function'
          ? (await entityManager.find(AccountEntity, {
              where: { id: In(oldAccountIds), userId },
            })) || []
          : [];
      const oldAccountsById = new Map<string, AccountEntity>();
      for (const acc of oldAccountsList) {
        oldAccountsById.set(acc.id, acc);
      }

      const existingOverride =
        typeof entityManager.findOne === 'function' &&
        Array.from(oldAccountsById.values()).some((a) => a.controlType === 'CREDIT_CARD')
          ? await entityManager.findOne(CreditCardTransactionCycleOverrideEntity, {
              where: { transactionId: originalTx.id },
            })
          : null;

      // 2. Call balance-update.service to subtract old balances
      const oldBalanceChanges = originalTx.entries.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
      }));

      await this.balanceUpdateService.updateBalances(
        entityManager,
        userId,
        oldTxDate,
        oldBalanceChanges,
      );

      // Delete the existing journal entries of this transaction
      await entityManager.delete(JournalEntryEntity, { transactionId });

      const rateMap = await this.userCurrencyService.getRateMapForUser(userId, entityManager);
      const journalEntries: JournalEntry[] = [];
      const dbEntriesToSave: JournalEntryEntity[] = [];
      const newAccountsById = new Map<string, AccountEntity>();

      for (const entry of dto.entries) {
        // Find account with locks to prevent concurrent mutations during verification
        const account = await entityManager.findOne(AccountEntity, {
          where: { id: entry.accountId, userId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!account) {
          throw new NotFoundException(`Account with ID ${entry.accountId} not found`);
        }

        newAccountsById.set(account.id, account);

        assertAccountOperableForManualEntry(account);

        const rateAtDate = rateMap.get(account.currencyId) ?? 1.0;
        const amountBase = Number((entry.amount * rateAtDate).toFixed(4));

        journalEntries.push(
          new JournalEntry(
            undefined,
            entry.accountId,
            entry.entryType,
            entry.amount,
            amountBase,
            rateAtDate,
          ),
        );
      }

      // Create domain Transaction model and check balancing
      const transactionModel = new Transaction(
        originalTx.id,
        userId,
        newTxDate,
        dto.description,
        journalEntries,
      );

      if (!transactionModel.isBalanced()) {
        throw new BadRequestException(
          `Transaction is unbalanced by ${transactionModel.getDiscrepancy()}`,
        );
      }

      // Update fields of originalTx
      originalTx.accountingDate = newTxDate;
      originalTx.description = dto.description;

      await entityManager.save(TransactionEntity, originalTx);

      // Create and save the new JournalEntryEntity rows
      for (const entry of journalEntries) {
        const entryEntity = entityManager.create(JournalEntryEntity, {
          transactionId: originalTx.id,
          accountId: entry.accountId,
          entryType: entry.entryType,
          amount: entry.amount,
          amountBase: entry.amountBase,
          rateAtDate: entry.rateAtDate,
        });
        const savedEntry = await entityManager.save(JournalEntryEntity, entryEntity);
        dbEntriesToSave.push(savedEntry);
      }

      // 4. Call balance-update.service to add new balances
      const newBalanceChanges = dbEntriesToSave.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? Number(e.amountBase) : 0,
      }));

      await this.balanceUpdateService.updateBalances(
        entityManager,
        userId,
        newTxDate,
        newBalanceChanges,
      );

      const cardTouches: CreditCardStatementTouch[] = [];
      for (const e of originalTx.entries) {
        const acc = oldAccountsById.get(e.accountId);
        if (acc) {
          cardTouches.push({
            account: acc,
            accountingDate: oldTxDate,
            overridePeriod: existingOverride?.targetStatementPeriod || null,
          });
        }
      }
      for (const e of dbEntriesToSave) {
        const acc = newAccountsById.get(e.accountId);
        if (acc) {
          cardTouches.push({
            account: acc,
            accountingDate: newTxDate,
            overridePeriod: existingOverride?.targetStatementPeriod || null,
          });
        }
      }
      await markClosedCreditCardStatementsForReview(entityManager, userId, cardTouches);

      return {
        id: originalTx.id,
        accountingDate: originalTx.accountingDate,
        description: originalTx.description,
        entries: dbEntriesToSave.map((e) => ({
          id: e.id,
          accountId: e.accountId,
          entryType: e.entryType,
          amount: Number(e.amount),
          amountBase: Number(e.amountBase),
          rateAtDate: Number(e.rateAtDate),
        })),
      };
    });
  }
}
