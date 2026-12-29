# Research & Architectural Decisions: SCO-47 (Onboarding, Google OAuth & Sessions)

**Feature**: `024-onboarding-and-auth` | **Date**: 2026-12-16

All architectural decisions below were resolved during `/grill-me` after auditing the codebase and Notion epic `SCO-47`.

---

## 1. Spec & Delivery Structure

- **Decision**: Unify `SCO-47` (`SCO-34`, `SCO-48`, `SCO-49`, `SCO-52`) into a single specification (`specs/024-onboarding-and-auth/`) executed in 6 dependency-ordered phases.
- **Rationale**: All four subtasks share the `users` schema migration, authentication response shape, `AuthContext` state, and `MainLayout` route guard. Splitting them would cause churn across `shared/src/index.ts`, `user.entity.ts`, and `AuthContext.tsx`.
- **Alternatives considered**: Two separate specs (Auth/Sessions first, Onboarding second) or Onboarding-only.

## 2. Multi-Tenant Base Currency & Exchange Rates

- **Decision**: Add `users.base_currency_id`, `currencies.default_rate_to_usd`, and a `user_currency_rates` table, backed by a centralized `UserCurrencyService` in the backend and an expanded `formatCurrency()` in `frontend/src/lib/utils.ts`.
- **Rationale**: Currently `currencies` is global (`isBase = true` on `PYG`, `rateToBase = 7500` on `USD`) and `PUT /api/currencies/:id/rate` mutates global rows. Supporting Step 1 of onboarding ("Choose your primary currency") requires isolating base currency and rates per user without breaking existing `PYG` users.
- **Alternatives considered**: Global pivot-only calculation without per-user rate overrides; limiting onboarding to `PYG`/`USD` only.

## 3. System Account `Capital`, Contextual Chips & Categories (SCO-34)

- **Decision**: Keep `Capital` (`systemRole = 'CAPITAL'`) as a mandatory protected system account; remove the dead "Generar Cuentas Predeterminadas" block in `/accounts`; provide currency-contextual quick-select chips in Step 2; silently seed default Income/Expense categories during onboarding completion.
- **Rationale**: Five backend modules (`AccountController`, `AdjustAccountBalanceUseCase`, `SystemAccountService`, `CreateCreditCardUseCase`, `CreateLoanUseCase`) already depend on `systemRole = 'CAPITAL'`. Removing it would break opening balances and balance reconciliation.
- **Alternatives considered**: Adding a dedicated category-selection step in the wizard; using only generic account chips without local banks/wallets.

## 4. Step 3 Credit Cards & `is_onboarded` Lifecycle (SCO-48)

- **Decision**: Step 3 defaults to "No por ahora, quiero empezar simple (Recomendado)" and optionally creates Credit Cards via `CreateCreditCardUseCase` (`openingBalance` posted against `Capital`). `is_onboarded` is blocking for new users (`MainLayout` redirects to `/onboarding`), backfilled to `true` for existing users, and reset to `false` on `FactoryResetUseCase`. Completing onboarding also seeds the 12 monthly periods and empty budgets for the current year.
- **Rationale**: Reusing `CreateCreditCardUseCase` guarantees control accounts, cycle dates, and opening statement behavior stay 100% consistent. Seeding the 12 periods ensures `/transactions`, `/budgets`, and `/reports` work immediately after onboarding.
- **Alternatives considered**: Including quick-add Loans in Step 3; making onboarding optional/dismissible.

## 5. Google OAuth & Passwordless Account Security (SCO-49)

- **Decision**: Use Google Identity Services (GIS) on the frontend sending `id_token` to `POST /api/v1/auth/google`, verified on the backend with `google-auth-library` (`GOOGLE_CLIENT_ID`). Auto-link `google_id` when `email_verified === true` matches an existing user. Expose `hasPassword` in user profile; allow passwordless users to set a password in Settings (connecting the currently simulated `SecuritySettings.tsx` to real endpoints) and re-authenticate with a fresh `googleIdToken` in Danger Zone modals.
- **Rationale**: GIS `id_token` avoids server-side OAuth redirect state complexity and works cleanly with SPA/Next.js + NestJS APIs. Fresh Google re-authentication protects destructive Danger Zone actions when `passwordHash === null`.
- **Alternatives considered**: Server-side `passport-google-oauth20` redirect flow; requiring password creation before Danger Zone access.

## 6. Session Management & Refresh Token Rotation (SCO-52)

- **Decision**: Short-lived JWT Access Token (`15m`, stored in memory only) + rotating Refresh Token (`30d` sliding window, stored in `HttpOnly`, `SameSite=Lax` cookie scoped to `/api/v1/auth` and hashed with SHA-256 in `refresh_tokens` with `family_id` reuse detection). Single-flight refresh queue in `frontend/src/services/api.ts` on `401`. Strict CORS with `credentials: true` using `CORS_ORIGIN`/`APP_URL`. Global "Cerrar sesión en todos los dispositivos" in Security Settings.
- **Rationale**: Eliminates `localStorage` token exposure to XSS, prevents race conditions on concurrent `401`s, and detects stolen refresh tokens via family revocation.
- **Alternatives considered**: Storing both tokens in `localStorage`; absolute 30-day expiration without sliding window.
