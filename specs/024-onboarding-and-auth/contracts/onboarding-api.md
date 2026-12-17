# API Contract: Onboarding Completion

**Base Path**: `/api/v1/onboarding` (Protected: `JwtAuthGuard`)

---

## 1. `POST /api/v1/onboarding/complete`

Atomically completes user onboarding inside a `SERIALIZABLE` database transaction.

**Request Body** (`CompleteOnboardingRequestSchema`):

```json
{
  "baseCurrencyId": "uuid",
  "accounts": [
    {
      "name": "Efectivo en mano",
      "currencyId": "uuid",
      "initialBalance": 25000
    },
    {
      "name": "Mercado Pago",
      "currencyId": "uuid",
      "initialBalance": 0
    }
  ],
  "creditCards": [
    {
      "name": "Visa Santander",
      "currencyId": "uuid",
      "defaultClosingDay": 20,
      "defaultDueDay": 5,
      "creditLimit": 500000,
      "openingBalance": 10000
    }
  ]
}
```

**Response `201 Created`** (`CompleteOnboardingResponse`):

```json
{
  "success": true,
  "initialAssets": 25000,
  "initialLiabilities": 10000,
  "initialNetWorth": 15000,
  "openingTransactionId": "uuid | null",
  "accountsCreated": 2,
  "creditCardsCreated": 1,
  "user": {
    "id": "uuid",
    "fullName": "Juan Pérez",
    "email": "juan@gmail.com",
    "isOnboarded": true,
    "hasPassword": false,
    "baseCurrencyId": "uuid"
  }
}
```

**Errors**:

- `409 Conflict` (`ONBOARDING_ALREADY_COMPLETED`) if `user.isOnboarded === true`.
- `400 Bad Request` on invalid currency, negative initial balances, or invalid card closing/due days.
