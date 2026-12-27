# Testing & QA

## Run the suites

```bash
npm test
# or
npm run test -w @benixms/shared
npm run test -w @benixms/server
```

## Current results

- `@benixms/shared`: **43 tests passing** (6 files)
  - `finance.test.ts` — line/sale totals, discounts, gross/net profit, weighted-average costing,
    landed-cost allocation, inventory valuation.
  - `inventory.test.ts` — direct/reverse/chained unit conversions (40 sacks × 25 kg = 1,000 kg),
    missing conversion path, stock availability, stock levels.
  - `permissions.test.ts` — owner-all, cashier cannot edit purchase prices/add purchases, stock
    manager can purchase/adjust but not sell, accountant reports, custom permission overrides.
  - `subscription.test.ts` — active/grace/grace-warning(day 11–14)/expired states, entitlement
    sign/verify + tamper rejection, plan limits, 2-day sync-interval policy.
  - `sync.test.ts` — Windows purchase → Android, Android sale → Windows, idempotent duplicate
    prevention, offline pending preserved on network failure, conflict resolution with canonical state.
  - `ai-tools.test.ts` — tool descriptions + Zod schemas for sale/purchase/payment drafts and periods.
- `@benixms/server`: **27 tests passing** (6 files)
  - `periods.test.ts` — today/yesterday/week/month/last-month/year/custom bounds and previous-period.
  - `templates.test.ts` — rw/en/fr email rendering + HTML escaping + report template.
  - `ai-tools.test.ts` — tool definitions have JSON schema; cashier cannot create purchase draft;
    stock manager cannot read customer debts; accountant cannot record a sale; invalid args rejected;
    unknown tool rejected.
  - `pdf.test.ts` — invoice PDF generation produces a valid `%PDF-` buffer.
  - `benixpay.test.ts` — unconfigured adapter refuses to call; webhook signature rejects unverified.
  - `schedule.test.ts` — automated report schedule due logic (daily/Monday/monthly).
- `npm run build` — shared packages, server, and web app all compile cleanly.

## Finalization additions covered by build/tests

- Backend: mutation audit logging, notifications (low stock, subscription, overdue debts,
  low-stock digest), scheduled report emails per `ReportSchedule`, plan limits for branches / devices /
  AI requests, business suspend/reactivate, data export + backup records, sync status endpoint,
  global API rate limiting.
- API client: export/backups, report schedules, sync status, admin suspend + email retry.
- Web: Notifications page, sale returns, stock transfers, data export, automated report schedules,
  admin suspend/reactivate.
- CI workflow added at `.github/workflows/ci.yml`.

## Database-backed tests

Tests that require PostgreSQL (full sale/purchase transactions, sync endpoints, email delivery,
subscriptions, BenixPay) are not included as automated unit tests because they need a live database
and external credentials. To verify them against a real database:

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
# start the API and exercise the endpoints in docs/API.md (or write Vitest integration tests
# against a test database and run them with DATABASE_URL set).
```

Recommended manual checks after deployment:
1. Create a business, add a product, record a purchase, sell in POS; confirm stock and gross profit.
2. Record a credit sale, take a partial payment, confirm customer balance and invoice status.
3. Ask the AI: "How much profit did I make today?" and "I sold 2 Rice ABC for 5,000" →
   confirm the draft → verify the sale is recorded exactly once.
4. Upload an invoice image (with a vision provider configured) and review extracted items.
5. Register a second device/business user; record a sale on one, sync, confirm it appears on the other.
6. Test `POST /api/admin/smtp/test` and queue an invoice email; check `EmailLog`.
7. Let a subscription approach expiry to observe grace-period warnings and expiry blocking.
