# API Contract: Authentication, Google OAuth, Refresh Tokens & Danger Zone

**Base Path**: `/api/v1/auth` (and `/api/v1/danger-zone`)

---

## 1. `POST /api/v1/auth/google` (Public)

Verifies a Google Identity Services `id_token`, signs in or registers/links the user, and issues an access token + `HttpOnly` refresh cookie.

**Request Body** (`GoogleAuthRequestSchema`):

```json
{
  "idToken": "eyJhbGciOiJSUzI1NiIs..."
}
```

**Response `200 OK`**:

- Header: `Set-Cookie: cw_refresh=<opaque_token>; HttpOnly; SameSite=Lax; Path=/api/v1/auth; Max-Age=2592000` (+ `Secure` in production)
- Body (`AuthResponse`):

```json
{
  "access_token": "<jwt_15m>",
  "user": {
    "id": "uuid",
    "fullName": "Juan Pérez",
    "email": "juan@gmail.com",
    "avatarUrl": "https://lh3.googleusercontent.com/...",
    "isOnboarded": false,
    "hasPassword": false,
    "baseCurrencyId": null,
    "baseCurrency": null,
    "createdAt": "2026-12-16T23:00:00.000Z"
  }
}
```

**Errors**:

- `401 Unauthorized` (`AUTH_GOOGLE_TOKEN_INVALID` / `AUTH_GOOGLE_EMAIL_NOT_VERIFIED`).

---

## 2. `POST /api/v1/auth/refresh` (Public, Cookie-based)

Rotates the `cw_refresh` cookie, extends the 30-day sliding window, and returns a fresh `15m` access token + updated `user` profile.

**Response `200 OK`**: Same shape as `AuthResponse` + new `Set-Cookie: cw_refresh=<new_opaque_token>`.
**Errors**: `401 Unauthorized` (`AUTH_REFRESH_TOKEN_INVALID` or `AUTH_REFRESH_TOKEN_REUSED` — clears cookie and revokes token family).

---

## 3. `POST /api/v1/auth/logout` (Public, Cookie-based)

Revokes the current `cw_refresh` token in DB and clears the cookie. Returns `200 OK { "success": true }`.

---

## 4. `POST /api/v1/auth/logout-all` (Protected: `JwtAuthGuard`)

Revokes all active `refresh_tokens` for `user.id` and clears the cookie. Returns `200 OK { "success": true }`.

---

## 5. `POST /api/v1/auth/set-password` (Protected: `JwtAuthGuard`)

Allows Google-only users (`hasPassword === false`) to set a local password without `currentPassword`.

**Request Body** (`SetPasswordRequestSchema`):

```json
{
  "newPassword": "min6charsPassword"
}
```

**Response `200 OK`**: `{ "message": "Password set successfully" }`.
**Errors**: `400 Bad Request` if user already has a password.

---

## 6. `POST /api/v1/danger-zone/reset-data` & `delete-account` (Protected)

Accepts either `currentPassword` (for users with local password) OR `googleIdToken` (for Google-only users) alongside `confirmationPhrase`:

```json
{
  "confirmationPhrase": "RESTABLECER DATOS",
  "currentPassword": "...",
  "googleIdToken": "..."
}
```

`FactoryResetUseCase` resets `is_onboarded = false` (preserving `base_currency_id`) so the user re-enters `/onboarding`.
