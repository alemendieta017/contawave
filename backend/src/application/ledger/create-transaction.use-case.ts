import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { Transaction, JournalEntry } from '../../domain/ledger/ledger.model';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { assertAccountOperableForManualEntry } from './transaction-guards';
import {
  CreditCardStatementTouch,
  markClosedCreditCardStatementsForReview,
} from './credit-card-review-trigger';

export interface CreateTransactionDto {
  accountingDate: string;
  description: string;
  entries: {
    accountId: string;
    entryType: 'DEBIT' | 'CREDIT';
    amount: number;
  }[];
}

@Injectable()
export class CreateTransactionUseCase {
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

  async execute(userId: string, dto: CreateTransactionDto) {
    if (!dto.entries || dto.entries.length < 2) {
      throw new BadRequestException('Transaction must contain at least two entries');
    }

    // Run within a database transaction with SERIALIZABLE isolation to ensure ledger consistency
    return this.dataSource.transaction('SERIALIZABLE', async (entityManager) => {
      // 1. Auto-provision or obtain period for transaction date
      const txDate = dto.accountingDate;
      await this.ensurePeriodService.ensurePeriod(entityManager, userId, txDate.substring(0, 7));

      const rateMap = await this.userCurrencyService.getRateMapForUser(userId, entityManager);
      const journalEntries: JournalEntry[] = [];
      const dbEntriesToSave: JournalEntryEntity[] = [];
      const loadedAccountsById = new Map<string, AccountEntity>();

      for (const entry of dto.entries) {
        // Find account with locks to prevent concurrent mutations during verification
        const account = await entityManager.findOne(AccountEntity, {
          where: { id: entry.accountId, userId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!account) {
          throw new NotFoundException(`Account with ID ${entry.accountId} not found`);
        }

        loadedAccountsById.set(account.id, account);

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
        undefined,
        userId,
        txDate,
        dto.description,
        journalEntries,
      );

      if (!transactionModel.isBalanced()) {
        throw new BadRequestException(
          `Transaction is unbalanced by ${transactionModel.getDiscrepancy()}`,
        );
      }

      // Save Transaction Header
      const txEntity = entityManager.create(TransactionEntity, {
        userId,
        accountingDate: transactionModel.accountingDate,
        description: transactionModel.description,
      });

      const savedTx = await entityManager.save(TransactionEntity, txEntity);

      // Save Journal Entries
      for (const entry of journalEntries) {
        const entryEntity = entityManager.create(JournalEntryEntity, {
          transactionId: savedTx.id,
          accountId: entry.accountId,
          entryType: entry.entryType,
          amount: entry.amount,
          amountBase: entry.amountBase,
          rateAtDate: entry.rateAtDate,
        });
        const savedEntry = await entityManager.save(JournalEntryEntity, entryEntity);
        dbEntriesToSave.push(savedEntry);
      }

      // 2. Call balance-update.service to add debits/credits
      const balanceChanges = dbEntriesToSave.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? Number(e.amountBase) : 0,
      }));

      await this.balanceUpdateService.updateBalances(entityManager, userId, txDate, balanceChanges);

      const cardTouches: CreditCardStatementTouch[] = [];
      for (const e of dbEntriesToSave) {
        const acc = loadedAccountsById.get(e.accountId);
        if (acc) {
          cardTouches.push({ account: acc, accountingDate: txDate });
        }
      }
      await markClosedCreditCardStatementsForReview(entityManager, userId, cardTouches);

      return {
        id: savedTx.id,
        accountingDate: savedTx.accountingDate,
        description: savedTx.description,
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
