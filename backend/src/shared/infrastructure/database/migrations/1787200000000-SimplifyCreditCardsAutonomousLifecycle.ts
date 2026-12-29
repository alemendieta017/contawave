import { MigrationInterface, QueryRunner } from 'typeorm';

async function dropStatusCheckConstraints(
  queryRunner: QueryRunner,
  tableName: string,
): Promise<void> {
  await queryRunner.query(`
    DO $$
    DECLARE
      constraint_rec RECORD;
    BEGIN
      FOR constraint_rec IN
        SELECT con.conname
        FROM pg_constraint con
        INNER JOIN pg_class rel ON rel.oid = con.conrelid
        INNER JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = current_schema()
          AND rel.relname = '${tableName}'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) ILIKE '%status%'
      LOOP
        EXECUTE format(
          'ALTER TABLE "${tableName}" DROP CONSTRAINT IF EXISTS %I',
          constraint_rec.conname
        );
      END LOOP;
    END $$;
  `);
}

export class SimplifyCreditCardsAutonomousLifecycle1787200000000 implements MigrationInterface {
  name = 'SimplifyCreditCardsAutonomousLifecycle1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. credit_card_installments
    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        ADD COLUMN IF NOT EXISTS "interest_posting_state" character varying(10) NOT NULL DEFAULT 'PENDING';
    `);

    await queryRunner.query(`
      UPDATE "credit_card_installments"
      SET "interest_posting_state" = CASE
        WHEN "interest_transaction_id" IS NOT NULL THEN 'POSTED'
        WHEN "absorbed_by_catchup" = true OR "interest_amount" <= 0 OR "status" <> 'SCHEDULED' THEN 'SKIPPED'
        ELSE 'PENDING'
      END;
    `);

    await dropStatusCheckConstraints(queryRunner, 'credit_card_installments');

    await queryRunner.query(`
      UPDATE "credit_card_installments"
      SET "status" = 'CANCELLED'
      WHERE "status" = 'ACCELERATED';
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        ADD CONSTRAINT "CHK_cc_installments_status" CHECK ("status" IN ('SCHEDULED', 'CANCELLED')),
        DROP CONSTRAINT IF EXISTS "CHK_cc_installments_interest_posting_state",
        ADD CONSTRAINT "CHK_cc_installments_interest_posting_state" CHECK ("interest_posting_state" IN ('PENDING', 'POSTED', 'SKIPPED')),
        DROP COLUMN IF EXISTS "absorbed_by_catchup";
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_cc_installments_pending_interest"
        ON "credit_card_installments" ("plan_id", "target_statement_period")
        WHERE "interest_posting_state" = 'PENDING' AND "status" = 'SCHEDULED';
    `);

    // 2. credit_card_installment_plans
    await dropStatusCheckConstraints(queryRunner, 'credit_card_installment_plans');

    await queryRunner.query(`
      UPDATE "credit_card_installment_plans"
      SET "status" = 'FINISHED'
      WHERE "status" IN ('DECAYED', 'REFUNDED');
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
        ADD CONSTRAINT "CHK_cc_installment_plans_status" CHECK ("status" IN ('ACTIVE', 'FINISHED')),
        DROP COLUMN IF EXISTS "termination_snapshot_json";
    `);

    // 3. credit_card_statements
    await queryRunner.query(`
      ALTER TABLE "credit_card_statements"
        DROP COLUMN IF EXISTS "closed_at",
        DROP COLUMN IF EXISTS "closed_by_catchup";
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Restore credit_card_statements columns
    await queryRunner.query(`
      ALTER TABLE "credit_card_statements"
        ADD COLUMN IF NOT EXISTS "closed_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "closed_by_catchup" boolean NOT NULL DEFAULT false;
    `);

    // 2. Restore credit_card_installment_plans
    await dropStatusCheckConstraints(queryRunner, 'credit_card_installment_plans');

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
        ADD COLUMN IF NOT EXISTS "termination_snapshot_json" jsonb;
    `);

    await queryRunner.query(`
      UPDATE "credit_card_installment_plans"
      SET "status" = CASE
        WHEN "refund_transaction_id" IS NOT NULL THEN 'REFUNDED'
        ELSE 'DECAYED'
      END
      WHERE "status" = 'FINISHED';
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
        ADD CONSTRAINT "CHK_cc_installment_plans_status" CHECK ("status" IN ('ACTIVE', 'DECAYED', 'REFUNDED'));
    `);

    // 3. Restore credit_card_installments
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_cc_installments_pending_interest";`);
    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        DROP CONSTRAINT IF EXISTS "CHK_cc_installments_interest_posting_state";
    `);
    await dropStatusCheckConstraints(queryRunner, 'credit_card_installments');

    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        ADD COLUMN IF NOT EXISTS "absorbed_by_catchup" boolean NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`
      UPDATE "credit_card_installments"
      SET "absorbed_by_catchup" = true
      WHERE "interest_posting_state" = 'SKIPPED' AND "interest_amount" > 0 AND "status" = 'SCHEDULED';
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        ADD CONSTRAINT "CHK_cc_installments_status" CHECK ("status" IN ('SCHEDULED', 'ACCELERATED', 'CANCELLED')),
        DROP COLUMN IF EXISTS "interest_posting_state";
    `);
  }
}
