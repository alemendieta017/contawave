import { Injectable } from '@nestjs/common';
import { addMonthsToPeriod, CashFlowDirection } from '@sistema-contable/shared';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { CreditCardBudgetQueryPort } from '../../../application/ports/credit-card-budget-query.port';

interface BudgetOutflowRow {
  periodName: string;
  amount: string | number | null;
  cashFlowDirection: string | null;
  accountType: string | null;
}

@Injectable()
export class TypeOrmCreditCardBudgetQuery extends CreditCardBudgetQueryPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async loadQ2BudgetOutflowsByPeriod(
    userId: string,
    startMonth: string,
    monthsCount: number,
  ): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    if (monthsCount <= 0) {
      return result;
    }

    const targetMonths = Array.from({ length: monthsCount }, (_, i) =>
      addMonthsToPeriod(startMonth, i),
    );
    const placeholders = targetMonths.map((_, idx) => `$${idx + 2}`).join(', ');

    const rows = await this.txManager.getManager().query<BudgetOutflowRow[]>(
      `SELECT
         p."name" AS "periodName",
         bi."amount" AS "amount",
         bi."cash_flow_direction" AS "cashFlowDirection",
         a."type" AS "accountType"
       FROM "budgets" b
       INNER JOIN "periods" p ON p."id" = b."period_id"
       LEFT JOIN "budget_items" bi ON bi."budget_id" = b."id"
       LEFT JOIN "accounts" a ON a."id" = bi."account_id"
       WHERE b."user_id" = $1
         AND p."user_id" = $1
         AND p."name" IN (${placeholders})`,
      [userId, ...targetMonths],
    );

    const totalsByPeriod = new Map<string, number>();
    for (const row of rows) {
      if (!totalsByPeriod.has(row.periodName)) {
        totalsByPeriod.set(row.periodName, 0);
      }
      if (row.accountType !== 'EXPENSE') continue;
      if (row.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO) continue;
      const current = totalsByPeriod.get(row.periodName) ?? 0;
      totalsByPeriod.set(row.periodName, current + Math.abs(Number(row.amount || 0)));
    }

    for (const [periodName, totalQ2] of totalsByPeriod.entries()) {
      result[periodName] = Number(totalQ2.toFixed(4));
    }

    return result;
  }
}
