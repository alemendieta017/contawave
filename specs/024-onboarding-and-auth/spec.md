# Feature Specification: Onboarding de Aplicación, Google OAuth y Gestión de Sesiones (SCO-47)

**Feature Branch**: `024-onboarding-and-auth`

**Created**: 2026-12-16

**Status**: Draft

**Input**: Epic SCO-47 ("Onboarding de aplicación") including subtasks SCO-34 ("Redefinir creación de cuentas en onboarding"), SCO-48 ("Crear flujo de onboarding"), SCO-49 ("Implementar Google OAuth"), and SCO-52 ("Gestionar tiempo de sesión y refresh token").

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Gestión Segura de Sesiones con Refresh Tokens (SCO-52) (Priority: P1)

As a ContaWave user, I want my session to remain active seamlessly across page reloads and multi-week usage without exposing long-lived credentials in browser storage, and I want the ability to sign out of all devices if needed, so that my financial data stays both convenient to access and protected.

**Why this priority**: Session security and reliability underpin every authenticated flow, including onboarding, Google OAuth, and daily transaction entry.

**Independent Test**: Can be tested by signing in, reloading the application, letting the short-lived access token expire while making concurrent API requests, verifying silent renewal without losing in-progress form state, and testing global sign-out.

**Acceptance Scenarios**:

1. **Given** an authenticated user whose short-lived access token has expired while they still hold a valid refresh session, **When** they trigger one or more simultaneous actions in the application, **Then** the system silently renews the session once, completes all pending actions transparently, and extends the rolling 30-day session window.
2. **Given** an authenticated user who reloads the browser tab, **When** the application initializes, **Then** it restores the session silently without requiring credentials again and without reading sensitive session tokens from local storage.
3. **Given** a compromised or previously rotated refresh token is presented again, **When** the system detects token reuse, **Then** it immediately revokes the entire session family and requires fresh authentication.
4. **Given** an authenticated user in Security Settings, **When** they choose to close all active sessions, **Then** all their active sessions across devices are revoked immediately.
5. **Given** a user changes or resets their password or deletes their account, **When** the action completes, **Then** all active refresh sessions for that user are revoked.

---

### User Story 2 - Acceso Rápido con Google OAuth y Seguridad sin Contraseña (SCO-49) (Priority: P1)

As a new or returning user, I want to sign up or sign in with my Google account in one click, and if I signed up with Google without a local password, I still want to set a password later or perform sensitive account actions safely.

**Why this priority**: Removing signup friction is essential for user acquisition and pairs directly with the fast onboarding experience.

**Independent Test**: Can be tested by signing in with a verified Google account (both new user and existing email user), verifying profile avatar display, setting a local password in Security Settings, and executing Danger Zone actions using fresh Google re-authentication.

**Acceptance Scenarios**:

1. **Given** a new user on the home, login, or signup screen, **When** they authenticate with a verified Google account, **Then** the system creates their account, stores their Google identity and avatar, starts an authenticated session, and routes them to the onboarding wizard.
2. **Given** an existing user registered with email and password, **When** they sign in with a Google account using the exact same verified email address, **Then** the system links their Google identity to the existing account while preserving their existing password login.
3. **Given** a Google-only user without a local password, **When** they visit Security Settings, **Then** they can set a new local password without being asked for a current password.
4. **Given** a Google-only user without a local password, **When** they initiate a Factory Reset or Account Deletion in the Danger Zone, **Then** the system requires fresh Google re-authentication instead of a password alongside the confirmation phrase.
5. **Given** a Google identity token with an unverified email or invalid signature, **When** submitted to authentication, **Then** the system rejects the request and does not create or link any account.

---

### User Story 3 - Selección de Moneda Principal Multi-Usuario (SCO-48 Paso 1) (Priority: P1)

As a ContaWave user from any supported country, I want to choose my primary reporting currency during onboarding (with smart regional pre-selection) and have my exchange rates isolated from other users, so that all my balances, budgets, and reports reflect my real local currency.

**Why this priority**: Every account, transaction, and opening balance depends on the user's primary currency.

**Independent Test**: Can be tested by onboarding two users with different primary currencies (e.g., `PYG` and `USD`), updating an exchange rate for one user, and verifying that the other user's base currency, formatting, and exchange rates remain unaffected.

**Acceptance Scenarios**:

1. **Given** a user on Step 1 of onboarding, **When** the screen loads, **Then** the system pre-selects a recommended primary currency based on browser region/locale and allows choosing from supported currencies (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`).
2. **Given** a user who completes onboarding with a chosen primary currency, **When** they view accounts, transactions, budgets, or reports, **Then** all consolidated totals and default monetary formatting use their chosen primary currency.
3. **Given** two users with different primary currencies or custom exchange rates, **When** one user updates a foreign currency exchange rate in Settings, **Then** only that user's rate is updated and other users' rates remain isolated.

---

### User Story 4 - Wizard de Onboarding Contable y Cuentas Iniciales (SCO-34 & SCO-48) (Priority: P1)

As a newly registered user (or a user who just performed a Factory Reset), I want a guided, jargon-free onboarding wizard to set up my primary currency, my everyday money accounts with optional starting balances, and my initial chart of categories, so that I am ready to record my first transaction in under 60 seconds with a balanced double-entry ledger.

**Why this priority**: Replaces technical accounting setup with an approachable, zero-friction first-run experience while guaranteeing strict double-entry integrity under the hood.

**Independent Test**: Can be tested end-to-end by registering a new user, verifying forced redirection to `/onboarding`, completing the wizard with starting balances (or skipping in `$0`), and verifying that system accounts (`Capital`), categories, 12 monthly periods, opening journal entry, and initial Net Worth are created atomically.

**Acceptance Scenarios**:

1. **Given** an authenticated user whose onboarding is not completed (`isOnboarded = false`), **When** they attempt to navigate to any protected route, **Then** the application redirects them to `/onboarding`.
2. **Given** a user on Step 2 ("¿Dónde tenés tu dinero hoy?"), **When** they select their primary currency in Step 1, **Then** the system displays contextual quick-select chips for popular banks/wallets matching that currency (plus a custom account option) and optional starting balance inputs.
3. **Given** a user on Step 2 who does not know their exact balances or clicks "Omitir y empezar en $0", **When** they proceed, **Then** the system allows continuing with zero balances without blocking progress.
4. **Given** a user completes onboarding with non-zero starting balances, **When** the backend processes the completion, **Then** it atomically provisions system accounts (preserving `Capital` as a mandatory system account), silently creates default income/expense categories, creates the user's liquid accounts, posts a single balanced opening compound entry against `Capital`, creates the 12 monthly periods and empty budgets for the current year, and marks onboarding as completed.
5. **Given** a user completes onboarding, **When** Step 4 (Celebration) renders, **Then** it displays their calculated Initial Net Worth and offers direct actions to go to Transactions or record their first expense.
6. **Given** an existing user who executes a Factory Reset, **When** the reset finishes, **Then** their data is cleared, their onboarding status is reset to incomplete, and they are guided through the onboarding wizard again.

---

### User Story 5 - Alta Opcional de Tarjetas de Crédito en Onboarding (SCO-48 Paso 3) (Priority: P2)

As a new user, I want Step 3 to default to a simple "No for now" path while still letting me optionally add my credit cards with their current balance, so that my initial Net Worth accurately reflects my card debt without forcing complex statement setup on day one.

**Why this priority**: Keeps day-one friction minimal while supporting users who want an accurate Net Worth immediately.

**Independent Test**: Can be tested by completing onboarding with "No por ahora" (no cards created) and by completing onboarding with one credit card having an opening balance, verifying the card appears in Credit Cards and reduces Initial Net Worth.

**Acceptance Scenarios**:

1. **Given** a user on Step 3 of onboarding, **When** the step loads, **Then** "No por ahora, quiero empezar simple (Recomendado)" is selected by default.
2. **Given** a user who chooses to add a credit card in Step 3, **When** they enter card name, closing day, due day, optional credit limit, and optional current balance, **Then** completing onboarding creates the credit card in the Credit Cards module and posts its opening balance against `Capital`, reducing Initial Net Worth accordingly.

---

### User Story 6 - Limpieza de Flujos Legados (SCO-34) (Priority: P2)

As a user managing accounts or security settings, I want obsolete account-generation buttons removed and security forms connected to real backend actions, so that the application has no dead or simulated controls.

**Why this priority**: Eliminates technical debt and confusing legacy UI uncovered during the SCO-47 audit.

**Independent Test**: Can be tested by inspecting `/accounts` when no user accounts exist (confirming the old "Generar Cuentas Predeterminadas" button is gone) and by changing a password in `/settings` (confirming it persists via the backend).

**Acceptance Scenarios**:

1. **Given** a user on `/accounts`, **When** viewing the empty state, **Then** the legacy "Generar Cuentas Predeterminadas" action is no longer present.
2. **Given** a user in `/settings` Security section, **When** they submit a password change, **Then** the request is executed against the real backend API rather than a simulated handler.

---

### Edge Cases

- **Double-submit / Replay of Onboarding Completion**: If a user attempts to call onboarding completion again after `isOnboarded` is already `true`, the system rejects the request with a conflict error without duplicating accounts, categories, or opening entries.
- **Concurrent 401 Responses**: When multiple API calls fail simultaneously due to an expired access token, only one refresh request is sent; all queued requests retry once with the new access token.
- **Existing Users Migration**: Users created prior to this feature are automatically marked `isOnboarded = true` with the default base currency (`PYG`) so they are never forced into onboarding unexpectedly.
- **Google-only User Attempting Password Login**: If a user registered exclusively via Google attempts email/password login before setting a password, the system returns a clear authentication error without crashing.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST issue short-lived access tokens (`15m` default) held in client memory and long-lived rotating refresh tokens (`30d` sliding window default) stored as `HttpOnly`, `SameSite=Lax` cookies and hashed in persistent storage.
- **FR-002**: System MUST detect refresh token reuse within a token family and immediately revoke the entire family.
- **FR-003**: System MUST provide endpoints and UI controls to refresh sessions, sign out of the current session, and sign out of all active sessions.
- **FR-004**: System MUST support Google Sign-In/Sign-Up by verifying Google ID tokens on the server, requiring verified emails, and auto-linking to existing accounts with matching email addresses.
- **FR-005**: System MUST support passwordless (Google-only) user accounts, exposing `hasPassword` in user profile, allowing password creation in Settings without a current password, and supporting fresh Google re-authentication for Danger Zone actions.
- **FR-006**: System MUST support per-user primary currency (`baseCurrencyId`) and per-user exchange rates (`user_currency_rates`) across `PYG`, `USD`, `ARS`, `BRL`, `EUR`, and `MXN` without cross-user side effects.
- **FR-007**: System MUST enforce onboarding completion (`isOnboarded`) for newly registered users and after Factory Reset, redirecting incomplete users to `/onboarding` and blocking completed users from re-running it.
- **FR-008**: System MUST execute onboarding completion atomically: set primary currency, provision/sync system accounts (preserving `Capital`), silently create default income/expense categories, create user liquid accounts, post a single balanced opening compound entry against `Capital` for non-zero balances, optionally create credit cards with opening balances, seed 12 monthly periods and empty budgets for the current year, and mark `isOnboarded = true`.
- **FR-009**: System MUST remove the legacy "Generar Cuentas Predeterminadas" flow from `/accounts` and replace the simulated password handler in `/settings` with real API integration.

### Key Entities

- **User**: Extended with `googleId`, `avatarUrl`, `isOnboarded`, `baseCurrencyId`, and nullable `passwordHash`.
- **RefreshToken**: Persistent session record with `userId`, `familyId`, `tokenHash`, `expiresAt`, `revokedAt`, `replacedByTokenId`, and device metadata.
- **Currency**: Global currency catalog (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`) with `defaultRateToUsd` seed pivot and `decimalPlaces`.
- **UserCurrencyRate**: Per-user exchange rate override (`userId`, `currencyId`, `rateToBase`).

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: 100% of new users (email or Google) complete onboarding in 4 steps or fewer and land in an operational workspace with system accounts, categories, and 12 monthly periods ready.
- **SC-002**: 100% of opening balance entries generated by onboarding satisfy $\sum \text{Debits} = \sum \text{Credits}$ with zero unbalanced transactions.
- **SC-003**: Zero session tokens are stored in `localStorage` or `sessionStorage` after implementation.
- **SC-004**: Concurrent expired-token requests trigger exactly 1 refresh call and succeed transparently in 100% of test cases.
- **SC-005**: Users with different primary currencies (`PYG`, `USD`, `ARS`, `BRL`, `EUR`, `MXN`) operate with completely isolated base currencies and exchange rates.

---

## Assumptions

- Google OAuth client IDs (`GOOGLE_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`) will be provided via environment configuration in development and production.
- In production deployments using `HttpOnly` cookies, frontend and backend will share a compatible origin/site configuration (`CORS_ORIGIN` / `APP_URL` with `credentials: true`).
- Existing users in the database will be backfilled to `isOnboarded = true` and `PYG` as base currency during migration.
