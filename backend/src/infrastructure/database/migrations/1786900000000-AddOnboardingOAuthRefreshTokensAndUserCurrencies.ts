import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOnboardingOAuthRefreshTokensAndUserCurrencies1786900000000 implements MigrationInterface {
  name = 'AddOnboardingOAuthRefreshTokensAndUserCurrencies1786900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "google_id" character varying`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'UQ_users_google_id'
        ) THEN
          ALTER TABLE "users" ADD CONSTRAINT "UQ_users_google_id" UNIQUE ("google_id");
        END IF;
      END
      $$;
    `);
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_onboarded" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "base_currency_id" uuid`);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_users_base_currency_id'
        ) THEN
          ALTER TABLE "users"
            ADD CONSTRAINT "FK_users_base_currency_id"
            FOREIGN KEY ("base_currency_id") REFERENCES "currencies"("id")
            ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END
      $$;
    `);

    await queryRunner.query(
      `ALTER TABLE "currencies" ADD COLUMN IF NOT EXISTS "default_rate_to_usd" numeric(18,6) NOT NULL DEFAULT 1.0`,
    );

    await queryRunner.query(`
      INSERT INTO "currencies" ("code", "name", "symbol", "rate_to_base", "default_rate_to_usd", "is_base", "decimal_places")
      VALUES
        ('PYG', 'Guaraní Paraguayo', '₲', 1.0000, 7500.000000, true, 0),
        ('USD', 'Dólar Estadounidense', 'u$s', 7500.0000, 1.000000, false, 2),
        ('ARS', 'Peso Argentino', '$', 6.5217, 1150.000000, false, 2),
        ('BRL', 'Real Brasileño', 'R$', 1293.1034, 5.800000, false, 2),
        ('EUR', 'Euro', '€', 8152.1739, 0.920000, false, 2),
        ('MXN', 'Peso Mexicano', 'MX$', 375.0000, 20.000000, false, 2)
      ON CONFLICT ("code") DO UPDATE SET
        "default_rate_to_usd" = EXCLUDED."default_rate_to_usd",
        "decimal_places" = EXCLUDED."decimal_places",
        "symbol" = EXCLUDED."symbol",
        "name" = EXCLUDED."name"
    `);

    await queryRunner.query(`
      UPDATE "users"
      SET
        "is_onboarded" = true,
        "base_currency_id" = (SELECT "id" FROM "currencies" WHERE "is_base" = true LIMIT 1)
      WHERE "base_currency_id" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_currency_rates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "currency_id" uuid NOT NULL,
        "rate_to_base" numeric(18,6) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_currency_rates_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_currency_rates_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_user_currency_rates_currency_id" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_user_currency_rates_user_currency"
      ON "user_currency_rates" ("user_id", "currency_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "refresh_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "family_id" uuid NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        "replaced_by_token_id" uuid,
        "user_agent" character varying,
        "ip_address" character varying,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_refresh_tokens_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_refresh_tokens_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_refresh_tokens_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_refresh_tokens_user_id" ON "refresh_tokens" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_refresh_tokens_family_id" ON "refresh_tokens" ("family_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_refresh_tokens_token_hash" ON "refresh_tokens" ("token_hash")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_refresh_tokens_token_hash"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_refresh_tokens_family_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_refresh_tokens_user_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "refresh_tokens"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_currency_rates_user_currency"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "user_currency_rates"`);

    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "FK_users_base_currency_id"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "base_currency_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "is_onboarded"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "avatar_url"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "UQ_users_google_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "google_id"`);
    await queryRunner.query(
      `UPDATE "users" SET "password_hash" = '' WHERE "password_hash" IS NULL`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" SET NOT NULL`);

    await queryRunner.query(`ALTER TABLE "currencies" DROP COLUMN IF EXISTS "default_rate_to_usd"`);
  }
}
