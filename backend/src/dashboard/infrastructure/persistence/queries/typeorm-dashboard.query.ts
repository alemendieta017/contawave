import { Injectable } from '@nestjs/common';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { PeriodEntity } from '../../../../periods/infrastructure/persistence/entities/period.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  DashboardPeriodRecord,
  DashboardQueryPort,
  DashboardTransactionRecord,
} from '../../../application/ports/dashboard-query.port';

@Injectable()
export class TypeOrmDashboardQuery extends DashboardQueryPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findPeriodByUserAndName(
    userId: string,
    name: string,
  ): Promise<DashboardPeriodRecord | null> {
    const period = await this.txManager.getManager().findOne(PeriodEntity, {
      where: { userId, name },
      select: ['id', 'name'],
    });
    return period ? { id: period.id, name: period.name } : null;
  }

  async findRecentTransactions(
    userId: string,
    limit: number,
  ): Promise<DashboardTransactionRecord[]> {
    const transactions = await this.txManager.getManager().find(TransactionEntity, {
      where: { userId },
      relations: ['entries', 'entries.account'],
      order: { accountingDate: 'DESC', createdAt: 'DESC' },
      take: limit,
    });

    return transactions.map((tx) => ({
      id: tx.id,
      accountingDate: tx.accountingDate,
      description: tx.description,
      entries: (tx.entries ?? []).map((entry) => ({
        id: entry.id,
        entryType: entry.entryType,
        amountBase: Number(entry.amountBase || 0),
        account: entry.account
          ? {
              name: entry.account.name,
              type: entry.account.type,
            }
          : null,
      })),
    }));
  }
}
