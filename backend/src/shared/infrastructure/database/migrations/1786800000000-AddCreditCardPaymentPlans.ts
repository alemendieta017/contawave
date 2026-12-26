import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCreditCardPaymentPlans1786800000000 implements MigrationInterface {
  name = 'AddCreditCardPaymentPlans1786800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_card_payment_plans" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "credit_card_id" uuid NOT NULL,
        "due_period" character varying(7) NOT NULL,
        "planned_usage" numeric(18,4) NOT NULL DEFAULT 0,
        "planned_payment" numeric(18,4),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cc_payment_plans_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cc_payment_plans_usage" CHECK ("planned_usage" >= 0),
        CONSTRAINT "CHK_cc_payment_plans_payment" CHECK ("planned_payment" IS NULL OR "planned_payment" >= 0),
        CONSTRAINT "FK_cc_payment_plans_card_id" FOREIGN KEY ("credit_card_id") REFERENCES "credit_cards"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cc_payment_plans_card_period" ON "credit_card_payment_plans" ("credit_card_id", "due_period")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_cc_payment_plans_card_period"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_card_payment_plans"`);
  }
}
