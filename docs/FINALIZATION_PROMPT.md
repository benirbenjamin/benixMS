# BenixMS — Finalization Prompt (hand this to the coding agent)

You are continuing the **BenixMS** project: an AI-powered stock & business management SaaS with one
shared backend and three clients (Web/Vercel, Windows/Tauri, Android/Expo). Work in the existing
monorepo — **do not regenerate the project**; extend and complete it.

## Repository state you are starting from

- Location: `C:\Users\DEV\Desktop\benixMS`. npm workspaces root includes `packages/*`, `apps/server`,
  `apps/web`. `apps/desktop` and `apps/mobile` are **outside** the root workspace and use `file:`
  deps on the shared packages (install them separately).
- Already implemented & verified: shared packages (`@benixms/shared`, `@benixms/i18n`,
  `@benixms/api-client`), Express+Prisma backend (auth/RBAC/tenant isolation, products, inventory,
  purchases, POS sales, returns, customers/suppliers/debts, expenses, reports + PDF/Excel/email,
  AI assistant with draft→confirm, offline sync endpoints, subscriptions + grace period, Resend SMTP
  queue, admin API), React/Vite web app, Tauri shell + SQLite offline adapter, Expo app + SQLite
  sync adapter.
- Verified green: `npm run build:server`, `npm run build:web`, and **70 tests** (43 shared + 27
  server). Initial Prisma migration exists at `apps/server/prisma/migrations/0_init/migration.sql`.
- **Not done yet**: no git commits, no CI, no deployment, no real-Postgres run, Tauri/EAS toolchains
  not installed, installers not produced, several backend features are partial (see Phase 1).

## Rules for this work

1. Inspect files before editing. Keep server, web, desktop and mobile buildable at all times.
2. Never invent external API endpoints/fields (especially BenixPay). Never expose secrets in clients
   or commit them. Never claim an action succeeded unless the backend/command actually confirms it.
3. Only say a step is done after you ran it and saw it pass (build, test, install, deploy, push).
4. When a step needs credentials/accounts only the owner has, **stop and ask** with an explicit list.
5. Keep rw/en/fr translations in sync for every new UI string.
6. After each phase: run tests/builds, fix errors, and update the relevant `docs/*.md`.

---

## Phase 0 — Baseline, real database, end-to-end smoke

- `npm install` at root; `npm run build:shared`; `npm run db:generate`.
- Get `DATABASE_URL` from the owner (or use a local Postgres). Then:
  `npm run db:migrate` (or `prisma migrate deploy`), `npm run db:seed`.
- Start the server (`npm run dev:server`) and run a real end-to-end smoke test: register → create
  business → create product → record purchase (check stock + weighted avg cost) → POS sale → credit
  sale + partial payment → sale return → dashboard/report → invoice PDF → email queue.
- Fix every runtime/Prisma/route error you find against real Postgres.
- Add a **DB-backed test harness** (Vitest + Supertest, test database/schema) and tests for:
  auth, cross-tenant denial (business B user gets 403 on business A), permission enforcement
  (cashier cannot `purchase.price_edit`), sale idempotency via `clientId`, purchase weighted-average
  cost update, offline-sync sale conflict on insufficient stock, AI draft confirm commits exactly
  once, expired subscription blocks writes (402) but keeps data.

## Phase 1 — Backend completeness (P0 = required for "final")

- **Audit logging**: `writeAudit` in `apps/server/src/lib/audit.ts` is defined but never called.
  Call it on sensitive actions (auth login/register, product/sale/purchase/payment/expense changes,
  member invite/role change, stock adjustments, subscription payment, admin actions, AI confirm) so
  the admin audit log is populated.
- **Notifications**: `Notification` model exists but nothing creates rows. Create notifications and
  emit on events: low stock after sale, overdue customer debts, subscription grace/expired, payment
  confirmed, failed sync. Add notification list/read (exists) + a Preferences model/field if needed.
- **Scheduled jobs** (`apps/server/src/workers/scheduler.ts`): add idempotent jobs for
  (a) scheduled report emails per `ReportSchedule` (add CRUD endpoints + UI; dedupe per period),
  (b) automated debt reminders (upcoming + overdue, respect dedupe),
  (c) subscription reminders (grace day 0, days 11–14 strong warning, expired),
  (d) low-stock / expiring-product alerts. For production, also provide a cron/worker entry point.
- **Enforce remaining plan limits** (`packages/shared/src/subscription.ts` has `checkLimit`):
  `maxBranches` on branch create, `maxDevices` on device registration (sync/desktop/mobile), and
  `aiRequestsPerMonth` gating `POST /ai/chat` using monthly `AiToolExecution` count. Add a usage
  endpoint. `maxProducts` and `maxEmployees` are already enforced.
- **2-day sync-interval policy**: `syncIntervalStatus` exists in shared but is not enforced.
  Track last successful sync per device (`Device.lastSyncAt`), warn before the limit, and restrict
  new transactions after it (separate from the 14-day subscription grace). Expose status in
  `/api/businesses/:id/subscription` or a new `/sync/status` and show it in clients. Document it.
- **Suspend / reactivate business**: add `suspended` (+ reason/time) to `Business` via a new Prisma
  migration; admin endpoints; enforce in `requireBusiness` (`403 ACCOUNT_SUSPENDED`) while leaving
  login and billing/renewal reachable. Add admin UI.
- **Backup & recovery**: implement business data export (JSON/CSV), a DB backup command/endpoint,
  `BackupRecord` rows, restore instructions, and UI + docs. Never delete unsynced local client data.
- **Admin completeness**: plans CRUD UI (duration prices, grace days, limits), payment
  reconciliation, AI usage with token totals (and estimated cost only if you add configurable
  per-token rates — do not fabricate), email queue retry/requeue, admin-account management,
  business search + suspend, audit-log filters. All admin actions write audit logs.
- **Hardening**: global/API rate limiting (beyond auth), pagination on large lists, and make sure the
  production email worker can run as its own process/cron.

## Phase 2 — Web UI completion (`apps/web`)

Add the missing screens/flows (and add matching methods in `packages/api-client/src/index.ts`,
rebuild it, and translate all new strings in `packages/i18n`):

- Sale return and purchase return actions (backend endpoints exist; UI does not).
- Stock transfer UI (backend `POST /stock/transfer` exists) and richer stock movement history.
- Devices screen, Notifications centre, Report-schedule configuration, Backup/export screen.
- Employee custom-permission editor (backend supports `customPermissions`).
- Admin page: plan CRUD, business suspend/reactivate, payment reconciliation, email retry, AI usage.
- Sale/purchase detail views with items and payments; customer/supplier detail with history.
- AI document review: editable form for extracted items (price/qty/product match) before creating a
  purchase draft; and charts inside AI answers (render chart data returned by tools).
- Printing: receipt/invoice print (browser print) and product barcode labels.
- Keep light/dark mode, language switcher and multi-business switching working.

## Phase 3 — Windows desktop finalization (Tauri → .exe/.msi)

1. Install Windows prerequisites: **Rust** (rustup), **Visual Studio Build Tools** with the C++
   workload, **WebView2** (preinstalled on Win10/11), Node 20+.
2. Icons: put a real 512×512 logo somewhere and run inside `apps/desktop/`:
   `npx tauri icon path\to\logo.png` (writes `src-tauri/icons/`; commit them). The current
   `tauri.conf.json` references icons that do not exist yet — the build will fail until this is done.
3. `cd apps/desktop && npm install` (it depends on `file:../../packages/*`, so run
   `npm run build:shared` at root first). Verify `@tauri-apps/cli`, `@tauri-apps/api`,
   `@tauri-apps/plugin-sql` install and the capability permissions in
   `src-tauri/capabilities/default.json` are accepted.
4. Verify `src-tauri/tauri.conf.json`: `frontendDist` (`../../web/dist`), `beforeBuildCommand` /
   `beforeDevCommand` working directory, `plugins.sql.preload`, bundle targets `nsis` + `msi`.
   Adjust paths/commands to what Tauri v2 actually expects and document it.
5. **Wire offline mode into the UI** (currently `apps/desktop/src/offline.ts` exists but nothing
   calls it): detect the Tauri runtime, initialise SQLite (`getDb`), load products from local cache
   when offline, and when a POS sale / expense / payment cannot reach the API, enqueue it with
   `enqueueOperation` and show pending count + a manual Sync button that runs `createTauriSyncEngine`.
   Show conflict/ failure messages and never drop pending operations. Confirm the same business
   account and `VITE_API_URL` are used as the web app.
6. Build: set `VITE_API_URL` to the production API, rebuild the web app, then
   `cd apps/desktop && npm run build`. Produced installers:
   `src-tauri/target/release/bundle/nsis/*.exe` and `.../msi/*.msi`.
7. Install the produced installer on Windows, sign in, record an offline sale, reconnect, sync, and
   verify the sale appears on the web/Android client. (Optional: code-sign the installer.)

## Phase 4 — Android finalization (Expo → .apk/.aab)

1. `cd apps/mobile && npm install` (run `npm run build:shared` at root first).
2. Make the API URL configurable (e.g. `app.json` `expo.extra.apiUrl` or an EAS env var) instead of
   the hardcoded `http://10.0.2.2:4000` in `apps/mobile/src/api.ts`.
3. Expand the mobile UI from the current MVP (login + products + 1-tap sale + sync) toward parity:
   POS cart (quantity, price, discount, customer, cash/mobile money/bank/credit), barcode scanning
   (`expo-camera` / barcode scanner), inventory view/edit, purchases, customers/debts + payments,
   expenses, dashboard/report summary, AI assistant (chat, draft confirm, invoice photo upload via
   the camera), sync status with pending/failed counts and conflict handling, settings
   (language rw/en/fr, currency display).
4. Offline: keep the SQLite + `SyncEngine` flow; optimistically update local stock, auto-sync on
   reconnect and on manual Sync, keep pending operations on failure, and surface conflicts. Verify on
   a real device: airplane mode → record a sale → reconnect → sync → confirm it appears on web/Windows.
5. Push notifications (optional, when configured): `expo-notifications` for low-stock / overdue-debt /
   subscription events fed by the backend notification system.
6. EAS build:
   ```bash
   cd apps/mobile
   npm install
   npm install -g eas-cli
   eas login
   eas init            # writes the real projectId into app.json
   npm run build:apk   # EAS preview profile → APK
   npm run build:aab   # EAS production profile → AAB
   ```
   Install the APK on a physical device and repeat the cross-device checks (sale → web/Windows).
   Optionally submit the AAB to Google Play (needs a Play Console account; EAS manages the keystore).

## Phase 5 — External services & deployment

- **Resend SMTP**: verify the sending domain (SPF + DKIM), set `SMTP_*` env, call
  `POST /api/admin/smtp/test`, send a test invoice (PDF attached), report email and password reset,
  and confirm `EmailLog` rows reach `SENT`.
- **AI**: set `DEEPSEEK_API_KEY` (`https://api.deepseek.com`, model `deepseek-flash`). Test real-data
  questions, the draft→confirm sale flow, clarification on ambiguous products, and rw/en/fr replies.
  For OCR set `VISION_API_KEY` / `VISION_BASE_URL` / `VISION_MODEL` (OpenAI-compatible multimodal
  provider; DeepSeek chat is tool/text — if your account supports images you may point it there).
  Without a vision provider the endpoint returns `503 VISION_NOT_CONFIGURED`; manual entry still works.
- **BenixPay**: obtain the official documentation (`https://benix.space/docs/pay`) from the owner or
  another accessible source. Do NOT guess. Implement the exact endpoints, request fields, auth
  headers, verify response and webhook signature/payload in
  `apps/server/src/services/benixpay.service.ts` and the `/api/webhooks/benixpay` route. Test with
  sandbox credentials, verify idempotent activation (no double-extend), reconciliation and failed
  payments. Update `docs/BENIXPAY.md`.
- **Backend hosting**: provision PostgreSQL + a Node host (Render/Railway/Fly/VM), set all env vars,
  run `prisma migrate deploy` + `db:seed`, run the email/report worker (process or cron), enable
  HTTPS, set `APP_URL`, and confirm CORS allows the deployed web origin.
- **Web on Vercel**: Root Directory `apps/web`; install at repo root; build
  `npm run build:shared && npm run build -w @benixms/web`; output `apps/web/dist`; env
  `VITE_API_URL=<hosted API>`; SPA rewrites from `apps/web/vercel.json`. Deploy and re-run the smoke
  flow against the hosted API.
- Update `docs/DEPLOYMENT.md` and `docs/ENV.md` with the real procedure and values.

## Phase 6 — Git, GitHub and CI

1. Verify `.gitignore` excludes `.env`, `node_modules`, `dist`, `target`, `.expo`, `*.db`, `.vercel`,
   `coverage`. Confirm no secret is staged: search staged files for keys/tokens before committing
   (only `.env.example` may contain placeholders).
2. Commit with clear messages (imperative subject ≤ 50 chars; body only when useful). Use several
   logical commits if it helps review.
3. Create/push the GitHub repo:
   - If `gh` is authenticated and the owner agrees: `gh repo create <name> --private --source=. --push`.
   - Otherwise ask the owner for the remote URL + auth, then
     `git remote add origin <url>` and `git push -u origin main`.
4. Add `.github/workflows/ci.yml`: Node 20, install at root, `npm run build:shared`,
   `npm run db:generate` (no DB needed for generate), `npm run build:server`, `npm run build:web`,
   `npm test`. Optionally add a job with a PostgreSQL service container that runs the DB-backed
   integration tests.
5. Add a `LICENSE` if the owner wants one, and keep `README.md` accurate.

## Phase 7 — Final verification (Definition of Done)

Only tick an item after you actually ran/observed it:

- [ ] Real PostgreSQL migrated + seeded; end-to-end smoke flow passes.
- [ ] DB-backed integration tests added and green.
- [ ] `npm run build:server`, `npm run build:web`, `npm test` all pass.
- [ ] Web app deployed on Vercel and working against the hosted API.
- [ ] Windows installer built + installed; login works; offline sale queues and syncs; sale appears
      on web and Android.
- [ ] Android APK built + installed on a device; login works; offline sale queues and syncs; sale
      appears on web and Windows.
- [ ] Resend: SMTP test OK; invoice PDF email, report email and password reset reach `SENT`.
- [ ] AI: answers from real data; sale draft requires confirmation and commits exactly once;
      ambiguous product asks for clarification; works in Kinyarwanda, English, French.
- [ ] OCR (if a vision provider is configured): invoice photo → review → purchase draft → confirm.
- [ ] Subscription: grace warnings, expiry blocks new transactions, renewal works, no data deleted.
- [ ] Admin dashboard: businesses, plans CRUD, payments, emails, AI usage, audit logs, suspend.
- [ ] Security: cross-tenant access denied, cashier cannot change purchase prices, no secrets in
      client bundles or git history, dependency audit reviewed.
- [ ] CI green; repository pushed to GitHub; docs updated.

## Ask the owner for before starting the blocked steps (never invent these)

- GitHub account/org, repository name, visibility, and push auth (gh token or SSH).
- Production and test PostgreSQL `DATABASE_URL`.
- Backend host + domain, Vercel account, and the production `VITE_API_URL`.
- Resend API key + verified sender domain/from address.
- DeepSeek API key; vision provider key/base URL/model (for OCR).
- BenixPay official documentation + sandbox/production credentials + webhook secret.
- Expo/EAS account (and `projectId`); Google Play account if publishing.
- Whether to code-sign the Windows installer (certificate).
- Admin email/password for the seed; confirmation before creating any accounts.

## Known limitations (implement, or keep explicitly documented)

- Inventory is a single business-level stock pool with branch tags; per-branch on-hand balances are
  not implemented.
- Weighted-average costing is implemented; FIFO is not (model field reserved).
- Voice *input* exists in the web app; voice *output* (TTS) is not implemented.
- SMS/WhatsApp reminders are optional and not implemented (email reminders exist).
- Thermal receipt printing and barcode-label printing are not implemented (PDF invoices + browser
  print only).
- The web client is online-first; offline SQLite lives in the desktop and mobile clients.
- AI token usage is tracked; estimated AI cost is not computed unless you add configurable per-token
  rates (do not hardcode fabricated rates).

## Quick command reference

```bash
# root
npm install
npm run build:shared
npm run db:generate && npm run db:migrate && npm run db:seed
npm run dev:server        # API :4000
npm run dev:web           # web :5173
npm test
npm run build:server && npm run build:web

# windows desktop (after installing Rust + VS Build Tools + WebView2)
cd apps/desktop && npm install
npx tauri icon path\to\logo.png
npm run build             # -> src-tauri/target/release/bundle/{nsis,msi}

# android (after building shared packages)
cd apps/mobile && npm install
npm install -g eas-cli && eas login && eas init
npm run build:apk         # APK
npm run build:aab         # AAB
```
