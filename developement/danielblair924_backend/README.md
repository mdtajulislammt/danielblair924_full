# First Mile Club: Backend API

NestJS 11 + Prisma 7 (PostgreSQL) API for the First Mile Club admin dashboard and mobile app.
Real-time features (notifications, Club Chat) run on socket.io on the same port.

Related projects in this monorepo:

| Project | Path | Notes |
|---|---|---|
| Admin dashboard | `../danielblair924_dashboard_front-end` | Next.js; env in `.env.example` |
| Mobile app | `../danielblair924_app` | Flutter; see "Mobile app builds" below |

---

## 1. Local setup

```bash
npm ci
cp .env.example .env           # then fill in real values (never commit .env)
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts   # against your LOCAL database
npm run build && npm run prisma:seed                   # optional sample data (needs SEED_* vars)
npm run start:dev
```

The API listens on `http://localhost:4000/api` (port from `PORT`).

> The Prisma config file is `prisma7.config.ts`, so every Prisma CLI command needs
> `--config prisma7.config.ts`.

## 2. Environment variables

All configuration comes from the environment. There are **no fallback secrets in code**:
the server refuses to start without `DATABASE_URL` / `JWT_SECRET`, and Strava is disabled
(endpoints answer 503) until all Strava variables are set.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | yes (prod) | `production` on the VPS. Disables dev-only logging and dev CORS defaults. |
| `PORT` | no | HTTP + socket.io port (default 4000). |
| `DATABASE_URL` | **yes** | PostgreSQL connection string. |
| `JWT_SECRET` | **yes** | Signs access tokens (REST and both socket gateways). |
| `JWT_REFRESH_SECRET` | recommended | Signs refresh tokens. |
| `JWT_RESET_SECRET` | recommended | Signs password-reset tokens. |
| `CORS_ORIGINS` | **yes** (prod) | Comma-separated browser origins for REST and socket.io, e.g. `https://admin.firstmileclub.co.uk,https://firstmileclub.co.uk,https://www.firstmileclub.co.uk`. Empty in production means no browser origin is allowed. |
| `STRAVA_CLIENT_ID` | for Strava | Strava API app client ID. |
| `STRAVA_CLIENT_SECRET` | for Strava | Strava API app secret. |
| `STRAVA_REDIRECT_URI` | for Strava | `https://bapi.firstmileclub.co.uk/api/strava/callback` |
| `STRAVA_WEBHOOK_VERIFY_TOKEN` | for Strava | Long random string (`openssl rand -hex 32`). |
| `STRAVA_WEBHOOK_CALLBACK_URL` | for Strava scripts | `https://bapi.firstmileclub.co.uk/api/strava/webhook` |
| `APP_DEEP_LINK_SCHEME` | no | App deep-link scheme (default `firstmileclub`). |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | for push | FCM push notifications (disabled with a warning if missing). |
| `SEED_SUPERADMIN_PASSWORD`, `SEED_ADMIN_PASSWORD`, `SEED_MEMBER_PASSWORD` | seed only | Required by `npm run prisma:seed` (min 12 chars). |

## 3. npm scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Dev server with watch. |
| `npm run build` | Compile to `dist/`. |
| `npm run start:prod` | Run `dist/src/main.js`. |
| `npm test` | Unit tests (Jest). |
| `npm run lint` | ESLint **with `--fix`** (rewrites files). Use `npx eslint <files>` to check only. |
| `npm run prisma:generate` | Generate the Prisma client. |
| `npm run prisma:seed` | Seed sample data, including 5 sample merchandise products (run `npm run build` first). |
| `npm run strava:sub:list` | List the Strava webhook subscription (run `npm run build` first). |
| `npm run strava:sub:create` | Create the Strava webhook subscription. |
| `npm run strava:sub:delete -- <id>` | Delete a Strava webhook subscription. |

## 4. Database migrations

Migrations live in `prisma/migrations`:

| Migration | Contents |
|---|---|
| `0_init` | Baseline: the schema as it was when the production DB was created with `db push`. |
| `*_club_chat` | `chat_messages`, `chat_reports`, `users.is_chat_banned`. |
| `*_product_showcase` | `products`. |

New schema changes: `npx prisma migrate dev --config prisma7.config.ts --create-only --name <change>`
against a **local** database, review the SQL, commit it. Never run `migrate dev` against production.

**First deploy only** (the production DB has no migration history yet): see step 3 of the VPS checklist.

## 5. Strava integration

- Runner taps **Connect Strava** in the app → Strava OAuth → `GET /api/strava/callback`
  → the phone is redirected back to `firstmileclub://strava-connected?status=success|error`.
- New runs arrive through the webhook (`POST /api/strava/webhook`), are confirmed against the
  Strava API, and become `APPROVED` submissions (distance, community challenge and badges updated).
  Edits and deletions on Strava are mirrored; badges already earned are never revoked.
- Strava app settings → **Authorization Callback Domain** must be `bapi.firstmileclub.co.uk`.

**Webhook subscription** (one per Strava app; the API must already be live at the callback URL,
because Strava verifies it immediately):

```bash
npm run build
npm run strava:sub:create     # Strava calls GET /api/strava/webhook and expects the verify token
npm run strava:sub:list       # confirm: shows the subscription id and callback_url
```

> The Strava app limits how many athletes can connect (new apps: 1). Request an athlete-limit
> increase from Strava before public launch.

## 6. Real-time (socket.io) and nginx

Both gateways share one socket.io server on the API port:

| Namespace | Purpose |
|---|---|
| `/` | Notifications (dashboard + app). |
| `/chat` | Club Chat (`chat:join`, `chat:send`, `chat:typing`, `chat:delete`, …). |

nginx must proxy WebSocket upgrades on the API host (`bapi.firstmileclub.co.uk`):

```nginx
location /socket.io/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}
```

Chat rate limits and online counts are kept in memory: fine for one Node process. If you run
several instances, add the socket.io Redis adapter first.

## 7. Mobile app builds

From `../danielblair924_app` (Android SDK + Java 17 required):

```bash
flutter build apk --release \
  --dart-define=API_BASE_URL=https://bapi.firstmileclub.co.uk/api \
  --dart-define=CLUB_EMAIL=<club contact email>
flutter build appbundle --release \
  --dart-define=API_BASE_URL=https://bapi.firstmileclub.co.uk/api \
  --dart-define=CLUB_EMAIL=<club contact email>
```

- Release builds refuse to run without an https `API_BASE_URL` (no localhost fallback).
- Release signing reads `android/key.properties` (gitignored), which points to a keystore kept
  outside the repo. Without it the build is debug-signed and cannot be uploaded to Google Play.
- `CLUB_EMAIL` powers "Inquire to Buy" in Club Showcase; the button is hidden when it is not set.

## 8. Known gaps

- **Password reset email is not delivered**: no email provider is configured. Reset codes are
  only printed in local development. Choose a provider (Resend, SendGrid, SES, SMTP) before launch.
