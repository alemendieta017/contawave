import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowSingleInstallmentInCreditCardPlans1787000000000 implements MigrationInterface {
  name = 'AllowSingleInstallmentInCreditCardPlans1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
            AND rel.relname = 'credit_card_installment_plans'
            AND con.contype = 'c'
            AND pg_get_constraintdef(con.oid) ILIKE '%installments_count%'
        LOOP
          EXECUTE format(
            'ALTER TABLE "credit_card_installment_plans" DROP CONSTRAINT IF EXISTS %I',
            constraint_rec.conname
          );
        END LOOP;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
      ADD CONSTRAINT "CHK_cc_installment_plans_count" CHECK ("installments_count" >= 1);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
      DROP CONSTRAINT IF EXISTS "CHK_cc_installment_plans_count";
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_card_installment_plans"
      ADD CONSTRAINT "CHK_cc_installment_plans_count" CHECK ("installments_count" >= 2);
    `);
  }
}
