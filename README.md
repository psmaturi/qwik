<p align="center"><img src="apps/web/public/brand/qwik-app-icon.svg" width="72" alt="Qwik"></p>

<h1 align="center">qwik</h1>
<p align="center"><b>Your turn, right on time.</b><br>Real-time virtual queues on WhatsApp and the web.</p>

> Customers scan a QR code, join the queue on WhatsApp (or the web), track their place live, and get a WhatsApp message or a phone notification when it's their turn — no app download. Staff call the next person with one tap; a TV shows who's being served. One configurable model runs clinics, banks, salons, restaurants, hotels and government offices.

![TV display](docs/screenshots/tv-display.png)

| Customer: live token (mobile) | Staff dashboard | WhatsApp bot (simulator) |
|---|---|---|
| ![Status page](docs/screenshots/status-page.png) | ![Staff dashboard](docs/screenshots/staff-dashboard.png) | ![WhatsApp](docs/screenshots/whatsapp-simulator.png) |

| Analytics | QR poster (admin) | Business details (admin) |
|---|---|---|
| ![Analytics](docs/screenshots/analytics.png) | ![QR poster](docs/screenshots/qr-poster.png) | ![Business details](docs/screenshots/business-details.png) |

---

## Measured, not guessed

All numbers below come from the test suite and `npm run load-test` on a laptop (single API process, Postgres + Redis in Docker).

| What | Result |
|---|---|
| Live update reaching **500** watching customers after "Call next" | **p50 84 ms · p95 171 ms · p99 206 ms**, 0 missed of 19,535 deliveries |
| "Call next" HTTP under that load | p95 311 ms |
| Join under that load | p95 336 ms |
| Staff click → customer phone page + TV updated (real browsers, Playwright) | 179 ms |
| 20 simultaneous joins | 20 unique, consecutive numbers (1–20), every run |
| 10 counters pressing "Call next" at the same moment | 10 different tokens, zero called twice |
| Same WhatsApp message delivered twice | processed once |
| Wait-estimate accuracy | measured from real visits and shown live in Analytics (estimate stored at join vs. actual wait). *The seeded demo data is synthetic, so its ± 3 min is illustrative only — run it at a real business to get a real number.* |

Tests: **74 automated** (60 API/integration incl. concurrency, real-time sockets, browser push and the full WhatsApp flow through real BullMQ workers, plus 14 unit) and **2 end-to-end** browser journeys.

---

## How it works

**Customer:** scan QR → WhatsApp opens with `JOIN BR-7KQ2` → pick a service → answer that business's questions → get token `A27`, position and estimated wait → wait anywhere → "Almost your turn" → "Token A27 — please go to Counter 3" → rate the visit.
**Staff:** live queue → **Call next** → Start → Done (or Recall / Hold / No-show). Walk-ins without WhatsApp are added by staff or join on the web page.

### Architecture

```mermaid
flowchart LR
  C[Customer<br/>WhatsApp / browser] -- message --> WA[WhatsApp Cloud API]
  WA -- signed webhook --> API
  C -- status page · WebSocket --> API
  S[Staff dashboard · TV<br/>Next.js] -- REST + WebSocket --> API
  API[API server<br/>Fastify · Socket.io] --> PG[(PostgreSQL<br/>source of truth)]
  API --> R[(Redis<br/>pub/sub · jobs · bot state)]
  R --> W[Worker<br/>BullMQ]
  W --> PG
  W -- send --> N[Notifications<br/>WhatsApp · dev outbox]
  W -. socket events via Redis emitter .-> S
```

* **The database is the source of truth.** Redis and WebSockets only make it fast and live. Every socket subscription returns the full current state, and every pushed payload carries a version number, so a TV that lost Wi-Fi re-syncs from the database on reconnect and ignores stale events.
* **The webhook does almost nothing:** verify the `X-Hub-Signature-256`, record the message id (idempotency), enqueue, return 200. The bot runs in the worker.
* **Notifications go through a queue** with retries and exponential backoff and delivery tracking (sent → delivered → read). One job per channel, so a WhatsApp retry never re-sends a push.

### Two ways to reach the customer

| Channel | Needs | What the customer gets |
|---|---|---|
| **WhatsApp** (Meta Cloud API) | a Meta developer app | join by scanning the QR, a guided bot, every update as a message |
| **Browser push** (Web Push, VAPID) | nothing — keys are generated locally | join on the web page, tap **Notify me**, and the phone shows "It's your turn: go to Counter 3" even with the page closed |

Push covers web joiners and is the fallback when WhatsApp isn't connected. On iPhone it needs the page added to the Home Screen (the status page explains this); Android and desktop work directly. Dead subscriptions (`410 Gone`) are removed automatically.

### One platform, many businesses

```
Organization (tenant)          "City Clinic" / "Spice Garden" / "Sea View Hotel"
 └─ Branch                     own QR short code, hours, TV screen
     ├─ Service (a queue)      token letter, custom questions (JSON schema), serving strategy
     ├─ Counter                desk / doctor's cabin / chair / table (with seats)
     └─ Token                  A27 → belongs to one service, served at one counter
```

Business templates (clinic, bank, salon, restaurant, hotel, government) pre-fill services, counters, questions and strategy. **Adding a new business type needs no code.** Serving strategies sit behind one interface:

| Strategy | Used by | Rule |
|---|---|---|
| First come, first served | most queues | earliest joined |
| Priority with fairness | clinics, banks | priority tokens first, but after *N* priority tokens one normal token is served — nobody starves |
| Capacity match | restaurants | a free table calls the earliest group that fits; groups passed over *N* times jump ahead |

### Token lifecycle

```mermaid
stateDiagram-v2
  [*] --> WAITING: join
  WAITING --> CALLED: call next
  CALLED --> CALLED: recall
  CALLED --> SERVING: start
  SERVING --> COMPLETED: done
  CALLED --> NO_SHOW: no response in grace period (auto)
  NO_SHOW --> WAITING: rejoin (once, at the back)
  WAITING --> SKIPPED: hold
  CALLED --> SKIPPED: hold
  SKIPPED --> WAITING: restore (keeps original place)
  WAITING --> CANCELLED: cancel
  CALLED --> CANCELLED: cancel
  SKIPPED --> CANCELLED: cancel
  WAITING --> WAITING: running late (−3 places, once)
```

Every transition is validated on the server and written to `token_events` (who, when, from → to) — an audit trail that also powers analytics. **Position is never stored**; it's computed from the ordered waiting list, so it can't go stale.

### Wait-time estimate

`wait = (people_ahead × avg_service_time + remaining time of people at counters now) / open_counters_serving_this_queue`

* `avg_service_time` is a **moving average of the last 20 real service times** (outliers dropped), falling back to the configured value until there's data.
* Restaurants count only open tables that fit the party.
* Shown as a friendly range ("15–25 min"); `null` (no fake number) when every counter is closed.
* The estimate given at join time is stored, so Analytics reports **how wrong we were** on average.

---

## Key engineering decisions

| Problem | Solution | Proof |
|---|---|---|
| Two staff click "Call next" at the same moment | One transaction: lock the counter row, then `SELECT … FOR UPDATE SKIP LOCKED LIMIT 1` per queue, so each request locks a different token | `queue.test.ts`: 10 parallel calls → 10 distinct tokens; double-click on one counter → one call + `COUNTER_BUSY` |
| Two customers get the same number | `INSERT … ON CONFLICT DO UPDATE SET lastNumber = lastNumber + 1 RETURNING` per service per **local** day, inside the token transaction | 20 parallel joins → 1…20 |
| Meta re-delivers a webhook | `processed_messages` primary key + a BullMQ job id per message + a **partial unique index** "one active token per customer per service" | duplicate webhook → `accepted: 0, duplicates: 1` |
| Customer never turns up | Delayed BullMQ job per call, keyed by token **version** — a recall/start makes it a no-op; on expiry: `NO_SHOW` + auto-call the next person | `whatsapp.test.ts` › timers |
| Stolen refresh token | Refresh tokens are opaque, stored HMAC-hashed, rotated on every use; replaying an old one revokes every session (with a 30 s grace for two tabs racing) | `auth.test.ts` |
| Tenants seeing each other's data | Every query is scoped by `orgId`; another org's ids behave like missing ids (404, no existence leak) | `admin.test.ts`, `queue.test.ts` › tenant isolation |
| Real-time across many API servers | Socket.io Redis adapter; the worker publishes through the Redis emitter | `realtime.test.ts` |

## Security & privacy

* TV shows **token codes only**; staff screens show masked phones (`+91 ••••• 3210`); customer pages show masked names.
* Status links use 128-bit random slugs; the web app sends `Referrer-Policy: same-origin` so they never leak to other sites.
* WhatsApp webhook signature verified on every request (refused in production if the app secret is missing); credentials only in environment variables.
* Roles: owner · manager · counter staff (one branch, can only open/pause counters and serve) · display (read-only).
* Rate limits: credentials 10/min/IP, web joins 6/min/IP **and** 5/10 min per phone, global 300/min — stored in Redis so they hold across instances.
* bcrypt passwords, constant-time login failure, refresh cookie `httpOnly` + `SameSite=Lax` (+ `Secure` in production), Helmet headers, open-redirect-safe login.
* Retention job anonymizes customers inactive for `RETENTION_DAYS` (default 90); businesses can export their visits as CSV (formula-injection safe).
* Customers only ever get messages about their own token, only on the channel they used (WhatsApp policy).
* The WhatsApp simulator routes are never registered in production.
* Push endpoints are restricted to real browser push services (Google, Mozilla, Apple, Microsoft), so a crafted subscription can't make the server call internal addresses (SSRF).

---

## Run it locally

Requirements: Node 20+, Docker.

```bash
cp .env.example .env              # set JWT_ACCESS_SECRET / JWT_REFRESH_SECRET (48+ random bytes)
npx web-push generate-vapid-keys  # paste into VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (browser push)
npm install
npm run db:up                     # Postgres :5433 + Redis :6380
npm run db:migrate                # apply migrations
npm run db:seed                   # demo clinic with 14 days of history
npm run dev                       # API :4100 · worker · web :3100
```

Open:

| | URL |
|---|---|
| Landing page | http://localhost:3100 |
| Admin / staff sign-in | http://localhost:3100/login — `owner@demo.qwik.test` / `Demo@1234` (or `staff@…`) |
| TV display | http://localhost:3100/display/BR-DEMO |
| Join as a customer | http://localhost:3100/j/BR-DEMO |
| **WhatsApp simulator** | http://localhost:3100/dev/whatsapp — the full bot flow without a phone |

Everything in Docker instead: `docker compose --profile app up --build`.

### Connect real WhatsApp (Meta Cloud API)

1. Create an app at developers.facebook.com → add **WhatsApp** → note the **test phone number**, **Phone number ID** and a **temporary access token**; add your own phone as a test recipient.
2. Put them in `.env`: `WHATSAPP_PHONE_NUMBER`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` (App settings → Basic), and any `WHATSAPP_VERIFY_TOKEN` you choose.
3. Expose the API: `cloudflared tunnel --url http://localhost:4100` (or ngrok).
4. In Meta → WhatsApp → Configuration → Webhook: URL `https://<tunnel>/webhooks/whatsapp`, verify token = yours; subscribe to **messages**.
5. Restart `npm run dev`. QR codes now open WhatsApp (`wa.me/<number>?text=JOIN BR-…`) — reprint posters.

Notes: replies within 24 h of the customer's last message are free-form (a queue visit fits easily); anything later would need approved templates. A demo needs no verified business; going live for real businesses does.

### Scripts

| Command | What it does |
|---|---|
| `npm test` | unit + API/integration tests (own `qwik_test` DB and Redis prefix) |
| `npm run test:e2e` | Playwright browser journeys (starts the app if it isn't running) |
| `npm run load-test -- --clients 500 --calls 40 --joins 50` | live-update latency under load |
| `npm run webhook:simulate -- --from 919876543210 --text "JOIN BR-DEMO" [--twice]` | send a signed Meta-format webhook from the CLI |
| `npm run typecheck` / `npm run build` | all workspaces |
| `npm run db:studio` | browse the database |

## Project layout

```
apps/api        Fastify REST + webhooks + Socket.io           (tests in apps/api/test)
apps/worker     BullMQ: notifications, no-show timers, bot, retention
apps/web        Next.js 16: landing, admin, staff, TV, status, join, simulator
packages/core   queue engine (join, call-next, transitions), snapshots, bot, notifications
packages/db     Prisma schema, migrations (incl. partial unique index), seed
packages/shared state machine, wait estimate, templates, custom-field validation
e2e/            Playwright journeys        scripts/  load test, webhook simulator
```

## Deploying

* **Web** → Vercel (root `apps/web`, env `API_INTERNAL_URL`, `NEXT_PUBLIC_SOCKET_URL`) or the `web` Docker image.
* **API + worker** → Render / Railway / Fly / EC2 using the `api` and `worker` images (`Dockerfile` targets). The API runs `prisma migrate deploy` on boot.
* **Postgres** → Neon / Supabase; **Redis** → Upstash (TLS URL `rediss://…`).
* Set `NODE_ENV=production`, strong JWT secrets, `WEB_PUBLIC_URL`, `CORS_ORIGINS`, and the WhatsApp variables.

CI (`.github/workflows/ci.yml`): type-check → tests against real Postgres + Redis → build → Playwright E2E → Docker images.

## What's next

Appointments mixed with walk-ins · Hindi/regional-language bot · SMS fallback when WhatsApp fails · voice announcements in more languages · kiosk ticket printing · public API + webhooks for hospital systems · subscription plans.

---

## Brand

Logo files are in [`apps/web/public/brand`](apps/web/public/brand): app icon, WhatsApp profile picture, mark (colour / on dark / one colour). Colours: Qwik Green `#047857` · Token Orange `#F97316` · Ink `#0F172A` · Mint `#ECFDF5`. Type: Outfit ExtraBold (wordmark, headings), Inter (UI).
