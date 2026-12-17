import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCreditCardsCoreTables1786600000000 implements MigrationInterface {
  name = 'AddCreditCardsCoreTables1786600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_cards" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "name" character varying(100) NOT NULL,
        "currency_id" uuid NOT NULL,
        "liability_account_id" uuid NOT NULL,
        "default_closing_day" integer NOT NULL,
        "default_due_day" integer NOT NULL,
        "credit_limit" numeric(18,4),
        "opening_date" date NOT NULL,
        "opening_transaction_id" uuid,
        "status" character varying(15) NOT NULL DEFAULT 'ACTIVE',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_credit_cards_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_credit_cards_closing_day" CHECK ("default_closing_day" >= 1 AND "default_closing_day" <= 31),
        CONSTRAINT "CHK_credit_cards_due_day" CHECK ("default_due_day" >= 1 AND "default_due_day" <= 31),
        CONSTRAINT "CHK_credit_cards_credit_limit" CHECK ("credit_limit" IS NULL OR "credit_limit" > 0),
        CONSTRAINT "CHK_credit_cards_status" CHECK ("status" IN ('ACTIVE', 'INACTIVE')),
        CONSTRAINT "FK_credit_cards_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_credit_cards_currency_id" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_credit_cards_liability_account_id" FOREIGN KEY ("liability_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_credit_cards_opening_tx_id" FOREIGN KEY ("opening_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_credit_cards_user_status" ON "credit_cards" ("user_id", "status")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_credit_cards_liability_account_id" ON "credit_cards" ("liability_account_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_card_statements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "credit_card_id" uuid NOT NULL,
        "statement_period" character varying(7) NOT NULL,
        "closing_date" date NOT NULL,
        "due_date" date NOT NULL,
        "next_closing_date" date,
        "next_due_date" date,
        "minimum_payment" numeric(18,4),
        "closing_charges_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "closing_charges_transaction_id" uuid,
        "balance_adjustment_meta_json" jsonb,
        "balance_adjustment_transaction_id" uuid,
        "closed_at" TIMESTAMP WITH TIME ZONE,
        "closed_by_catchup" boolean NOT NULL DEFAULT false,
        "needs_review" boolean NOT NULL DEFAULT false,
        "last_closed_total" numeric(18,4),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_credit_card_statements_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_credit_card_statements_min_payment" CHECK ("minimum_payment" IS NULL OR "minimum_payment" >= 0),
        CONSTRAINT "FK_credit_card_statements_card_id" FOREIGN KEY ("credit_card_id") REFERENCES "credit_cards"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_credit_card_statements_charges_tx_id" FOREIGN KEY ("closing_charges_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_credit_card_statements_adj_tx_id" FOREIGN KEY ("balance_adjustment_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_credit_card_statements_card_period" ON "credit_card_statements" ("credit_card_id", "statement_period")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_card_installment_plans" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "credit_card_id" uuid NOT NULL,
        "purchase_transaction_id" uuid NOT NULL,
        "description" character varying(200) NOT NULL,
        "category_account_id" uuid NOT NULL,
        "interest_expense_account_id" uuid,
        "purchase_date" date NOT NULL,
        "total_capital" numeric(18,4) NOT NULL,
        "start_installment_number" integer NOT NULL DEFAULT 1,
        "installments_count" integer NOT NULL,
        "with_interest" boolean NOT NULL DEFAULT false,
        "is_preexisting" boolean NOT NULL DEFAULT false,
        "status" character varying(15) NOT NULL DEFAULT 'ACTIVE',
        "terminated_at_date" date,
        "terminated_statement_period" character varying(7),
        "accelerated_capital_amount" numeric(18,4),
        "refunded_billed_capital" numeric(18,4),
        "decay_fee_transaction_id" uuid,
        "refund_transaction_id" uuid,
        "termination_snapshot_json" jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cc_installment_plans_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cc_installment_plans_capital" CHECK ("total_capital" > 0),
        CONSTRAINT "CHK_cc_installment_plans_start_num" CHECK ("start_installment_number" >= 1),
        CONSTRAINT "CHK_cc_installment_plans_count" CHECK ("installments_count" >= 2),
        CONSTRAINT "CHK_cc_installment_plans_status" CHECK ("status" IN ('ACTIVE', 'DECAYED', 'REFUNDED')),
        CONSTRAINT "FK_cc_installment_plans_card_id" FOREIGN KEY ("credit_card_id") REFERENCES "credit_cards"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installment_plans_purchase_tx_id" FOREIGN KEY ("purchase_transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installment_plans_category_id" FOREIGN KEY ("category_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installment_plans_interest_acc_id" FOREIGN KEY ("interest_expense_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installment_plans_decay_fee_tx_id" FOREIGN KEY ("decay_fee_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installment_plans_refund_tx_id" FOREIGN KEY ("refund_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cc_installment_plans_purchase_tx_id" ON "credit_card_installment_plans" ("purchase_transaction_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "credit_card_installments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "plan_id" uuid NOT NULL,
        "installment_number" integer NOT NULL,
        "target_statement_period" character varying(7) NOT NULL,
        "principal_amount" numeric(18,4) NOT NULL,
        "interest_amount" numeric(18,4) NOT NULL DEFAULT 0,
        "interest_transaction_id" uuid,
        "absorbed_by_catchup" boolean NOT NULL DEFAULT false,
        "status" character varying(15) NOT NULL DEFAULT 'SCHEDULED',
        CONSTRAINT "PK_cc_installments_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cc_installments_number" CHECK ("installment_number" >= 1),
        CONSTRAINT "CHK_cc_installments_principal" CHECK ("principal_amount" > 0),
        CONSTRAINT "CHK_cc_installments_interest" CHECK ("interest_amount" >= 0),
        CONSTRAINT "CHK_cc_installments_status" CHECK ("status" IN ('SCHEDULED', 'ACCELERATED', 'CANCELLED')),
        CONSTRAINT "FK_cc_installments_plan_id" FOREIGN KEY ("plan_id") REFERENCES "credit_card_installment_plans"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_cc_installments_interest_tx_id" FOREIGN KEY ("interest_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cc_installments_plan_number" ON "credit_card_installments" ("plan_id", "installment_number")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cc_installments_target_period" ON "credit_card_installments" ("target_statement_period")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_cc_installments_target_period"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_cc_installments_plan_number"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_card_installments"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_cc_installment_plans_purchase_tx_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_card_installment_plans"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_credit_card_statements_card_period"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_card_statements"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_credit_cards_liability_account_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_credit_cards_user_status"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "credit_cards"`);
  }
}
