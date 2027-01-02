# API Reference (summary)

Base URL: `http://localhost:4000` (or your deployed API).
All responses use `{ "data": ... }` on success and `{ "error": { "code", "message", "details"? } }`
on failure. Business-scoped routes require `Authorization: Bearer <accessToken>` and membership of
`:businessId`.

## Auth

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/auth/register` | name, email, password, language |
| POST | `/api/auth/login` | returns user + tokens |
| POST | `/api/auth/refresh` | rotates refresh token |
| POST | `/api/auth/logout` | revokes refresh token |
| GET | `/api/auth/me` | user + memberships |
| POST | `/api/auth/forgot-password` | queues reset email |
| POST | `/api/auth/reset-password` | token + password |
| POST | `/api/auth/verify-email` | token |

## Public

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | liveness |
| GET | `/api/plans` | active subscription plans |
| POST | `/api/webhooks/flutterwave` | Flutterwave webhook (verified live with Flutterwave by transaction ID) |

## Businesses (user-level)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/businesses` | list the caller's businesses |
| POST | `/api/businesses` | create a business (owner membership, default branch, trial subscription) |

## Business-scoped (`/api/businesses/:businessId/...`)

### Profile, branches, employees, devices
- `GET /` · `PATCH /` — profile/settings
- `GET /branches` · `POST /branches`
- `GET /members` · `POST /members` (invite) · `PATCH /members/:memberId`
- `GET /devices`

### Products & stock
- `GET /products` (search, categoryId, barcode, lowStock, take, skip)
- `POST /products` · `GET /products/:productId` · `PATCH /products/:productId` · `DELETE /products/:productId`
- `GET /categories` · `POST /categories`
- `POST /stock/adjust` · `POST /stock/transfer` · `GET /stock/movements`

### Sales / POS
- `GET /sales` · `POST /sales` · `GET /sales/:saleId`
- `POST /sales/:saleId/return`
- `GET /sales/:saleId/invoice.pdf`
- `POST /sales/:saleId/invoice/email`

### Purchases
- `GET /purchases` · `POST /purchases` · `GET /purchases/:purchaseId`
- `POST /purchases/:purchaseId/return`

### Customers, suppliers, debts
- `GET /customers` · `POST /customers` · `PATCH /customers/:customerId`
- `POST /customers/:customerId/payments`
- `GET /debts` · `POST /debts/remind`
- `GET /suppliers` · `POST /suppliers` · `POST /suppliers/:supplierId/payments`

### Expenses
- `GET /expenses` · `POST /expenses`

### Reports
- `GET /reports/dashboard`
- `GET /reports/summary?period=...&from=...&to=...`
- `GET /reports/summary.pdf` · `GET /reports/summary.xlsx`
- `POST /reports/email` (recipients[])
- `GET /reports/low-stock`
- `GET /report-schedules` · `POST /report-schedules` · `PATCH /report-schedules/:scheduleId` · `DELETE /report-schedules/:scheduleId`
- `GET /export` (full business JSON export; records a backup) · `GET /backups`

### AI assistant
- `POST /ai/chat` — `{ conversationId?, message, language? }` → `{ conversationId, message, drafts[], toolCalls[] }`
- `GET /ai/conversations` · `GET /ai/conversations/:id/messages`
- `POST /ai/drafts/:draftId/confirm` — `{ confirmToken }` (commits the draft)
- `POST /ai/drafts/:draftId/cancel`
- `POST /ai/documents/parse` — `{ imageBase64, mimeType, language? }`

### Sync (offline devices)
- `POST /sync/push` — `{ deviceId, operations[] }` → per-operation `applied|duplicate|conflict|failed`
- `GET /sync/pull?deviceId=...&since=<ISO>` → changes since cursor + new cursor
- `GET /sync/status?deviceId=...` → last sync + 2-day interval policy status

### Subscription & notifications
- `GET /subscription` — status, plan, access, limits, signed entitlement
- `POST /subscription/payments` — `{ planId, months, currency }` → initiates Flutterwave payment
- `GET /subscription/payments/:reference` — status (verified live with Flutterwave)
- `GET /notifications` · `POST /notifications/:id/read`

## Admin (`/api/admin`, platform admin only)
- `GET /overview` · `GET /businesses` · `GET /payments` · `GET /emails` · `GET /ai-usage`
- `GET /audit-logs` · `POST /smtp/test`
- `POST /plans` · `PATCH /plans/:planId`
- `PATCH /businesses/:businessId/suspend` — `{ suspended, reason? }`
- `POST /emails/:emailLogId/retry` — requeue a failed email

### Common error codes
`UNAUTHENTICATED`, `INVALID_TOKEN`, `FORBIDDEN`, `VALIDATION_ERROR`, `NOT_FOUND`,
`INSUFFICIENT_STOCK`, `CUSTOMER_REQUIRED_FOR_CREDIT`, `CREDIT_LIMIT_EXCEEDED`,
`UNIT_CONVERSION_MISSING`, `SUBSCRIPTION_EXPIRED` (402), `PLAN_LIMIT` (402), `DEVICE_LIMIT` (402),
`ACCOUNT_SUSPENDED` (403), `SCHEDULE_NOT_FOUND`,
`AI_NOT_CONFIGURED` (503), `VISION_NOT_CONFIGURED` (503), `FLUTTERWAVE_NOT_CONFIGURED` (503), `FLUTTERWAVE_ERROR`, `FLUTTERWAVE_TIMEOUT`,
`DRAFT_EXPIRED`.
