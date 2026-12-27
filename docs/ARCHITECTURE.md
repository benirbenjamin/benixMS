# Architecture

## Overview

```
┌────────────────┐     ┌────────────────┐     ┌────────────────┐
│ Web (Vercel)   │     │ Windows (Tauri)│     │ Android (Expo) │
│ React + Vite   │     │ Web UI + SQLite│     │ RN + SQLite    │
└───────┬────────┘     └───────┬────────┘     └───────┬────────┘
        │  HTTPS REST (JWT)     │  sync push/pull     │
        └───────────────────────┼─────────────────────┘
                                ▼
                     ┌─────────────────────┐
                     │ Express API (Node)  │
                     │ auth, RBAC, tenant  │
                     │ services, AI tools  │
                     │ email queue, sync   │
                     └─────────┬───────────┘
                               ▼
                     ┌─────────────────────┐
                     │ PostgreSQL (Prisma) │
                     └─────────────────────┘
```

Devices never share a SQLite file. Each device keeps a local SQLite database and synchronizes with
the central backend.

## Monorepo packages

- `@benixms/shared` — pure, framework-free logic:
  - `money.ts` (Decimal arithmetic, currency formatting)
  - `finance.ts` (line/sale totals, weighted-average cost, COGS, gross/net profit, landed costs)
  - `inventory.ts` (unit conversion graph, stock checks, stock level)
  - `permissions.ts` (role → permission matrix, custom overrides)
  - `subscription.ts` (grace-period state machine, entitlement signing/verification via JWS, limits,
    sync-interval policy)
  - `sync.ts` (sync protocol types + `SyncEngine`)
  - `ai-tools.ts` (tool arg Zod schemas, descriptions, draft shapes)
  - `validation.ts` (Zod input schemas shared by server and clients)
- `@benixms/i18n` — rw/en/fr dictionaries and a `translate` helper with English fallback.
- `@benixms/api-client` — `BenixClient` with automatic token refresh on 401.

## Backend

- **Tenant isolation**: every business-scoped route is mounted under
  `/api/businesses/:businessId` behind `requireAuth` + `requireBusiness`, which loads the caller's
  active membership and rejects non-members. Services always filter by `businessId`. There is no
  path to another tenant's data.
- **RBAC**: `requirePermission('...')` checks the role matrix (or custom permissions) on the backend.
  The AI tool executor re-checks permissions for every tool.
- **Financial correctness**: all money uses `Decimal`. Transactions run inside Prisma interactive
  transactions. Every stock-changing operation writes a `StockMovement` with before/after balance.
- **Idempotency**: sales, purchases, payments, expenses and stock adjustments accept a `clientId`
  (unique). Re-submitting the same operation returns the existing record instead of duplicating it.
  AI confirms use the draft id as an idempotency key and an atomic status claim.
- **Auth**: bcrypt password hashing; short-lived JWT access tokens; opaque refresh tokens stored
  hashed, rotated on refresh; email verification and password reset tokens stored hashed with TTL.

### Financial rules

- **Weighted-average costing** (moving average): on purchase,
  `newAvg = (oldQty*oldAvg + baseQty*landedUnitCost) / (oldQty + baseQty)`. Purchase overheads are
  allocated proportionally to line value before updating the average. The model has a `costingMethod`
  field (architecture supports FIFO later; weighted average is implemented).
- **Sales**: `COGS = baseQty * weightedAvgCost` at the time of sale; `grossProfit = netTotal - COGS`.
  `netTotal` is the sale total after line and extra discounts.
- **Returns** reduce revenue and reverse COGS; revenue figures are net of returns.
- **Net profit** = gross profit − operating expenses (rent, salaries, transport, etc.).
- The system distinguishes revenue, cash received (payments IN), unpaid credit (customer debts),
  supplier debts, and inventory value.

### Subscription state machine

- **active**: `now ≤ currentPeriodEnd` — full access.
- **grace**: within `graceDays` (default 14) after expiry — full access, renewal warnings; stronger
  warnings in the last 4 grace days.
- **expired**: beyond grace — new transactions blocked (`402 SUBSCRIPTION_EXPIRED`), login and
  renewal remain available, **no data is deleted**.
- Access is computed with server time. A short-lived signed entitlement (JWS) is returned to clients
  for display/offline awareness, but the server remains the source of truth.
- The **2-day sync-interval policy** is separate from the 14-day grace period and is configurable.

### Offline sync protocol

1. Client records an operation locally with a unique `clientId` (idempotency key) and device-generated
   `entityId` (UUID), stores it as pending, and updates its local state.
2. `SyncEngine.sync()` pushes pending operations in batches to `/sync/push`.
3. Server checks `SyncRecord(businessId, clientId)`: if seen → `duplicate`; else applies the operation
   in a transaction and records it. Insufficient stock for offline sales → `conflict` with the
   canonical product snapshot. Results are `applied | duplicate | conflict | failed`.
4. Only `applied`/`duplicate` operations are cleared from the pending queue; network failures keep
   them pending (never lost) and are retried with exponential backoff.
5. Client pulls changes since its last cursor (`/sync/pull?since=...`) and applies them locally.

Cross-device behavior is verified by tests (`packages/shared/src/sync.test.ts`): a purchase made on a
"Windows" device appears on "Android", and a sale made on "Android" appears on "Windows".

### AI assistant architecture

- The model never touches SQL. It can only call predefined backend tools with Zod-validated
  arguments. Each tool validates user, business, permissions, stock, and financial consistency.
- Read tools query real data (`get_sales_summary`, `get_profit_summary`, `get_trending_products`,
  `get_customer_debts`, `get_low_stock_products`, `get_expiring_products`, `get_business_report`, …).
- **Draft tools** (`create_sale_draft`, `create_purchase_draft`, `create_payment_draft`,
  `create_expense_draft`) compute totals and product matching and persist a pending `AiDraft` with a
  hashed confirm token. They never commit. The model receives only a summary (not the token).
- **Confirmation** happens through `POST /api/businesses/:id/ai/drafts/:draftId/confirm` from the UI
  with the token; this re-checks permissions and claims the draft atomically before committing.
  Only backend success is reported as success.
- Clarification: ambiguous product/customer/supplier names return `needsClarification` with
  candidates so the model asks the user instead of guessing.
- Conversations are per business+user; drafts expire (30 min) and cannot be reused accidentally.
- Document recognition: `POST /ai/documents/parse` sends the image to the configured vision provider,
  extracts structured items, matches them to products, flags uncertain values, and returns a review
  payload. Nothing is committed; the user reviews before creating a purchase draft.

### Email

- All emails are queued in `EmailLog` (dedupe by `dedupeKey` where applicable) and delivered by a
  background worker with retry/backoff (max 3 attempts). Statuses: `PENDING`, `SENT`, `FAILED`.
- Templates: invoice (PDF attached), debt reminder, report (PDF attached), verification, password
  reset, welcome, subscription — localized in rw/en/fr.
- Recipients are validated; SMTP secrets never leave the server.

### Admin

- Separate `/api/admin` routes behind `requireAuth` + `requirePlatformAdmin`.
- Overview metrics, business list with subscription/devices, payments, emails, AI usage by tool,
  audit logs, plan CRUD, SMTP connection test. Administrative access is auditable