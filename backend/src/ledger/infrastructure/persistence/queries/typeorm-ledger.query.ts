import { Injectable } from '@nestjs/common';
import { UserCurrencyService } from '../../../../currencies/application/services/user-currency.service';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  LedgerQueryPort,
  LedgerTransactionView,
} from '../../../application/ports/ledger-query.port';
import { TransactionEntity } from '../entities/transaction.entity';

@Injectable()
export class TypeOrmLedgerQuery extends LedgerQueryPort {
  constructor(
    private readonly txManager: TypeOrmTransactionManager,
    private readonly userCurrencyService: UserCurrencyService,
  ) {
    super();
  }

  private async enrichTransactionCurrencies(
    userId: string,
    transactions: TransactionEntity[],
  ): Promise<LedgerTransactionView[]> {
    const hasAccountCurrency = transactions.some((tx) =>
      (tx.entries || []).some((entry) => Boolean(entry.account?.currency)),
    );
    const currencyById = hasAccountCurrency
      ? new Map((await this.userCurrencyService.getCurrenciesForUser(userId)).map((c) => [c.id, c]))
      : null;

    return transactions.map((tx) => ({
      id: tx.id,
      userId: tx.userId,
      accountingDate: tx.accountingDate,
      description: tx.description,
      originModule: tx.originModule,
      originEntityId: tx.originEntityId ?? null,
      createdAt: tx.createdAt,
      entries: (tx.entries || []).map((entry) => {
        const account = entry.account;
        const userCurrency =
          account?.currency && currencyById ? currencyById.get(account.currencyId) : undefined;
        return {
          id: entry.id,
          transactionId: entry.transactionId,
          accountId: entry.accountId,
          entryType: entry.entryType,
          amount: entry.amount,
          amountBase: entry.amountBase,
          rateAtDate: entry.rateAtDate,
          ...(account
            ? {
                account: {
                  id: account.id,
                  userId: account.userId,
                  name: account.name,
                  parentId: account.parentId ?? null,
                  type: account.type,
                  currencyId: account.currencyId,
                  status: account.status,
                  isCashOrBank: account.isCashOrBank,
                  metadata: account.metadata ?? null,
                  systemRole: account.systemRole ?? null,
                  isControlAccount: account.isControlAccount,
                  controlType: account.controlType ?? null,
                  ...(account.currency
                    ? {
                        currency: {
                          ...account.currency,
                          ...(userCurrency
                            ? {
                                isBase: userCurrency.isBase,
                                rateToBase: userCurrency.rateToBase,
                              }
                            : {}),
                        },
                      }
                    : {}),
                },
              }
            : {}),
        };
      }),
    }));
  }

  async listTransactions(
    userId: string,
    startDate?: string,
    endDate?: string,
  ): Promise<LedgerTransactionView[]> {
    const query = this.txManager
      .getManager()
      .createQueryBuilder(TransactionEntity, 'tx')
      .leftJoinAndSelect('tx.entries', 'entry')
      .leftJoinAndSelect('entry.account', 'account')
      .leftJoinAndSelect('account.currency', 'currency')
      .where('tx.userId = :userId', { userId });

    if (startDate) {
      query.andWhere('tx.accountingDate >= :startDate', { startDate });
    }
    if (endDate) {
      query.andWhere('tx.accountingDate <= :endDate', { endDate });
    }

    const transactions = await query
      .orderBy('tx.accountingDate', 'DESC')
      .addOrderBy('tx.createdAt', 'DESC')
      .addOrderBy('tx.id', 'DESC')
      .getMany();

    return this.enrichTransactionCurrencies(userId, transactions);
  }

  async getTransactionById(
    userId: string,
    transactionId: string,
  ): Promise<LedgerTransactionView | null> {
    const tx = await this.txManager.getManager().findOne(TransactionEntity, {
      where: { id: transactionId, userId },
      relations: ['entries', 'entries.account', 'entries.account.currency'],
    });
    if (!tx) {
      return null;
    }
    const [enriched] = await this.enrichTransactionCurrencies(userId, [tx]);
    return enriched;
  }
}
