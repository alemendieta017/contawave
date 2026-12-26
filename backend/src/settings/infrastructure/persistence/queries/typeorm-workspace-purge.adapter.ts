import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { WorkspacePurgePort } from '../../../application/ports/workspace-purge.port';

@Injectable()
export class TypeOrmWorkspacePurgeAdapter extends WorkspacePurgePort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async purgeUserAccountingData(userId: string): Promise<void> {
    const manager = this.txManager.getManager();

    // 1. Delete user's budget reassignments
    await manager.query(`DELETE FROM "budget_reassignments" WHERE "user_id" = $1`, [userId]);

    // 2. Cascade delete user's budget items and budgets
    await manager.query(
      `DELETE FROM "budget_items" WHERE "budget_id" IN (SELECT "id" FROM "budgets" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(`DELETE FROM "budgets" WHERE "user_id" = $1`, [userId]);

    // 3. Delete user's account period balances
    await manager.query(
      `DELETE FROM "account_period_balances" WHERE "account_id" IN (SELECT "id" FROM "accounts" WHERE "user_id" = $1)`,
      [userId],
    );

    // 3b. Delete user's commitment settlements, installments, commitments and contacts
    await manager.query(
      `DELETE FROM "commitment_settlements" WHERE "installment_id" IN (
         SELECT ci."id" FROM "commitment_installments" ci
         INNER JOIN "commitments" c ON c."id" = ci."commitment_id"
         WHERE c."user_id" = $1
       )`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "commitment_installments" WHERE "commitment_id" IN (SELECT "id" FROM "commitments" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(`DELETE FROM "commitments" WHERE "user_id" = $1`, [userId]);
    await manager.query(`DELETE FROM "contacts" WHERE "user_id" = $1`, [userId]);

    // 3c. Delete user's loan allocations, installments, charge columns and loans
    await manager.query(
      `DELETE FROM "loan_payment_allocations" WHERE "installment_id" IN (
         SELECT li."id" FROM "loan_installments" li
         INNER JOIN "loans" l ON l."id" = li."loan_id"
         WHERE l."user_id" = $1
       )`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "loan_installments" WHERE "loan_id" IN (SELECT "id" FROM "loans" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "loan_charge_columns" WHERE "loan_id" IN (SELECT "id" FROM "loans" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(`DELETE FROM "loans" WHERE "user_id" = $1`, [userId]);

    // 3d. Delete user's credit card installments, plans, statements, and credit cards
    await manager.query(
      `DELETE FROM "credit_card_installments" WHERE "plan_id" IN (
         SELECT p."id" FROM "credit_card_installment_plans" p
         INNER JOIN "credit_cards" cc ON cc."id" = p."credit_card_id"
         WHERE cc."user_id" = $1
       )`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "credit_card_installment_plans" WHERE "credit_card_id" IN (SELECT "id" FROM "credit_cards" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "credit_card_payment_plans" WHERE "credit_card_id" IN (SELECT "id" FROM "credit_cards" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "credit_card_transaction_cycle_overrides" WHERE "credit_card_id" IN (SELECT "id" FROM "credit_cards" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(
      `DELETE FROM "credit_card_statements" WHERE "credit_card_id" IN (SELECT "id" FROM "credit_cards" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(`DELETE FROM "credit_cards" WHERE "user_id" = $1`, [userId]);

    // 4. Delete user's journal entries and transactions
    await manager.query(
      `DELETE FROM "journal_entries" WHERE "transaction_id" IN (SELECT "id" FROM "transactions" WHERE "user_id" = $1)`,
      [userId],
    );
    await manager.query(`DELETE FROM "transactions" WHERE "user_id" = $1`, [userId]);

    // 5. Delete user's periods
    await manager.query(`DELETE FROM "periods" WHERE "user_id" = $1`, [userId]);

    // 6. Delete user's accounts (clear parent_id first to prevent FK cycles)
    await manager.query(`UPDATE "accounts" SET "parent_id" = NULL WHERE "user_id" = $1`, [userId]);
    await manager.query(`DELETE FROM "accounts" WHERE "user_id" = $1`, [userId]);
  }

  async purgeUserAndTokens(userId: string): Promise<void> {
    const manager = this.txManager.getManager();
    await manager.query(`DELETE FROM "password_reset_tokens" WHERE "user_id" = $1`, [userId]);
    await manager.query(`DELETE FROM "refresh_tokens" WHERE "user_id" = $1`, [userId]);
    await manager.query(`DELETE FROM "users" WHERE "id" = $1`, [userId]);
  }

  async resetUserOnboarding(userId: string): Promise<void> {
    await this.txManager
      .getManager()
      .query(`UPDATE "users" SET "is_onboarded" = false WHERE "id" = $1`, [userId]);
  }
}
