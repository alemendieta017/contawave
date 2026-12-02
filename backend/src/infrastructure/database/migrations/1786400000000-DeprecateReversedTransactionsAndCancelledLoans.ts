import { MigrationInterface, QueryRunner } from 'typeorm';

export class DeprecateReversedTransactionsAndCancelledLoans1786400000000 implements MigrationInterface {
  name = 'DeprecateReversedTransactionsAndCancelledLoans1786400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const affectedUserIds = new Set<string>();

    const txCols: Array<{ column_name: string }> = await queryRunner.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'transactions'
        AND column_name IN ('status', 'reversal_of_id')
    `);
    const hasStatusCol = txCols.some((c) => c.column_name === 'status');
    const hasReversalCol = txCols.some((c) => c.column_name === 'reversal_of_id');

    // 1. Purge legacy CANCELLED loans (if any)
    const cancelledLoans: Array<{
      id: string;
      user_id: string;
      liability_account_id: string;
      initial_transaction_id: string;
    }> = await queryRunner.query(`
        SELECT "id", "user_id", "liability_account_id", "initial_transaction_id"
        FROM "loans"
        WHERE "status" = 'CANCELLED'
      `);

    if (cancelledLoans.length > 0) {
      const cancelledLoanIds = cancelledLoans.map((l) => l.id);
      const liabilityAccountIds = cancelledLoans.map((l) => l.liability_account_id);
      for (const l of cancelledLoans) {
        affectedUserIds.add(l.user_id);
      }

      const loanTxRows: Array<{ id: string }> = await queryRunner.query(
        `
        SELECT "id"
        FROM "transactions"
        WHERE "origin_module" = 'LOAN'
          AND "origin_entity_id" = ANY($1::uuid[])
        `,
        [cancelledLoanIds],
      );
      const loanTxIds = Array.from(
        new Set([
          ...loanTxRows.map((t) => t.id),
          ...cancelledLoans.map((l) => l.initial_transaction_id).filter(Boolean),
        ]),
      );

      await this.deleteLoanRecords(queryRunner, cancelledLoanIds);

      if (loanTxIds.length > 0) {
        if (hasReversalCol) {
          await queryRunner.query(
            `
            UPDATE "transactions"
            SET "reversal_of_id" = NULL
            WHERE "reversal_of_id" = ANY($1::uuid[])
               OR "id" = ANY($1::uuid[])
            `,
            [loanTxIds],
          );
        }
        await queryRunner.query(`DELETE FROM "transactions" WHERE "id" = ANY($1::uuid[])`, [
          loanTxIds,
        ]);
      }

      await this.deleteOrphanedLoanAccounts(queryRunner, liabilityAccountIds);
    }

    // 2. Purge legacy REVERSED / reversal transactions (if any)
    if (hasStatusCol || hasReversalCol) {
      const predicates: string[] = [];
      if (hasStatusCol) predicates.push(`"status" = 'REVERSED'`);
      if (hasReversalCol) predicates.push(`"reversal_of_id" IS NOT NULL`);

      const legacyTxs: Array<{ id: string; user_id: string }> = await queryRunner.query(`
        SELECT "id", "user_id"
        FROM "transactions"
        WHERE ${predicates.join(' OR ')}
      `);

      if (legacyTxs.length > 0) {
        const legacyTxIds = legacyTxs.map((t) => t.id);
        for (const t of legacyTxs) {
          affectedUserIds.add(t.user_id);
        }

        await queryRunner.query(
          `DELETE FROM "commitment_settlements" WHERE "transaction_id" = ANY($1::uuid[])`,
          [legacyTxIds],
        );
        await queryRunner.query(
          `DELETE FROM "loan_payment_allocations" WHERE "transaction_id" = ANY($1::uuid[])`,
          [legacyTxIds],
        );

        const linkedCommitments: Array<{ id: string }> = await queryRunner.query(
          `SELECT "id" FROM "commitments" WHERE "initial_transaction_id" = ANY($1::uuid[])`,
          [legacyTxIds],
        );
        if (linkedCommitments.length > 0) {
          const comIds = linkedCommitments.map((c) => c.id);
          await queryRunner.query(
            `
            DELETE FROM "commitment_settlements"
            WHERE "installment_id" IN (
              SELECT "id" FROM "commitment_installments" WHERE "commitment_id" = ANY($1::uuid[])
            )
            `,
            [comIds],
          );
          await queryRunner.query(
            `DELETE FROM "commitment_installments" WHERE "commitment_id" = ANY($1::uuid[])`,
            [comIds],
          );
          await queryRunner.query(`DELETE FROM "commitments" WHERE "id" = ANY($1::uuid[])`, [
            comIds,
          ]);
        }

        let txIdsToDelete = [...legacyTxIds];
        let liabilityAccIds: string[] = [];

        const linkedLoans: Array<{ id: string; liability_account_id: string }> =
          await queryRunner.query(
            `SELECT "id", "liability_account_id" FROM "loans" WHERE "initial_transaction_id" = ANY($1::uuid[])`,
            [legacyTxIds],
          );
        if (linkedLoans.length > 0) {
          const loanIds = linkedLoans.map((l) => l.id);
          liabilityAccIds = linkedLoans.map((l) => l.liability_account_id).filter(Boolean);

          const linkedLoanTxRows: Array<{ id: string }> = await queryRunner.query(
            `
            SELECT "id"
            FROM "transactions"
            WHERE "origin_module" = 'LOAN'
              AND "origin_entity_id" = ANY($1::uuid[])
            `,
            [loanIds],
          );
          txIdsToDelete = Array.from(
            new Set([...txIdsToDelete, ...linkedLoanTxRows.map((t) => t.id)]),
          );

          await this.deleteLoanRecords(queryRunner, loanIds);
        }

        if (hasReversalCol) {
          await queryRunner.query(
            `
            UPDATE "transactions"
            SET "reversal_of_id" = NULL
            WHERE "reversal_of_id" = ANY($1::uuid[])
               OR "id" = ANY($1::uuid[])
            `,
            [txIdsToDelete],
          );
        }

        await queryRunner.query(`DELETE FROM "transactions" WHERE "id" = ANY($1::uuid[])`, [
          txIdsToDelete,
        ]);

        if (liabilityAccIds.length > 0) {
          await this.deleteOrphanedLoanAccounts(queryRunner, liabilityAccIds);
        }
      }
    }

    // 3. Reconstruct account_period_balances for affected users to ensure zero drift
    for (const userId of affectedUserIds) {
      await queryRunner.query(
        `
        DELETE FROM "account_period_balances"
        WHERE "period_id" IN (SELECT "id" FROM "periods" WHERE "user_id" = $1)
        `,
        [userId],
      );

      const periods: Array<{ id: string; start_date: string; end_date: string }> =
        await queryRunner.query(
          `
          SELECT "id", "start_date"::text AS "start_date", "end_date"::text AS "end_date"
          FROM "periods"
          WHERE "user_id" = $1
          ORDER BY "start_date" ASC
          `,
          [userId],
        );

      if (periods.length === 0) continue;

      const accounts: Array<{ id: string; type: string }> = await queryRunner.query(
        `SELECT "id", "type" FROM "accounts" WHERE "user_id" = $1`,
        [userId],
      );

      const entries: Array<{
        accounting_date: string;
        account_id: string;
        entry_type: 'DEBIT' | 'CREDIT';
        amount_base: string;
      }> = await queryRunner.query(
        `
        SELECT t."accounting_date"::text AS "accounting_date",
               je."account_id",
               je."entry_type",
               je."amount_base"::text AS "amount_base"
        FROM "journal_entries" je
        INNER JOIN "transactions" t ON t."id" = je."transaction_id"
        WHERE t."user_id" = $1
        ORDER BY t."accounting_date" ASC
        `,
        [userId],
      );

      const lastClosingBalances = new Map<string, number>();

      for (const period of periods) {
        const debitsMap = new Map<string, number>();
        const creditsMap = new Map<string, number>();

        for (const entry of entries) {
          if (
            entry.accounting_date >= period.start_date &&
            entry.accounting_date <= period.end_date
          ) {
            const amt = Number(entry.amount_base || 0);
            if (entry.entry_type === 'DEBIT') {
              debitsMap.set(entry.account_id, (debitsMap.get(entry.account_id) || 0) + amt);
            } else {
              creditsMap.set(entry.account_id, (creditsMap.get(entry.account_id) || 0) + amt);
            }
          }
        }

        for (const account of accounts) {
          const totalDebits = debitsMap.get(account.id) || 0;
          const totalCredits = creditsMap.get(account.id) || 0;
          const isTemporary = account.type === 'INCOME' || account.type === 'EXPENSE';
          const openingBalance = isTemporary ? 0 : lastClosingBalances.get(account.id) || 0;
          const isDebitNature = account.type === 'ASSET' || account.type === 'EXPENSE';
          const closingBalance = isDebitNature
            ? openingBalance + totalDebits - totalCredits
            : openingBalance + totalCredits - totalDebits;

          lastClosingBalances.set(account.id, closingBalance);

          if (openingBalance !== 0 || totalDebits !== 0 || totalCredits !== 0) {
            await queryRunner.query(
              `
              INSERT INTO "account_period_balances" (
                "account_id", "period_id", "opening_balance", "total_debits", "total_credits", "closing_balance"
              ) VALUES ($1, $2, $3, $4, $5, $6)
              `,
              [account.id, period.id, openingBalance, totalDebits, totalCredits, closingBalance],
            );
          }
        }
      }
    }

    // 4. Drop FK constraints on reversal_of_id dynamically and drop columns
    const fkRows: Array<{ conname: string }> = await queryRunner.query(`
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON c.conrelid = t.oid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
      WHERE t.relname = 'transactions'
        AND c.contype = 'f'
        AND a.attname = 'reversal_of_id'
    `);
    for (const row of fkRows) {
      await queryRunner.query(
        `ALTER TABLE "transactions" DROP CONSTRAINT IF EXISTS "${row.conname}"`,
      );
    }

    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "reversal_of_id"`);
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "status"`);

    await queryRunner.query(`ALTER TABLE "loans" DROP CONSTRAINT IF EXISTS "CHK_loans_status"`);
    await queryRunner.query(
      `ALTER TABLE "loans" ADD CONSTRAINT "CHK_loans_status" CHECK ("status" IN ('ACTIVE', 'SETTLED'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "loans" DROP CONSTRAINT IF EXISTS "CHK_loans_status"`);
    await queryRunner.query(
      `ALTER TABLE "loans" ADD CONSTRAINT "CHK_loans_status" CHECK ("status" IN ('ACTIVE', 'SETTLED', 'CANCELLED'))`,
    );

    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "status" character varying(10) NOT NULL DEFAULT 'POSTED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "reversal_of_id" uuid`,
    );

    const existingFk: Array<{ conname: string }> = await queryRunner.query(`
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON c.conrelid = t.oid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
      WHERE t.relname = 'transactions'
        AND c.contype = 'f'
        AND a.attname = 'reversal_of_id'
    `);
    if (existingFk.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "transactions" ADD CONSTRAINT "FK_transactions_reversal_of_id" FOREIGN KEY ("reversal_of_id") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
      );
    }
  }

  private async deleteLoanRecords(queryRunner: QueryRunner, loanIds: string[]): Promise<void> {
    if (loanIds.length === 0) return;

    await queryRunner.query(
      `
      DELETE FROM "loan_payment_allocations"
      WHERE "installment_id" IN (
        SELECT "id" FROM "loan_installments" WHERE "loan_id" = ANY($1::uuid[])
      )
      `,
      [loanIds],
    );
    await queryRunner.query(`DELETE FROM "loan_installments" WHERE "loan_id" = ANY($1::uuid[])`, [
      loanIds,
    ]);
    await queryRunner.query(`DELETE FROM "loan_charge_columns" WHERE "loan_id" = ANY($1::uuid[])`, [
      loanIds,
    ]);
    await queryRunner.query(`DELETE FROM "loans" WHERE "id" = ANY($1::uuid[])`, [loanIds]);
  }

  private async deleteOrphanedLoanAccounts(
    queryRunner: QueryRunner,
    liabilityAccountIds: string[],
  ): Promise<void> {
    if (liabilityAccountIds.length === 0) return;

    await queryRunner.query(
      `
      DELETE FROM "account_period_balances"
      WHERE "account_id" = ANY($1::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM "journal_entries" je WHERE je."account_id" = "account_period_balances"."account_id"
        )
      `,
      [liabilityAccountIds],
    );
    await queryRunner.query(
      `
      DELETE FROM "budget_items"
      WHERE "account_id" = ANY($1::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM "journal_entries" je WHERE je."account_id" = "budget_items"."account_id"
        )
      `,
      [liabilityAccountIds],
    );
    await queryRunner.query(
      `
      DELETE FROM "accounts"
      WHERE "id" = ANY($1::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM "journal_entries" je WHERE je."account_id" = "accounts"."id"
        )
      `,
      [liabilityAccountIds],
    );
  }
}
