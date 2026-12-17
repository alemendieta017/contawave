# Quickstart & Validation Guide: SCO-47

**Feature**: `024-onboarding-and-auth`

---

## 1. Environment Variables

### Backend (`backend/.env` or Docker Compose)

```env
JWT_SECRET=your_jwt_secret
JWT_ACCESS_EXPIRES_IN=15m
REFRESH_TOKEN_TTL_DAYS=30
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
CORS_ORIGIN=http://localhost:3000
APP_URL=http://localhost:3000
```

### Frontend (`frontend/.env.local` or Docker `--build-arg`)

```env
NEXT_PUBLIC_API_URL=http://localhost:3001/api
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
```

---

## 2. Database Migration

```bash
npm run migration:run --workspace=backend
```

---

## 3. Automated Verification

```bash
npm run validate
```

---

## 4. End-to-End Manual Scenarios

1. **Email Signup + Onboarding (with balances & card)**:
   - Register at `/signup` → verify automatic redirect to `/onboarding`.
   - Select `ARS` (Step 1) → select `Efectivo en mano` (`25000`) and `Mercado Pago` (`0`) (Step 2) → add 1 credit card with `10000` balance (Step 3) → verify Step 4 shows `Patrimonio Neto Inicial: $ 15.000,00`.
   - Verify Balance Sheet balances ($\sum \text{Debe} = \sum \text{Haber}$) and 12 monthly periods exist.
2. **Google OAuth + Skip `$0` + Factory Reset**:
   - Sign in with Google at `/login` → verify avatar in header and redirect to `/onboarding`.
   - Complete onboarding with "Omitir y empezar en $0".
   - In `/settings`, set a local password or trigger Factory Reset with fresh Google re-authentication → verify redirect back to `/onboarding`.
3. **Silent Refresh & Multi-User Currency Isolation**:
   - With `JWT_ACCESS_EXPIRES_IN=10s`, wait 12s and navigate between `/transactions` and `/accounts` → verify transparent `POST /api/v1/auth/refresh` and zero `localStorage` tokens.
   - Verify two users with `PYG` and `USD` base currencies have isolated rates and formatting.
