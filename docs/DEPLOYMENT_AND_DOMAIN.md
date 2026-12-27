# Production Deployment, Custom Domain & Launch Guide

## 1. Runtime & Build Architecture

- **Build command:** `npm run build` (outputs optimized static SPA & service worker assets into `dist/`)
- **Start command:** `npm run start` (`node server.ts`, listens on `0.0.0.0:${PORT:-3000}`)
- **Liveness probe:** `GET /api/health` -> HTTP `200 { status: "ok", uptimeSeconds, timestamp }`
- **Readiness probe:** `GET /api/ready` -> HTTP `200` when Supabase Postgres is reachable (or local-offline-first mode when Supabase env vars are intentionally absent), HTTP `503` if Supabase env vars exist but service role or DB is unreachable.
- **Graceful shutdown:** Handles `SIGTERM` and `SIGINT`, closing active HTTP connections before exiting.

---

## 2. Custom Domain, DNS, TLS/HTTPS & Reverse Proxy

1. **DNS Records:**
   - Apex domain (`yourdomain.com`) -> `A`/`AAAA` or ALIAS/CNAME record to your managed host (e.g. Cloud Run custom domain mapping / Cloudflare Proxy / AWS ALB).
   - `www.yourdomain.com` -> `CNAME` to canonical domain or reverse proxy, configured with an HTTP `301` redirect to your canonical apex/subdomain (`https://yourdomain.com`).
2. **TLS / HTTPS & Proxy Headers:**
   - Enforce HTTPS end-to-end (`HSTS` is emitted automatically by `server/security.ts` on HTTPS/proxy requests).
   - Keep `app.set('trust proxy', 1)` active in `server.ts` so `X-Forwarded-Proto` and `X-Forwarded-For` are honored for HTTPS cookie flags and rate limiting.
3. **Production Environment Configuration:**
   - `NODE_ENV=production`
   - `APP_URL=https://yourdomain.com`
   - `ALLOWED_ORIGINS=https://yourdomain.com`
   - `SESSION_SECRET=<32+ random bytes>`
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `OWNER_EMAILS` / `OWNER_USER_IDS`
4. **Supabase Auth Redirect URLs:**
   - Add `https://yourdomain.com` and `https://yourdomain.com/?reset=1` to Supabase Dashboard -> Authentication -> URL Configuration -> Site URL & Redirect URLs.
5. **Cookie Security Checklist:**
   - Sealed `coursology_sb_session` cookie sets `HttpOnly; Secure; SameSite=Lax` automatically when served over HTTPS or `X-Forwarded-Proto: https`.

---

## 3. Payment & Email Cutover (When Ready)

1. Apply database migration: `supabase/migrations/20261213_phase3_commercial_launch.sql` (or ensure `supabase/schema.sql` is applied in full).
2. Configure owner pricing tiers in UI (`QBank Sync -> Owner Administration Console -> Billing, Pricing & Ops -> Pricing Plans`).
3. Configure email adapter (`EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_API_KEY`, `SCHEDULER_SECRET`, `SUPPORT_EMAIL`) and test via Owner Console -> Email & Operations -> Send Test Email.
4. Schedule daily cron job calling:
   - `POST https://yourdomain.com/api/jobs/expiry-reminders`
   - Header: `X-Scheduler-Secret: <SCHEDULER_SECRET>`
5. Select payment provider (Paddle MoR or Safepay Pakistan), wire its signed webhook & checkout adapter into `server/payments.ts`, verify thoroughly in `PAYMENT_MODE=sandbox`, then set `PAYMENT_MODE=live` and `PAYMENT_LIVE_APPROVED=true`.

---

## 4. Safe Rollback Procedure

- **App container rollback:** Redeploy previous container image / git tag.
- **Database safety:** All Phase 1B, Phase 2, and Phase 3 SQL migrations use additive columns (`ADD COLUMN IF NOT EXISTS`) and preserve existing user/subscription records. Never run `DROP TABLE` during rollback.
- **Emergency payment kill-switch:** Set `PAYMENT_MODE=disabled` (or unset `PAYMENT_LIVE_APPROVED`) to halt all checkout sessions and webhook mutations immediately while keeping studying & QBank downloads operational.
- **Non-destructive QBank version rollback:** Use Owner Console -> `Versions` on any QBank to reactivate a prior validated `.sqlite` release without re-uploading.
