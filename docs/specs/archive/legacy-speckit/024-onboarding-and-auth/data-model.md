# Data Model: SCO-47 (Onboarding, Google OAuth & Sessions)

**Feature**: `024-onboarding-and-auth` | **Date**: 2026-12-16

---

## 1. Entity Definitions

### 1.1 `users` (Modified)

| Column             | Type          | Constraints                     | Notes                                  |
| :----------------- | :------------ | :------------------------------ | :------------------------------------- |
| `id`               | `uuid`        | PK                              | Existing                               |
| `full_name`        | `varchar`     | `DEFAULT ''`                    | Existing                               |
| `email`            | `varchar`     | `UNIQUE, NOT NULL`              | Existing                               |
| `password_hash`    | `varchar`     | **NULLABLE**                    | Null for Google-only accounts          |
| `google_id`        | `varchar`     | **UNIQUE, NULLABLE**            | Google `sub` identifier                |
| `avatar_url`       | `varchar`     | **NULLABLE**                    | Google profile picture URL             |
| `is_onboarded`     | `boolean`     | `NOT NULL, DEFAULT false`       | Backfilled `true` for existing users   |
| `base_currency_id` | `uuid`        | `FK -> currencies.id, NULLABLE` | Backfilled to `PYG` for existing users |
| `is_active`        | `boolean`     | `NOT NULL, DEFAULT true`        | Existing                               |
| `created_at`       | `timestamptz` | `NOT NULL`                      | Existing                               |
| `updated_at`       | `timestamptz` | `NOT NULL`                      | Existing                               |

### 1.2 `currencies` (Modified)

| Column                | Type            | Constraints             | Notes                                    |
| :-------------------- | :-------------- | :---------------------- | :--------------------------------------- |
| `id`                  | `uuid`          | PK                      | Existing                                 |
| `code`                | `varchar`       | `UNIQUE, NOT NULL`      | `PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN` |
| `name`                | `varchar`       | `NOT NULL`              | Display name                             |
| `symbol`              | `varchar`       | `NOT NULL`              | `₲`, `u$s`, `$`, `R$`, `€`, `MX$`        |
| `rate_to_base`        | `decimal(18,4)` | `DEFAULT 1.0`           | Legacy global fallback                   |
| `default_rate_to_usd` | `decimal(18,6)` | `NOT NULL, DEFAULT 1.0` | Seed pivot for cross-rate computation    |
| `is_base`             | `boolean`       | `DEFAULT false`         | Global default (`PYG = true`)            |
| `decimal_places`      | `int`           | `DEFAULT 2`             | `0` for `PYG`, `2` for others            |

### 1.3 `user_currency_rates` (New)

| Column         | Type            | Constraints                                       | Notes                                                        |
| :------------- | :-------------- | :------------------------------------------------ | :----------------------------------------------------------- |
| `id`           | `uuid`          | PK                                                |                                                              |
| `user_id`      | `uuid`          | `FK -> users.id ON DELETE CASCADE, NOT NULL`      |                                                              |
| `currency_id`  | `uuid`          | `FK -> currencies.id ON DELETE CASCADE, NOT NULL` |                                                              |
| `rate_to_base` | `decimal(18,6)` | `NOT NULL`                                        | `1 unit of currency_id = X units of user's base_currency_id` |
| `updated_at`   | `timestamptz`   | `NOT NULL`                                        |                                                              |

- **Unique Index**: `(user_id, currency_id)`

### 1.4 `refresh_tokens` (New)

| Column                 | Type          | Constraints                                  | Notes                                       |
| :--------------------- | :------------ | :------------------------------------------- | :------------------------------------------ |
| `id`                   | `uuid`        | PK                                           |                                             |
| `user_id`              | `uuid`        | `FK -> users.id ON DELETE CASCADE, NOT NULL` |                                             |
| `family_id`            | `uuid`        | `NOT NULL`                                   | Groups rotated tokens for reuse detection   |
| `token_hash`           | `varchar(64)` | `UNIQUE, NOT NULL`                           | SHA-256 hex of raw opaque token             |
| `expires_at`           | `timestamptz` | `NOT NULL`                                   | Sliding 30-day expiration                   |
| `revoked_at`           | `timestamptz` | `NULLABLE`                                   | Set on rotation, logout, or reuse detection |
| `replaced_by_token_id` | `uuid`        | `NULLABLE`                                   | Points to successor token ID                |
| `user_agent`           | `varchar`     | `NULLABLE`                                   | Request User-Agent                          |
| `ip_address`           | `varchar`     | `NULLABLE`                                   | Request IP                                  |
| `created_at`           | `timestamptz` | `NOT NULL`                                   |                                             |

- **Indexes**: `(user_id)`, `(family_id)`, `(token_hash)`

---

## 2. Migration & Backfill Strategy

The TypeORM migration `AddOnboardingOAuthRefreshTokensAndUserCurrencies` MUST implement both `up` and `down`:

1. **`up`**:
   - Alter `users.password_hash` to `DROP NOT NULL`.
   - Add `google_id` (unique), `avatar_url`, `is_onboarded` (`DEFAULT false`), `base_currency_id` (FK to `currencies`).
   - Add `default_rate_to_usd` to `currencies` and upsert `PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`.
   - Backfill existing `users`: `UPDATE users SET is_onboarded = true, base_currency_id = (SELECT id FROM currencies WHERE is_base = true LIMIT 1) WHERE base_currency_id IS NULL`.
   - Create `user_currency_rates` and `refresh_tokens` tables with indexes and FKs.
2. **`down`**:
   - Drop `refresh_tokens` and `user_currency_rates`.
   - Drop added columns from `users` and `currencies` (restoring `password_hash` constraint safely if needed).
