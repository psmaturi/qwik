# Deploying Qwik for free

| Part | Service | Free plan notes |
|---|---|---|
| Database | **Neon** (Postgres) | 0.5 GB, plenty for a demo |
| Redis (jobs, live updates) | **Upstash** | 500K commands/month; workers poll slowly to stay inside it |
| API + background workers | **Render** web service | sleeps after 15 min without traffic (first request then takes ~1 min) |
| Web app | **Vercel** | always on |

Sign in to all four with your GitHub account. About 20 minutes in total. Secrets go **only into the dashboards**, never into the repo or a chat.

---

## 1. Neon: the database (3 min)

1. neon.tech → **New project** → name `qwik`, region **Asia Pacific (Singapore)**.
2. **Connection details** → turn **off** "Pooled connection" → copy the string. It looks like
   `postgresql://<user>:<password>@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
   This is your `DATABASE_URL`.

## 2. Upstash: Redis (2 min)

1. console.upstash.com → **Create database** → name `qwik`, region **ap-southeast-1 (Singapore)**, type Regional, TLS on.
2. On the database page copy the **`rediss://…` URL** (the "Redis" / ioredis connection string, starts with `rediss://default:`). This is your `REDIS_URL`.

## 3. Render: the API (5 min)

1. dashboard.render.com → **New → Blueprint** → choose the `qwik` repo. Render reads `render.yaml`.
2. Fill the values it asks for:

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | from Neon |
   | `REDIS_URL` | from Upstash |
   | `WEB_PUBLIC_URL` / `CORS_ORIGINS` / `VAPID_SUBJECT` | leave `https://example.com` for now; set to the Vercel URL in step 5 |
   | `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | run `npx web-push generate-vapid-keys` on your laptop and paste both |

3. **Apply.** The first build takes about 5 minutes. When it's live, open `https://qwik-api.onrender.com/health` (your name may differ); it should show `"status":"ok"`.

## 4. Vercel: the web app (3 min)

1. vercel.com → **Add New → Project** → import the `qwik` repo.
2. **Root Directory:** `apps/web` (framework: Next.js, detected).
3. **Environment variables:**

   | Key | Value |
   |---|---|
   | `API_INTERNAL_URL` | `https://qwik-api.onrender.com` (your Render URL) |
   | `NEXT_PUBLIC_SOCKET_URL` | the same Render URL |
   | `NEXT_PUBLIC_DEMO_MODE` | `true` only if you seed the demo clinic (step 5); it shows the demo links and demo login hint |
   | `NEXT_PUBLIC_SITE_URL` | your Vercel URL (for share previews and the sitemap; optional on Vercel) |

4. **Deploy.** Note your URL, e.g. `https://qwik-xyz.vercel.app`.

## 5. Connect them (2 min)

1. In Render → `qwik-api` → **Environment**: set `WEB_PUBLIC_URL`, `CORS_ORIGINS` and `VAPID_SUBJECT` to your Vercel URL → **Save** (it redeploys).
2. Load the demo clinic once, from your laptop, against the Neon database:

   ```powershell
   $env:DATABASE_URL="<neon url>"; npm run db:seed
   ```

   Or skip it and create your own business from the sign-up page.

## 6. Keep it awake (optional, 2 min)

Render's free plan sleeps after 15 minutes. A free monitor at cron-job.org or uptimerobot.com that opens `https://<render-url>/health` every 10 minutes keeps it awake. One service fits inside Render's 750 free hours a month.

## Try it

| | |
|---|---|
| Landing | `https://<vercel-url>/` |
| Sign in | `owner@demo.qwik.test` / `Demo@1234` (if you seeded) |
| TV screen | `https://<vercel-url>/display/BR-DEMO` |
| Join as a customer (phone) | `https://<vercel-url>/j/BR-DEMO` → **Notify me** for a push notification |
| WhatsApp simulator | `https://<vercel-url>/dev/whatsapp` (demo mode, until real WhatsApp is connected) |

## Limits of the free setup

* **Render sleeps.** While asleep, delayed jobs (automatic no-show) wait until it wakes; the keep-awake monitor avoids this.
* **Rate limits** count the client IP that Vercel forwards.
* **Real WhatsApp** needs the Meta setup in the README; once those variables are set on Render, the simulator switches itself off.
* **Paid upgrade path:** a Render worker service (`npm run build -w @qwik/worker`, start `node apps/worker/dist/index.js`) instead of `RUN_WORKERS=true`, and the always-on plan.
