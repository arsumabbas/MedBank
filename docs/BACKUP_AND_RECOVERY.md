# Backup & Disaster Recovery Procedure

## 1. What Must Be Backed Up

1. **Supabase PostgreSQL Database**
   - `auth.users` (managed by Supabase Auth backups / PITR)
   - `public.user_subscriptions`
   - `public.subscription_audit_logs`
   - `public.pricing_plans`
   - `public.payment_transactions`
   - `public.payment_webhook_events`
   - `public.email_notifications`
   - `public.qbank_catalog`, `public.qbank_versions`, `public.questions`
2. **Supabase Private & Public Storage**
   - Bucket `qbanks` (`.sqlite` release binaries + `progress/<userId>/study-progress.json`)
   - Bucket `qbank-media` (clinical question exhibits)
3. **Environment & Infrastructure Configuration (Stored Out-of-Band in Secrets Manager)**
   - **Never** commit plaintext `.env` or secret keys into backups or Git. Store secrets strictly in your hosting secret manager (e.g., Cloud Run Secrets / Vault / 1Password).

---

## 2. Automated & Manual Export Tooling

- **CLI Metadata & SQLite Backup:**
  ```bash
  node scripts/backup-supabase.mjs --include-sqlite --out backups/coursology-$(date +%F).json
  ```
  - Produces a date-stamped JSON snapshot plus `<filename>.sha256` checksum manifest and (with `--include-sqlite`) verified `.sqlite` package binaries.
  - To encrypt backups at rest before copying off-host:
    ```bash
    gpg --symmetric --cipher-algo AES256 backups/coursology-$(date +%F).json
    rm backups/coursology-$(date +%F).json
    ```
- **Owner Console Snapshot:**
  - Verified owners can download a clean JSON snapshot of `qbank_catalog`, `qbank_versions`, `pricing_plans`, and `user_subscriptions` via `GET /api/admin/backup/catalog-snapshot` (or inside **Owner Admin -> Billing, Pricing & Ops**).

---

## 3. Recovery Scenarios

### Scenario A: Accidental QBank Overwrite or Bad Upload
1. Open **QBank Library Sync -> Owner Admin -> Versions** for the affected `slug`.
2. Verify SHA-256 and integrity status of the prior release.
3. Click **Activate** on the previous healthy version (zero data loss, immediate switch).

### Scenario B: Database Corruption or Accidental Row Deletion
1. Enable maintenance mode or set `PAYMENT_MODE=disabled`.
2. Restore Supabase Point-In-Time Recovery (PITR) or pg_dump archive in Supabase Dashboard.
3. Verify `user_subscriptions` policies & `service_role` grants remain locked down (`SELECT` only for `authenticated`, zero self-INSERT/UPDATE/DELETE).
4. Cross-check `step1-cardiology` catalog `required_plan = 'basic'`.

### Scenario C: Private `qbanks` Storage Loss
1. Re-create private bucket `qbanks` (`public = false`) with zero anonymous/authenticated direct Storage policies.
2. Restore archived `.sqlite` releases via Owner SQLite Publish wizard or `scripts/backup-supabase.mjs` artifacts, verifying each `sha256` against `qbank_versions`.

### Scenario D: Host Outage / Redeploy from Scratch
1. Provision fresh Node 22+ runtime host.
2. Restore runtime environment secrets (`SUPABASE_*`, `SESSION_SECRET`, `OWNER_EMAILS`, `PAYMENT_*`, `EMAIL_*`).
3. Deploy application (`npm ci && npm run build && npm run start`).
4. Confirm `GET /api/health` and `GET /api/ready` both return HTTP `200`.

### Scenario E: Webhook Downtime or Missed Payment Events
1. Check **Owner Admin -> Billing, Pricing & Ops -> Transactions & Webhooks** for `pending` transactions or `failed` webhook events.
2. Trigger webhook replay from provider dashboard or use **Reconcile** on individual pending transactions.
3. Never activate a subscription without verified provider confirmation or explicit owner audit-logged assignment.
