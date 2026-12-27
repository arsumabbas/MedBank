-- ============================================================================
-- Phase 2 Migration: Subscription Lifecycle, Audit Logs, Payment Readiness,
-- and Non-Destructive QBank Versioning
-- Idempotent & safe for existing live data (does not alter existing Pro rows).
-- ============================================================================

-- 1. Extend user_subscriptions for full lifecycle, start/expiry dates, and source tracking
alter table public.user_subscriptions
  add column if not exists starts_at timestamptz default now(),
  add column if not exists subscription_source text not null default 'signup_default',
  add column if not exists external_customer_id text,
  add column if not exists external_subscription_id text,
  add column if not exists admin_notes text;

-- Replace status check constraint safely to allow suspended and pending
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
      and rel.relname = 'user_subscriptions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.user_subscriptions drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.user_subscriptions
  add constraint user_subscriptions_status_check
  check (status in ('active', 'trial', 'expired', 'canceled', 'suspended', 'pending'));

create index if not exists idx_user_subscriptions_email on public.user_subscriptions (lower(email));
create index if not exists idx_user_subscriptions_status on public.user_subscriptions (status);
create index if not exists idx_user_subscriptions_expires_at on public.user_subscriptions (expires_at);
create index if not exists idx_user_subscriptions_updated_at on public.user_subscriptions (updated_at desc);

-- Ensure signup trigger preserves Phase 1B Free defaults and uses signup_default source
create or replace function public.handle_new_user_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_subscriptions (user_id, email, plan_name, status, allowed_qbanks, expires_at)
  values (new.id, new.email, 'Free', 'active', '{}'::text[], null)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- 2. Extend qbank_catalog and questions for versioning & optional educational references
alter table public.qbank_catalog
  add column if not exists required_plan text check (required_plan in ('free', 'basic', 'pro', 'premium')),
  add column if not exists is_published boolean not null default true,
  add column if not exists active_version text,
  add column if not exists sha256 text,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

alter table public.questions
  add column if not exists references_json jsonb;

-- 3. Immutable Subscription Audit Logs (service_role only)
create table if not exists public.subscription_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  target_email text,
  action text not null,
  previous_state jsonb not null default '{}'::jsonb,
  new_state jsonb not null default '{}'::jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sub_audit_target_created
  on public.subscription_audit_logs (target_user_id, created_at desc);
create index if not exists idx_sub_audit_created
  on public.subscription_audit_logs (created_at desc);

revoke all privileges on table public.subscription_audit_logs from public, anon, authenticated;
grant all privileges on table public.subscription_audit_logs to service_role;
alter table public.subscription_audit_logs enable row level security;

-- 4. Provider-Independent Payment Transactions & Webhook Idempotency
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  provider_session_id text,
  provider_payment_id text,
  plan_name text not null,
  status text not null check (status in ('pending', 'completed', 'failed', 'refunded', 'canceled')),
  amount_cents integer not null default 0,
  currency text not null default 'usd',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_payment_tx_provider_session
  on public.payment_transactions (provider, provider_session_id)
  where provider_session_id is not null;
create index if not exists idx_payment_tx_user_created
  on public.payment_transactions (user_id, created_at desc);

revoke all privileges on table public.payment_transactions from public, anon, authenticated;
grant select on table public.payment_transactions to authenticated;
grant all privileges on table public.payment_transactions to service_role;
alter table public.payment_transactions enable row level security;

drop policy if exists "Users can read own payment transactions" on public.payment_transactions;
create policy "Users can read own payment transactions"
  on public.payment_transactions for select
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text not null,
  payload_summary jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  unique (provider, event_id)
);

revoke all privileges on table public.payment_webhook_events from public, anon, authenticated;
grant all privileges on table public.payment_webhook_events to service_role;
alter table public.payment_webhook_events enable row level security;

-- 5. Non-Destructive QBank Versioning Table (service_role only)
create table if not exists public.qbank_versions (
  id uuid primary key default gen_random_uuid(),
  qbank_slug text not null references public.qbank_catalog(slug) on delete cascade,
  version text not null,
  storage_path text not null,
  sha256 text not null,
  size_bytes bigint not null default 0,
  question_count integer not null default 0,
  required_plan text check (required_plan in ('free', 'basic', 'pro', 'premium')),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (qbank_slug, version)
);

create index if not exists idx_qbank_versions_slug_created
  on public.qbank_versions (qbank_slug, created_at desc);

revoke all privileges on table public.qbank_versions from public, anon, authenticated;
grant all privileges on table public.qbank_versions to service_role;
alter table public.qbank_versions enable row level security;
