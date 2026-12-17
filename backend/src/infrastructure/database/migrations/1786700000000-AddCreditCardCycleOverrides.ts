import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCreditCardCycleOverrides1786700000000 implements MigrationInterface {
  name = 'AddCreditCardCycleOverrides1786700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_card_transaction_cycle_overrides" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "credit_card_id" uuid NOT NULL,
        "transaction_id" uuid NOT NULL,
        "target_statement_period" character varying(7) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cc_tx_cycle_overrides_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_cc_tx_cycle_overrides_card_id" FOREIGN KEY ("credit_card_id") REFERENCES "credit_cards"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_tx_cycle_overrides_tx_id" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cc_tx_cycle_overrides_tx_id" ON "credit_card_transaction_cycle_overrides" ("transaction_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cc_tx_cycle_overrides_card_period" ON "credit_card_transaction_cycle_overrides" ("credit_card_id", "target_statement_period")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_cc_tx_cycle_overrides_card_period"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_cc_tx_cycle_overrides_tx_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_card_transaction_cycle_overrides"`);
  }
}
