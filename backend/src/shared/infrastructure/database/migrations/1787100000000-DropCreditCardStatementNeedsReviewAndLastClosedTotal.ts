import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropCreditCardStatementNeedsReviewAndLastClosedTotal1787100000000 implements MigrationInterface {
  name = 'DropCreditCardStatementNeedsReviewAndLastClosedTotal1787100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "credit_card_statements"
        DROP COLUMN IF EXISTS "needs_review",
        DROP COLUMN IF EXISTS "last_closed_total";
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "credit_card_statements"
        ADD COLUMN IF NOT EXISTS "needs_review" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "last_closed_total" numeric(18,4);
    `);
  }
}
