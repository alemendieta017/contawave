# Implementation Plan: Onboarding de Aplicación, Google OAuth y Gestión de Sesiones (SCO-47)

**Branch**: `024-onboarding-and-auth` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/024-onboarding-and-auth/spec.md`

---

## Summary

Implement the complete **SCO-47** epic across three integrated pillars:

1. **Session & Refresh Token Architecture (SCO-52)**: `15m` in-memory JWT Access Token + `30d` sliding rotating Refresh Token in `HttpOnly` cookie backed by `refresh_tokens` (SHA-256 hash + `family_id` reuse detection), single-flight `401` retry queue in `frontend/src/services/api.ts`, strict CORS (`credentials: true`), and zero token persistence in `localStorage`.
2. **Google OAuth & Passwordless Security (SCO-49)**: Google Identity Services (GIS) `id_token` verification via `google-auth-library`, verified-email auto-linking, `hasPassword` profile flag, `POST /api/v1/auth/set-password`, real `SecuritySettings.tsx` integration, and fresh Google re-authentication in Danger Zone modals.
3. **Multi-Tenant Currency & 4-Step Onboarding Wizard (SCO-34 & SCO-48)**: Per-user `base_currency_id` and `user_currency_rates` (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`) via `UserCurrencyService`, atomic `POST /api/v1/onboarding/complete` (`SERIALIZABLE` transaction preserving `Capital`, seeding categories + 12 periods + balanced opening compound entry + optional credit cards), blocking `/onboarding` route guard in `MainLayout.tsx`, `FactoryResetUseCase` reset of `is_onboarded = false`, and removal of the legacy "Generar Cuentas Predeterminadas" flow in `/accounts`.

---

## Technical Context

**Language/Version**: TypeScript 5.x (Node.js 20+ / NestJS 11 backend, Next.js 16 + React 19 frontend, `@sistema-contable/shared` Zod contracts).
**Primary Dependencies**:

- Backend: `@nestjs/common`, `@nestjs/jwt`, `@nestjs/passport`, `typeorm`, `bcrypt`, `zod`, `cookie-parser`, `google-auth-library`.
- Frontend: `next`, `react`, `tailwindcss` v4, `lucide-react`, `@react-oauth/google` (or GIS script), `zod`.
  **Storage**: PostgreSQL 16 via TypeORM with versioned reversible migrations (`migrationsRun: true` in production).
  **Testing**: Jest (`npm test` across `backend` and `frontend`), React Testing Library, `npm run validate` (`type-check && lint && test`).
  **Target Platform**: Web (mobile-first `320px+` & desktop) + Docker Compose / containerized production.
  **Project Type**: Monorepo (`shared/`, `backend/`, `frontend/`).
  **Constraints**:
- Strict double-entry ($\sum \text{Debe} = \sum \text{Haber}$) inside `SERIALIZABLE` transactions for all opening entries.
- Zero magic strings; all enums/schemas/presets in `@sistema-contable/shared`.
- Zero `localStorage` usage for auth tokens; `credentials: 'include'` on all auth/API requests.
- Brand Manual compliance (`Plus Jakarta Sans`, `rounded-xl`, `tabular-nums`, no arbitrary Tailwind bracket values, touch targets $\ge 44$px).

---

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principle                                          | Status | Verification                                                                                                                                                                                                       |
| :------------------------------------------------- | :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I. Double-Entry Bookkeeping & Ledger Integrity** | PASS   | Onboarding opening balances post a single balanced compound entry ($\sum \text{Debe} = \sum \text{Haber}$) against `CAPITAL`; credit card opening balances reuse `CreateCreditCardUseCase` (`CREDIT_CARD` origin). |
| **II. Clean Architecture & SOLID**                 | PASS   | `UserCurrencyService`, `RefreshTokenService`, `GoogleTokenVerifierService` (port/adapter), and `CompleteOnboardingUseCase` reside in `application/`, keeping controllers thin and domain pure.                     |
| **III. Monorepo & Unified Type Safety**            | PASS   | All new DTOs, error codes, `UserProfile`, and onboarding presets live in `shared/src/index.ts`.                                                                                                                    |
| **IV. Budgetary Control & Personal Domain**        | PASS   | Onboarding seeds 12 monthly periods and empty budgets for the current year so budgeting works immediately.                                                                                                         |
| **V. Strict TDD & Quality Verification**           | PASS   | Unit/integration specs planned for every new service, use case, and UI flow; `npm run validate` required.                                                                                                          |
| **VI. Prevention of Magic Strings**                | PASS   | `AuthErrorCode`, `SystemRole`, `ONBOARDING_ACCOUNT_PRESETS_BY_CURRENCY`, and `ONBOARDING_DEFAULT_CATEGORIES` centralized in `shared/`.                                                                             |
| **VII. Mandatory ESLint Compliance**               | PASS   | Zero errors/warnings enforced via `npm run lint` and Prettier `format:check`.                                                                                                                                      |

---

## Project Structure

### Documentation (this feature)

```text
specs/024-onboarding-and-auth/
├── spec.md                  # Feature specification (SCO-47)
├── checklists/
│   └── requirements.md      # Spec quality checklist
├── plan.md                  # This file
├── research.md              # Architectural decisions from /grill-me
├── data-model.md            # Entities, columns, indexes & migration plan
├── quickstart.md            # E2E validation & env setup guide
└── contracts/
    ├── auth-api.md          # Auth, Google OAuth, Refresh & Danger Zone contracts
    ├── currency-api.md      # Multi-tenant currency & rate contracts
    └── onboarding-api.md    # Onboarding completion & presets contracts
```

### Source Code (repository root)

```text
shared/src/
└── index.ts                 # Extended UserSchema, AuthErrorCode, Onboarding & Google schemas/presets

backend/src/
├── main.ts                  # cookieParser() + strict CORS (credentials: true)
├── application/
│   ├── auth/
│   │   ├── refresh-token.service.ts
│   │   └── google-token-verifier.service.ts
│   ├── currencies/
│   │   └── user-currency.service.ts
│   ├── onboarding/
│   │   └── complete-onboarding.use-case.ts
│   └── danger-zone/         # Updated FactoryResetUseCase & DeleteUserAccountUseCase
└── infrastructure/
    ├── auth/                # Updated AuthModule, AuthService
    ├── controllers/         # Updated AuthController, CurrencyController, DangerZoneController + OnboardingController
    └── database/
        ├── entities/        # Updated UserEntity, CurrencyEntity + RefreshTokenEntity, UserCurrencyRateEntity
        ├── migrations/      # Reversible migration + backfill
        └── seeds/           # Updated base.scenario.ts & default.scenario.ts

frontend/src/
├── app/
│   ├── onboarding/page.tsx  # 4-step onboarding wizard route
│   ├── accounts/page.tsx    # Remove legacy default accounts generator
│   ├── settings/page.tsx    # Excel export via api.reports.downloadExcel()
│   ├── login/page.tsx       # Add GoogleSignInButton
│   ├── signup/page.tsx      # Add GoogleSignInButton
│   └── page.tsx             # Add GoogleSignInButton, remove localStorage token reads
├── components/
│   ├── auth/GoogleSignInButton.tsx
│   ├── onboarding/          # OnboardingWizard, StepBaseCurrency, StepMoneyAccounts, StepCreditCards, StepCelebration
│   ├── layout/HeaderProfileMenu.tsx
│   ├── settings/            # FactoryResetModal, DeleteAccountModal (password or Google re-auth)
│   ├── SecuritySettings.tsx # Real changePassword/setPassword + logout-all
│   └── MainLayout.tsx       # useAuth() guard + /onboarding redirect
├── context/AuthContext.tsx  # Silent refresh hydration on mount, in-memory token
├── lib/utils.ts             # Expanded formatCurrency() for PYG, USD, ARS, BRL, EUR, MXN
└── services/api.ts          # In-memory accessToken + single-flight 401 refresh queue
```

---

## Phased Execution Roadmap

1. **Phase 1 — Shared Contracts, Schema & Migration**: Extend `shared/src/index.ts`, add TypeORM entities (`RefreshTokenEntity`, `UserCurrencyRateEntity`), update `UserEntity` & `CurrencyEntity`, create reversible migration with backfill, and update seeders.
2. **Phase 2 — Multi-Tenant Currency Engine**: Implement `UserCurrencyService`, refactor backend modules to resolve user-specific `baseCurrency` and `rateToBase`, and expand `formatCurrency()` on frontend.
3. **Phase 3 — Session & Refresh Token Architecture (SCO-52)**: Enable `cookie-parser` + strict CORS, implement `RefreshTokenService` with rotation & reuse detection, update `AuthService`/`AuthController`, and implement in-memory token + single-flight `401` retry queue in `api.ts` & `AuthContext.tsx`.
4. **Phase 4 — Google OAuth & Passwordless Security (SCO-49)**: Implement `GoogleTokenVerifierService`, `/auth/google`, `/auth/set-password`, `GoogleSignInButton`, real `SecuritySettings.tsx`, avatar in `HeaderProfileMenu.tsx`, and Google re-auth in `FactoryResetUseCase` / `DeleteUserAccountUseCase` & modals.
5. **Phase 5 — Atomic Onboarding Backend (SCO-34 & SCO-48)**: Implement `CompleteOnboardingUseCase` & `OnboardingController` (`POST /api/v1/onboarding/complete`) with `SERIALIZABLE` transaction, system account sync, silent categories, compound opening entry, optional credit cards, and 12-period seeding.
6. **Phase 6 — Onboarding Wizard UI, Guard & Legacy Cleanup (SCO-34 & SCO-48)**: Build `/onboarding` 4-step wizard following the Brand Manual, enforce `isOnboarded` guard in `MainLayout.tsx`, remove legacy default accounts generator in `/accounts`, and run `npm run validate`.
