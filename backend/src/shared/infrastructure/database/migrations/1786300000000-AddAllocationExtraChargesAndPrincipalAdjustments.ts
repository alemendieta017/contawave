import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAllocationExtraChargesAndPrincipalAdjustments1786300000000 implements MigrationInterface {
  name = 'AddAllocationExtraChargesAndPrincipalAdjustments1786300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "loan_payment_allocations"
        ADD COLUMN IF NOT EXISTS "extra_charges_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS "principal_adjustments_json" jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "loan_payment_allocations"
        DROP COLUMN IF EXISTS "principal_adjustments_json",
        DROP COLUMN IF EXISTS "extra_charges_json"
    `);
  }
}
