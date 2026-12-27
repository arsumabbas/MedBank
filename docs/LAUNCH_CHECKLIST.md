# Coursology USMLE QBank — Commercial Launch Checklist

Status legend:
- **Verified in codebase/tests**: Implemented and confirmed by automated/build verification.
- **Requires live Supabase/provider/hosting setup**: Server/schema/UI hooks implemented, awaiting external production credentials, migration run, or external hosting provisioning.
- **Deferred (intentional/post-selection)**: Requires business/legal decision by site owner before activation.

| Area | Check | Status |
| :--- | :--- | :--- |
| TypeScript & Build | `npx tsc --noEmit` & `npm run build` pass cleanly | Verified in codebase/tests |
| Security Hardening | HttpOnly AES-sealed cookies, zero browser tokens, RLS locked, private `qbanks` bucket, CSRF checks | Verified in codebase/tests |
| Cardiology Rule | `step1-cardiology` locked to `Basic+` minimum on server regardless of catalog override | Verified in codebase/tests |
| Phase 3 SQL Migration | Apply `supabase/migrations/20261213_phase3_commercial_launch.sql` on live Supabase project | Requires live Supabase/provider/hosting setup |
| Pricing Configuration | Paid tiers (`basic`, `pro`, `premium`) inactive/unset by default; owner must set real prices | Deferred (owner input required) |
| Payment Provider Cutover | Select Paddle (MoR) or Safepay (PK), wire credentials, test sandbox webhooks, approve live mode | Requires live Supabase/provider/hosting setup |
| Email Notifications | Configure `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_API_KEY`, `SCHEDULER_SECRET`, run test email | Requires live Supabase/provider/hosting setup |
| Expiry Reminder Cron | Schedule daily `POST /api/jobs/expiry-reminders` with `X-Scheduler-Secret` | Requires live Supabase/provider/hosting setup |
| Custom Domain & TLS | Point DNS, configure `301` www->apex, `APP_URL`, `ALLOWED_ORIGINS`, Supabase redirect URLs | Requires live Supabase/provider/hosting setup |
| Monitoring & Error Tracking | Structured redacted logs & `/api/health` + `/api/ready` + optional `MONITORING_DSN` | Verified in codebase/tests (DSN optional) |
| Backups | `scripts/backup-supabase.mjs` + `/api/admin/backup/catalog-snapshot`; schedule off-host encrypted cron | Requires live Supabase/provider/hosting setup |
| Legal Policies | Review Draft Terms, Privacy, Refund, Cancellation; populate `LEGAL_ENTITY_NAME` / `LEGAL_JURISDICTION` / `SUPPORT_EMAIL` | Deferred (legal review required) |
| Protected SQLite Integrity | `uworld-sample.sqlite`, `mock-usmle-step1.sqlite`, `step1-cardiology.sqlite` SHA-256 unchanged | Verified in codebase/tests |
