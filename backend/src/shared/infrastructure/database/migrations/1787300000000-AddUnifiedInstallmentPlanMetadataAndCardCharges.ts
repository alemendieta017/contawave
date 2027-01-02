import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUnifiedInstallmentPlanMetadataAndCardCharges1787300000000 implements MigrationInterface {
  name = 'AddUnifiedInstallmentPlanMetadataAndCardCharges1787300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "loans"
        ADD COLUMN IF NOT EXISTS "is_estimated" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "calculator_meta_json" jsonb NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "loan_charge_columns"
        ADD COLUMN IF NOT EXISTS "charge_kind" varchar(16) NOT NULL DEFAULT 'fixed',
        ADD COLUMN IF NOT EXISTS "rule_value" numeric(18,4) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "included_in_payment" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'CHK_loan_charge_columns_charge_kind'
        ) THEN
          ALTER TABLE "loan_charge_columns"
            ADD CONSTRAINT "CHK_loan_charge_columns_charge_kind"
            CHECK ("charge_kind" IN ('calc', 'fixed', 'pct', 'variable'));
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "loan_installments"
        ADD COLUMN IF NOT EXISTS "manual_overrides_json" jsonb NOT NULL DEFAULT '[]'::jsonb
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
        ADD COLUMN IF NOT EXISTS "annual_rate" numeric(8,4) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "is_estimated" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "charge_rules_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS "calculator_meta_json" jsonb NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        ADD COLUMN IF NOT EXISTS "charges_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS "manual_overrides_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS "charges_transaction_ids_json" jsonb NOT NULL DEFAULT '{}'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "credit_card_installments"
        DROP COLUMN IF EXISTS "charges_transaction_ids_json",
        DROP COLUMN IF EXISTS "manual_overrides_json",
        DROP COLUMN IF EXISTS "charges_json"
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
        DROP COLUMN IF EXISTS "calculator_meta_json",
        DROP COLUMN IF EXISTS "charge_rules_json",
        DROP COLUMN IF EXISTS "is_estimated",
        DROP COLUMN IF EXISTS "annual_rate"
    `);

    await queryRunner.query(`
      ALTER TABLE "loan_installments"
        DROP COLUMN IF EXISTS "manual_overrides_json"
    `);

    await queryRunner.query(`
      ALTER TABLE "loan_charge_columns"
        DROP CONSTRAINT IF EXISTS "CHK_loan_charge_columns_charge_kind"
    `);

    await queryRunner.query(`
      ALTER TABLE "loan_charge_columns"
        DROP COLUMN IF EXISTS "included_in_payment",
        DROP COLUMN IF EXISTS "rule_value",
        DROP COLUMN IF EXISTS "charge_kind"
    `);

    await queryRunner.query(`
      ALTER TABLE "loans"
        DROP COLUMN IF EXISTS "calculator_meta_json",
        DROP COLUMN IF EXISTS "is_estimated"
    `);
  }
}
