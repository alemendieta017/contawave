# API Contract: Multi-Tenant Currencies

**Base Path**: `/api/currencies` (Protected: `JwtAuthGuard`)

---

## 1. `GET /api/currencies`

Returns the global currency catalog resolved for the authenticated user's `baseCurrencyId` and `user_currency_rates`.

**Response `200 OK`**:

```json
[
  {
    "id": "uuid",
    "code": "ARS",
    "name": "Peso Argentino",
    "symbol": "$",
    "decimalPlaces": 2,
    "isBase": true,
    "rateToBase": 1
  },
  {
    "id": "uuid",
    "code": "USD",
    "name": "Dólar Estadounidense",
    "symbol": "u$s",
    "decimalPlaces": 2,
    "isBase": false,
    "rateToBase": 1150.0
  }
]
```

---

## 2. `PUT /api/currencies/:id/rate`

Upserts the authenticated user's custom exchange rate in `user_currency_rates` without affecting other users.

**Request Body**:

```json
{
  "rateToBase": 1200.5
}
```

**Errors**:

- `400 Bad Request` if attempting to set a rate != 1 on the user's own base currency or `rateToBase <= 0`.
- `404 Not Found` if currency ID does not exist.
