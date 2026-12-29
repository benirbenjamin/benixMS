# Local Setup

## Prerequisites

- Node.js 20+ (tested on Node 22)
- PostgreSQL 14+
- Optional: Rust + Tauri prerequisites (Windows desktop build)
- Optional: Expo EAS CLI + account (Android build)

## 1. Install workspace dependencies

```bash
npm install
```

Dependencies are hoisted to the repository root via npm workspaces. If Prisma's engine download
hangs on a slow network, run `npm install --ignore-scripts` and then `npm run db:generate`.

## 2. Configure the backend environment

Copy the example file and edit it:

```bash
cp .env.example apps/server/.env
```

Minimum required for local development:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/benixms?schema=public
JWT_ACCESS_SECRET=<random long string>
JWT_REFRESH_SECRET=<random long string>
ENTITLEMENT_SIGNING_SECRET=<random long string>
APP_URL=http://localhost:5173
```

The backend loads `apps/server/.env` first and falls back to the repository root `.env`.

## 3. Create the database

```bash
createdb benixms
```

## 4. Build shared packages

```bash
npm run build:shared
```

## 5. Prisma: generate, migrate, seed

```bash
npm run db:generate
npm run db:migrate        # creates the initial migration and applies it
npm run db:seed           # creates Starter/Pro/Business plans + platform admin
```

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to have the seed create a platform administrator
(default email: `admin@benixms.local`; creation is skipped if `ADMIN_PASSWORD` is unset).
Accounts listed in `ADMIN_EMAILS` are promoted to platform admin, including on registration.

## 6. Run

```bash
npm run dev:server   # API on http://localhost:4000
npm run dev:web      # Web app on http://localhost:5173
```

The web app calls the API at `VITE_API_URL` (default `http://localhost:4000`). Set it in
`apps/web/.env` for a different host:

```env
VITE_API_URL=http://localhost:4000
```

## 7. First use

1. Open http://localhost:5173 and **register** an account.
2. **Create your business** (name, type, currency, language).
3. Add products in **Inventory**, record a purchase in **Purchases** (this sets stock and cost),
   then sell from **POS**.
4. Open the **AI Assistant** (floating button or the AI page) once `DEEPSEEK_API_KEY` is set.

## Optional: enable AI

Set on the server:

```env
DEEPSEEK_API_KEY=...
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
```

For document/invoice image recognition, also set an OpenAI-compatible vision provider
(`VISION_API_KEY`, `VISION_BASE_URL`, `VISION_MODEL`). See `docs/ENV.md`.

## Optional: enable email

Set Resend SMTP credentials and a verified sender domain:

```env
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USERNAME=resend
SMTP_PASSWORD=<resend api key>
SMTP_FROM_EMAIL=notifications@yourdomain.com
SMTP_FROM_NAME=BenixMS
```

Emails are queued in the `EmailLog` table and delivered by the background worker that starts with
the server in development (`npm run dev:server`).

## Troubleshooting

- **`Cannot find type definition file for 'node'`** — the npm install was interrupted; rerun
  `npm install --ignore-scripts --prefer-offline`.
- **`P1001: Can't reach database server`** — verify PostgreSQL is running and `DATABASE_URL` is correct.
- **Prisma client out of date** — run `npm run db:generate` after any schema change.
