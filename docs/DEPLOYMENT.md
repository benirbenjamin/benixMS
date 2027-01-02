# Deployment

## 1. Backend API

The API is a standard Express server with PostgreSQL (Prisma). Recommended hosts: Render, Railway,
Fly.io, or any VM/Docker host. The background email worker and scheduler run inside the server
process (`ENABLE_WORKERS=true` in production).

Environment (Production):

```env
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://...
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
ENTITLEMENT_SIGNING_SECRET=...
APP_URL=https://your-web-domain.vercel.app
DEEPSEEK_API_KEY=...
SMTP_PASSWORD=...
FLUTTERWAVE_SECRET_KEY=...  # see docs/FLUTTERWAVE.md
FLUTTERWAVE_PUBLIC_KEY=...
ENABLE_WORKERS=true
```

Build & start:

```bash
npm install
npm run build:shared
npm run db:generate
npm run build:server
npm run db:deploy      # prisma migrate deploy
npm run db:seed        # plans + admin (idempotent)
npm run start -w @benixms/server
```

Notes:
- Run `prisma migrate deploy` on every release.
- Serverless: if you host on Vercel Functions you must wrap the Express app as a handler; a
  long-running host is recommended because of the background workers and PostgreSQL connection.
  Scheduled jobs (report emails, reminders) can alternatively be triggered by a cron hitting an
  endpoint you add.

## 2. Web app on Vercel

The web client is a Vite SPA in `apps/web` and is ready for Vercel (SPA rewrite included in
`apps/web/vercel.json`).

1. Push the repository to GitHub/GitLab.
2. In Vercel, **Add New Project** and import the repo.
3. Settings:
   - **Root Directory**: `apps/web`
   - **Framework Preset**: Vite
   - **Install Command**: `npm install` (run from repo root; enable "Include files outside Root Directory")
   - **Build Command**: `npm run build -w @benixms/web` (or `npm install && npm run build` at root)
   - **Output Directory**: `apps/web/dist`
4. Environment variable: `VITE_API_URL=https://your-api-host` (no trailing slash).
5. Deploy.

Because `@benixms/shared`, `@benixms/i18n` and `@benixms/api-client` are workspace packages,
Vercel must install from the monorepo root. Their `dist` folders are produced by each package's
`build` script; the web build script (`tsc --noEmit && vite build`) resolves them from the
workspace. If your Vercel setup does not build workspaces automatically, set the Build Command to:

```bash
npm run build:shared && npm run build -w @benixms/web
```

## 3. Windows desktop (.exe / .msi)

Requirements: Node 20+, Rust toolchain, Visual Studio C++ build tools, WebView2 runtime.

```bash
npm install
npm run build:shared

# Desktop/mobile are outside the root workspace and install on their own.
cd apps/desktop
npm install

# Generate icons once (Tauri needs PNG + ICO files in apps/desktop/src-tauri/icons)
cd apps/desktop
npx tauri icon <path-to-512x512-logo.png>

# Build installers (NSIS .exe + MSI)
npm run build
```

Output: `apps/desktop/src-tauri/target/release/bundle/nsis/*.exe` and `.../msi/*.msi`.

The Tauri shell loads the built web app (`apps/web/dist`). Set `VITE_API_URL` for the web build
before building so the desktop app talks to your production API.

Offline: a SQLite schema and a `SyncAdapter` (`apps/desktop/src/offline.ts`) implement the shared
sync engine using `@tauri-apps/plugin-sql` against `/api/businesses/:id/sync/push|pull`.

## 4. Android app (.apk / .aab) with Expo EAS

No Android Studio required for EAS cloud builds.

```bash
cd apps/mobile
npm install
npm install -g eas-cli
eas login
eas init                     # sets your real projectId in app.json

# Point the app at your API (apps/mobile/src/api.ts -> API_URL)
# 10.0.2.2 is only for the Android emulator; use a reachable HTTPS URL for devices.

npm run build:apk            # APK (preview profile)
npm run build:aab            # AAB (production profile, Play Store)
```

The Expo app uses `expo-sqlite` for local storage and the shared `SyncEngine` for two-way sync.

## 5. Post-deployment checklist

- [ ] `prisma migrate deploy` succeeded
- [ ] Plans + admin seeded; admin password changed
- [ ] Resend domain verified (SPF + DKIM) and `POST /api/admin/smtp/test` returns OK
- [ ] `DEEPSEEK_API_KEY` and `VISION_*` set (if AI/document recognition is enabled)
- [ ] Flutterwave keys configured (otherwise payments return FLUTTERWAVE_NOT_CONFIGURED)
- [ ] CORS: `APP_URL` matches the deployed web origin
- [ ] HTTPS on all public endpoints
