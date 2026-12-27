# BenixMS — AI-Powered Stock & Business Management SaaS

A commercial-grade, offline-first stock and business management platform for shops, supermarkets,
wholesalers, pharmacies, warehouses, restaurants and similar businesses.

Three clients share **one business account and one central backend**:

| Client | Stack | Location |
| --- | --- | --- |
| **Web app (Vercel)** | React + TypeScript + Vite | `apps/web` |
| **Windows desktop (.exe/.msi)** | Tauri (Rust) wrapping the web UI + local SQLite | `apps/desktop` |
| **Android app (.apk/.aab)** | React Native + Expo + SQLite | `apps/mobile` |
| **Backend API** | Node.js + TypeScript + Express + PostgreSQL + Prisma | `apps/server` |
| **Shared packages** | Types, money/finance math, permissions, sync engine, AI tool schemas, validation, i18n, API client | `packages/*` |

Supported languages: **Kinyarwanda, English, French**. Currency defaults to **RWF** with others selectable.

---

## What works (implemented and tested)

- **Auth & tenancy**: registration, login, email verification, password reset, JWT access + rotating
  refresh tokens, business membership, role-based permissions enforced on the backend, tenant
  isolation on every business-scoped route.
- **Products & inventory**: catalog, aliases, categories, brands, unit conversions (e.g. 40 sacks ×
  25 kg = 1,000 kg), weighted-average costing, stock adjustments, transfers, stock movement ledger,
  low-stock/expiring queries, plan-based product limits.
- **Purchases**: records purchases with unit conversions, discounts, transport/other costs allocated
  proportionally to landed costs, updates weighted-average cost, supplier balances, partial payments,
  purchase returns, idempotency via `clientId`.
- **Sales / POS**: cart, discounts, customers/walk-in, cash/mobile money/bank/credit/split payments,
  stock validation (no overselling unless enabled), COGS + gross profit at weighted-average cost,
  invoices, PDF invoices, invoice emailing (Resend SMTP), returns/refunds, credit limit checks.
- **Customers & suppliers**: balances, credit limits, payment due dates, payments, overdue detection,
  debt reminders by email.
- **Expenses & financial reporting**: operating expenses, daily/weekly/monthly/quarterly/yearly/custom
  reports, period comparisons, best-selling/slow-moving products, payment breakdown, PDF + Excel
  export, email reports, dashboard.
- **Offline sync**: shared `SyncEngine`; devices push idempotent operations and pull incremental
  changes. Conflict resolution returns canonical server state. Windows (Tauri SQLite) and Android
  (expo-sqlite) use the same protocol; verified by cross-device tests.
- **AI assistant (DeepSeek)**: conversational assistant with business-only tools, permission checks,
  product matching and clarification, **draft → user confirmation → commit** workflow, document
  recognition for invoices (pluggable vision provider), multi-language.
- **Subscriptions & payments**: plans, trials, 14-day grace period (grace + blocked expiry), signed
  entitlements, limits, payment records, webhook + verification flow. **BenixPay** integration is
  config-driven and refuses to call until real endpoints are supplied (see `docs/BENIXPAY.md`).
- **Email (Resend SMTP)**: Nodemailer transporter, DB-backed queue with retry/backoff and
  deduplication, localized HTML templates, PDF attachments, automated report emails.
- **Admin dashboard**: businesses, plans, payments, emails, AI usage, audit logs, SMTP test.
- **Security**: bcrypt hashing, rate-limited auth, Helmet, CORS allow-list, Zod validation,
  permission middleware, audit logs, secrets on the server only, idempotent financial writes.

## Not run in this environment (needs your credentials/toolchains)

- **Binaries**: the Windows installer and Android APK/AAB must be produced on those platforms with
  `tauri build` (Rust toolchain) and `eas build` (EAS account). Source and config are complete.
- **External services** need credentials: `DEEPSEEK_API_KEY`, Resend SMTP key + verified domain,
  Postgres `DATABASE_URL`, and BenixPay credentials/endpoints from the official docs.
- **Database-backed integration tests** require a running PostgreSQL; unit/integration tests that do
  not need a DB are included and passing (see `docs/TESTING.md`).

---

## Quick start

```bash
# 1. Install (npm workspaces)
npm install

# 2. Configure environment
cp .env.example apps/server/.env        # then fill DATABASE_URL, JWT secrets, etc.

# 3. Build shared packages
npm run build:shared

# 4. Database: generate client, migrate, seed plans + admin
npm run db:generate
npm run db:migrate
npm run db:seed

# 5. Run backend and web
npm run dev:server     # http://localhost:4000
npm run dev:web        # http://localhost:5173
```

See `docs/SETUP.md`, `docs/DEPLOYMENT.md`, `docs/ENV.md`, `docs/ARCHITECTURE.md`,
`docs/API.md`, `docs/USER_GUIDE.md`, `docs/BENIXPAY.md`, `docs/TESTING.md`.

## Scripts

| Command | Description |
| --- | --- |
| `npm run build:shared` | Build i18n, shared, api-client |
| `npm run build:server` | Type-check/build backend |
| `npm run build:web` | Type-check + production build of the web app |
| `npm run build` | Build all shared packages + server + web |
| `npm test` | Run shared + server test suites |
| `npm run dev:server` / `dev:web` | Development servers |
| `npm run db:generate` / `db:migrate` / `db:seed` | Prisma workflow |

## Repository layout

```
benixMS/
├─ apps/
│  ├─ server/      Express + Prisma API, AI tools, email, sync, subscriptions
│  ├─ web/         React/Vite web app (Vercel) — also the UI wrapped by Tauri
│  ├─ desktop/     Tauri v2 shell + SQLite offline adapter
│  └─ mobile/      Expo app + SQLite offline adapter
├─ packages/
│  ├─ shared/      money, finance, inventory, permissions, subscription, sync engine, AI tool schemas, validation
│  ├─ i18n/        rw/en/fr dictionaries + translator
│  └─ api-client/  typed BenixClient
├─ docs/
└─ .env.example
```
