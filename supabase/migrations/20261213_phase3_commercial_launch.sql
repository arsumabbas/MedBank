-- ============================================================================
-- Phase 3 Migration: Commercial Launch Readiness
-- - Owner-editable pricing_plans catalog (paid tiers unconfigured/inactive by default)
-- - Extended payment_transactions (amount checks, refunds, disputes, sandbox/live mode)
-- - Extended payment_webhook_events (status, failure log, event timestamps)
-- - Extended user_subscriptions (renewal/cancellation/reminder/email preferences)
-- - Idempotent email_notifications delivery log
-- - Redacted app_operational_events log (service_role only)
-- Idempotent & non-destructive to existing subscriber records.
-- ============================================================================

-- 1. Owner-editable pricing catalog
create table if not exists public.pricing_plans (
  tier text primary key check (tier in ('free', 'basic', 'pro', 'premium')),
  plan_name text not null,
  tagline text not null default '',
  price_cents integer check (price_cents is null or price_cents >= 0),
  promotional_price_cents integer check (promotional_price_cents is null or promotional_price_cents >= 0),
  currency text not null default 'USD',
  billing_interval text not null default 'monthly'
    check (billing_interval in ('free', 'monthly', 'quarterly', 'annual', 'one_time')),
  duration_days integer not null default 30 check (duration_days >= 0),
  trial_days integer not null default 0 check (trial_days >= 0),
  included_qbanks text[] not null default '{}'::text[],
  features jsonb not null default '[]'::jsonb,
  is_active boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

-- Publicly readable via API or service_role; mutations strictly service_role (verified owner via backend)
revoke all privileges on table public.pricing_plans from public, anon, authenticated;
grant select on table public.pricing_plans to anon, authenticated;
grant all privileges on table public.pricing_plans to service_role;
alter table public.pricing_plans enable row level security;

drop policy if exists "Public can read pricing plans" on public.pricing_plans;
create policy "Public can read pricing plans"
  on public.pricing_plans for select
  to anon, authenticated
  using (true);

-- Seed baseline structure with NULL prices on paid tiers until the owner configures real pricing
insert into public.pricing_plans (
  tier, plan_name, tagline, price_cents, promotional_price_cents, currency,
  billing_interval, duration_days, trial_days, included_qbanks, features, is_active
) values
  (
    'free',
    'Free',
    'Sample vignettes, local offline study tools, and progress tracking',
    0,
    null,
    'USD',
    'free',
    0,
    0,
    ARRAY['uworld-sample'],
    '["Built-in Step 1 demo block & free-tier published QBanks", "Local IndexedDB vault, lab values, calculator, and notes", "Per-user progress synchronization"]'::jsonb,
    true
  ),
  (
    'basic',
    'Basic',
    'Core subject QBanks including Step 1 Cardiology',
    null,
    null,
    'USD',
    'monthly',
    30,
    0,
    ARRAY['uworld-sample', 'step1-cardiology'],
    '["Full access to Basic-tier QBanks (including step1-cardiology)", "Offline PWA download & cross-device progress sync", "Detailed answer rationales, performance analytics & flashcards"]'::jsonb,
    false
  ),
  (
    'pro',
    'Pro',
    'Expanded multi-system USMLE QBank library',
    null,
    null,
    'USD',
    'quarterly',
    90,
    0,
    ARRAY['uworld-sample', 'step1-cardiology'],
    '["All Basic-tier QBanks plus Pro-tier system packages", "Timed, untimed, and custom review exam modes", "Priority QBank version updates"]'::jsonb,
    false
  ),
  (
    'premium',
    'Premium',
    'Complete access across all published Step 1, Step 2 CK, and Step 3 QBanks',
    null,
    null,
    'USD',
    'annual',
    365,
    0,
    ARRAY['uworld-sample', 'step1-cardiology'],
    '["Unrestricted access to all published QBank packages", "Full offline vault & multi-session review archive", "All future published updates while active"]'::jsonb,
    false
  )
on conflict (tier) do nothing;

-- 2. Extend user_subscriptions for renewal, cancellation, out-of-order guard, and email preferences
alter table public.user_subscriptions
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists canceled_at timestamptz,
  add column if not exists auto_renew boolean not null default true,
  add column if not exists last_payment_event_at timestamptz,
  add column if not exists email_unsubscribed boolean not null default false,
  add column if not exists email_preferences jsonb not null default '{"reminders": true, "billing": true, "security": true, "marketing": false}'::jsonb;

-- 3. Extend payment_transactions with idempotency, expected vs paid amount verification, refunds, disputes, and mode
alter table public.payment_transactions
  add column if not exists idempotency_key text,
  add column if not exists plan_tier text check (plan_tier is null or plan_tier in ('free', 'basic', 'pro', 'premium')),
  add column if not exists billing_interval text,
  add column if not exists expected_amount_cents integer not null default 0,
  add column if not exists paid_amount_cents integer,
  add column if not exists refunded_amount_cents integer not null default 0,
  add column if not exists provider_refund_id text,
  add column if not exists failure_reason text,
  add column if not exists dispute_status text,
  add column if not exists payment_mode text not null default 'disabled' check (payment_mode in ('disabled', 'sandbox', 'live')),
  add column if not exists reconciled_at timestamptz;

do $$
declare
  c_name text;
begin
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'payment_transactions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.payment_transactions drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.payment_transactions
  add constraint payment_transactions_status_check
  check (status in ('pending', 'completed', 'failed', 'refunded', 'partially_refunded', 'canceled', 'disputed'));

create unique index if not exists idx_payment_tx_idempotency
  on public.payment_transactions (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_payment_tx_status_created
  on public.payment_transactions (status, created_at desc);

-- 4. Extend payment_webhook_events for failure tracking & out-of-order timestamps
alter table public.payment_webhook_events
  add column if not exists status text not null default 'processed' check (status in ('processed', 'failed', 'ignored')),
  add column if not exists error_message text,
  add column if not exists event_created_at timestamptz;

create index if not exists idx_payment_webhooks_status_processed
  on public.payment_webhook_events (status, processed_at desc);

-- 5. Idempotent email_notifications delivery log (service_role only)
create table if not exists public.email_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  recipient_email text not null,
  template_key text not null,
  dedup_key text not null unique,
  status text not null check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  provider text,
  provider_message_id text,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_notifications_user_created
  on public.email_notifications (user_id, created_at desc);
create index if not exists idx_email_notifications_status_created
  on public.email_notifications (status, created_at desc);

revoke all privileges on table public.email_notifications from public, anon, authenticated;
grant all privileges on table public.email_notifications to service_role;
alter table public.email_notifications enable row level security;

-- 6. Redacted operational/error log (service_role only)
create table if not exists public.app_operational_events (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('info', 'warn', 'error')),
  category text not null,
  error_code text,
  message text not null,
  request_id text,
  route text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_operational_events_created
  on public.app_operational_events (created_at desc);

revoke all privileges on table public.app_operational_events from public, anon, authenticated;
grant all privileges on table public.app_operational_events to service_role;
alter table public.app_operational_events enable row level security;
