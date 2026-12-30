# Deploying BenixMS on Vercel (Frontend + Backend at ms.benix.space)

This repo is configured for a **single Vercel project** (project root = repository root):

- **Web app** → served at `https://ms.benix.space` (static build from `apps/web/dist`)
- **API** → served at `https://ms.benix.space/api/*` (serverless function `api/index.ts` → Express)
- **PostgreSQL** → external (Neon/Supabase/Vercel Postgres/Railway), connected by the API via `DATABASE_URL`
- **Desktop / Android** → built with API base `https://ms.benix.space`

`vercel.json` at the repo root defines install/build/output, the API function, SPA rewrites and the cron job.

## What happens on each Vercel deploy

`npm run vercel-build` runs automatically:

1. `npm run build:shared` — builds `@benixms/i18n`, `@benixms/shared`, `@benixms/api-client`
2. `npm run db:generate` — generates Prisma client (with Vercel Linux engine targets)
3. `npm run build:server` — builds `apps/server/dist` (used by `api/index.ts`)
4. `npm run db:deploy -w @benixms/server` — **applies all Prisma migrations to `DATABASE_URL`** (creates every table)
5. `npm run db:seed` — creates subscription plans + the platform admin (idempotent)
6. `npm run build:web` — builds the web frontend

So once `DATABASE_URL` is set in Vercel, **deploying automatically creates/updates all database tables** — no manual migration step. The API function and the static site become available after this build.

## 1) Vercel project setup

1. Vercel → **Add New Project** → import `benirbenjamin/benixMS`.
2. Leave **Root Directory** at the repository root (do **not** set `apps/web`).
3. Framework Preset: **Other** (build is driven by `vercel.json`).
   If the UI asks for commands, use:
   - Install: `npm install --include=dev --no-audit --no-fund`
   - Build: `npm run vercel-build`
   - Output: `apps/web/dist`
4. **Environment Variables** (Production — and Preview if you deploy previews to the same DB):

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL URL, e.g. `postgresql://user:pass@host:5432/benixms?sslmode=require` |
| `JWT_ACCESS_SECRET` | yes | long random string |
| `JWT_REFRESH_SECRET` | yes | long random string |
| `ENTITLEMENT_SIGNING_SECRET` | yes | long random string |
| `APP_URL` | yes | `https://ms.benix.space` |
| `CRON_SECRET` | yes | long random string (protects `/api/cron`) |
| `ADMIN_EMAIL` | seed | your admin email |
| `ADMIN_PASSWORD` | seed | strong password |
| `DEEPSEEK_API_KEY` | optional | AI assistant |
| `VISION_API_KEY`, `VISION_BASE_URL`, `VISION_MODEL` | optional | invoice/document OCR |
| `SMTP_*` (Resend) | optional | `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USERNAME=resend`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME` |
| `BENIXPAY_API_KEY` | for payments | BenixPay merchant secret key (`bp_sec_...` / `bp_test_sec_...`) |
| `BENIXPAY_WEBHOOK_SECRET` | for payments | Webhook signing secret from the BenixPay dashboard |
| `BENIXPAY_BASE_URL`, `BENIXPAY_INITIATE_PATH` | optional | Default `https://benix.space` and `/api/v1/benixpay/checkout` |

Notes:
- Do **not** set `ENABLE_WORKERS` on Vercel — serverless has no long-running worker; scheduled work runs via the cron endpoint and transactional emails are delivered inline.
- For Neon/Supabase, set `DATABASE_URL` to the **direct (non-pooled)** connection string with `sslmode=require` so `prisma migrate deploy` works reliably during the build.
- `PORT` is not needed on Vercel.
- In the BenixPay merchant dashboard, set the webhook URL to `https://ms.benix.space/api/webhooks/benixpay` (signed events settle subscriptions automatically).

## 2) Domain

Vercel → Project → **Settings → Domains** → add `ms.benix.space` (and `www` if wanted).
Add the DNS records Vercel shows (A / CNAME) at your DNS provider. HTTPS is automatic.

## 3) Deploy

Click **Deploy** (or push to `main`). Watch the build log for:
- `prisma migrate deploy` applying migrations
- seed output
- `apps/web/dist` produced

Then verify:
- `https://ms.benix.space` → web app loads
- `https://ms.benix.space/api/health` → `{"data":{"status":"ok",...}}`

## 4) Installers (Windows/Android)

The release workflow builds installers with API URL `https://ms.benix.space` by default
(or repo variable `VITE_API_URL` / `API_URL` if you set one).
Push a tag (e.g. `v1.0.1`) → GitHub Release gets the new `.exe`, `.msi`, `.apk` pointing at
`https://ms.benix.space`. Users of the previous build must install the new release.

## Background jobs on Vercel

- `vercel.json` schedules `GET /api/cron` daily (`0 1 * * *`); Vercel sends
  `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set.
- `/api/cron` runs: email queue retry + scheduled business jobs (subscription reminders, overdue debt
  reminders, scheduled report emails, low-stock digest).
- With the Vercel **Pro** plan you can make the schedule more frequent (e.g. `*/10 * * * *`) by
  editing `crons` in `vercel.json`.
- On Vercel, `queueEmail` also attempts immediate SMTP delivery for transactional emails
  (invoice, password reset, verify) because there is no background worker process.

## Important Vercel limits for this app

- **Request body limit is ~4.5 MB** on Vercel Functions. AI invoice photo uploads send base64
  images, so use small/compressed photos (the web app allows up to 15 MB locally, but Vercel rejects
  larger bodies).
- **Function duration**: `maxDuration: 30` seconds is set. AI chat can take a few seconds; keep it
  within the limit.
- **Cold starts**: the first request after idle is slower; Prisma opens a connection per instance.
  Use a PostgreSQL provider that allows enough connections, or a pooled provider with a direct URL
  for migrations.
- **No in-memory scheduler**: handled by the cron endpoint above.
