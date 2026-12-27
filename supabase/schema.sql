-- ============================================================================
-- Coursology QBank - Supabase Hosting Schema (Auth + Subscriptions + QBank + Media)
-- Run this SQL inside your Supabase Project -> SQL Editor
-- ============================================================================

-- 1. Catalog of hosted QBank packages (e.g., USMLE Step 1, Step 2 CK, Step 3)
create table if not exists public.qbank_catalog (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  step text not null default 'Step 1',
  description text not null default '',
  version text not null default '1.0.0',
  schema_version integer not null default 1,
  question_count integer not null default 0,
  media_count integer not null default 0,
  storage_path text, -- Path to pre-built .sqlite file in Storage bucket 'qbanks'
  size_bytes bigint default 0,
  required_plan text check (required_plan in ('basic', 'pro', 'king')),
  is_published boolean not null default true,
  active_version text,
  sha256 text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 2. Hosted questions table (supports 3,600+ MCQs with dynamic options & multi-media metadata)
create table if not exists public.questions (
  id text primary key,
  qbank_slug text not null references public.qbank_catalog(slug) on delete cascade,
  question_type text not null default 'single_best_answer',
  stem text not null,
  clinical_vitals_json jsonb,
  lab_table_json jsonb,
  image_url text,
  image_caption text,
  options_json jsonb not null,
  correct_option_id text not null,
  educational_objective text not null,
  explanation text not null,
  incorrect_explanations_json jsonb not null default '{}'::jsonb,
  comparison_table_json jsonb,
  references_json jsonb,
  tags_json jsonb not null default '[]'::jsonb,
  media_json jsonb not null default '[]'::jsonb,
  media_in_stem boolean not null default false,
  randomize_options boolean not null default false,
  system text not null,
  subject text not null,
  difficulty text not null default 'Medium',
  high_yield_topic text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_questions_qbank_slug on public.questions(qbank_slug);
create index if not exists idx_questions_system_subject on public.questions(system, subject);
create index if not exists idx_questions_question_type on public.questions(question_type);

-- 2b. Non-destructive QBank version snapshots (service_role only)
create table if not exists public.qbank_versions (
  id uuid primary key default gen_random_uuid(),
  qbank_slug text not null references public.qbank_catalog(slug) on delete cascade,
  version text not null,
  schema_version integer not null default 1,
  storage_path text not null,
  sha256 text not null,
  size_bytes bigint not null default 0,
  question_count integer not null default 0,
  media_count integer not null default 0,
  required_plan text check (required_plan in ('basic', 'pro', 'king')),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (qbank_slug, version)
);

create index if not exists idx_qbank_versions_slug_created on public.qbank_versions(qbank_slug, created_at desc);

-- 3. User Subscription Records (linked to Supabase Auth users)
create table if not exists public.user_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  plan_name text not null default 'Free',
  status text not null default 'active' check (status in ('active', 'trial', 'expired', 'canceled', 'suspended', 'pending')),
  allowed_qbanks text[] not null default '{}'::text[],
  starts_at timestamptz default now(),
  expires_at timestamptz default null,
  subscription_source text not null default 'signup_default',
  external_customer_id text,
  external_subscription_id text,
  admin_notes text,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  auto_renew boolean not null default true,
  last_payment_event_at timestamptz,
  email_unsubscribed boolean not null default false,
  email_preferences jsonb not null default '{"reminders": true, "billing": true, "security": true, "marketing": false}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_subscriptions_email on public.user_subscriptions (lower(email));
create index if not exists idx_user_subscriptions_status on public.user_subscriptions (status);
create index if not exists idx_user_subscriptions_expires_at on public.user_subscriptions (expires_at);

-- Auto-create a Free tier subscription row whenever a new user signs up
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

drop trigger if exists on_auth_user_created_subscription on auth.users;
create trigger on_auth_user_created_subscription
  after insert on auth.users
  for each row execute procedure public.handle_new_user_subscription();

-- 3b. Subscription Audit Logs & Payment Readiness Tables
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

create index if not exists idx_sub_audit_target_created on public.subscription_audit_logs (target_user_id, created_at desc);

create table if not exists public.pricing_plans (
  tier text primary key check (tier in ('basic', 'pro', 'king')),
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

insert into public.pricing_plans (
  tier, plan_name, tagline, price_cents, promotional_price_cents, currency,
  billing_interval, duration_days, trial_days, included_qbanks, features, is_active
) values
  ('basic', 'Basic', 'Free account with sample vignettes, local offline study tools, and progress tracking', 0, null, 'USD', 'free', 0, 0, ARRAY['uworld-sample'], '["Free starter access & sample QBank", "Offline study tools, notes, and flashcards", "Per-user progress synchronization"]'::jsonb, true),
  ('pro', 'Pro', 'Paid account with expanded QBank access and full exam modes', null, null, 'USD', 'annual', 365, 0, ARRAY['uworld-sample', 'step1-cardiology'], '["All Basic features plus Pro-tier QBanks", "Timed, untimed, and custom review modes", "Activated via bank transfer serial number"]'::jsonb, false),
  ('king', 'King', 'Highest account tier with full access to all published QBanks', null, null, 'USD', 'annual', 365, 0, ARRAY['uworld-sample', 'step1-cardiology'], '["Unrestricted access to Basic, Pro, and King QBanks", "Full offline vault & review archive", "Activated via bank transfer serial number"]'::jsonb, false)
on conflict (tier) do nothing;

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  provider_session_id text,
  provider_payment_id text,
  idempotency_key text,
  plan_name text not null,
  plan_tier text check (plan_tier is null or plan_tier in ('basic', 'pro', 'king')),
  billing_interval text,
  status text not null check (status in ('pending', 'completed', 'failed', 'refunded', 'partially_refunded', 'canceled', 'disputed')),
  amount_cents integer not null default 0,
  expected_amount_cents integer not null default 0,
  paid_amount_cents integer,
  refunded_amount_cents integer not null default 0,
  provider_refund_id text,
  failure_reason text,
  dispute_status text,
  payment_mode text not null default 'disabled' check (payment_mode in ('disabled', 'sandbox', 'live')),
  reconciled_at timestamptz,
  currency text not null default 'USD',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_payment_tx_provider_session
  on public.payment_transactions (provider, provider_session_id)
  where provider_session_id is not null;
create unique index if not exists idx_payment_tx_idempotency
  on public.payment_transactions (idempotency_key)
  where idempotency_key is not null;

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text not null,
  status text not null default 'processed' check (status in ('processed', 'failed', 'ignored')),
  error_message text,
  event_created_at timestamptz,
  payload_summary jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  unique (provider, event_id)
);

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

-- 4. Grant table privileges & enable Row Level Security (RLS)
grant usage on schema public to anon, authenticated, service_role;
revoke all privileges on table public.qbank_catalog from public, anon, authenticated;
revoke all privileges on table public.questions from public, anon, authenticated;
revoke all privileges on table public.qbank_versions from public, anon, authenticated;
revoke all privileges on table public.subscription_audit_logs from public, anon, authenticated;
revoke all privileges on table public.pricing_plans from public, anon, authenticated;
revoke all privileges on table public.payment_transactions from public, anon, authenticated;
revoke all privileges on table public.payment_webhook_events from public, anon, authenticated;
revoke all privileges on table public.email_notifications from public, anon, authenticated;
revoke all privileges on table public.app_operational_events from public, anon, authenticated;
grant all privileges on table public.qbank_catalog to service_role;
grant all privileges on table public.questions to service_role;
grant all privileges on table public.qbank_versions to service_role;
grant all privileges on table public.subscription_audit_logs to service_role;
grant select on table public.pricing_plans to anon, authenticated;
grant all privileges on table public.pricing_plans to service_role;
grant select on table public.payment_transactions to authenticated;
grant all privileges on table public.payment_transactions to service_role;
grant all privileges on table public.payment_webhook_events to service_role;
grant all privileges on table public.email_notifications to service_role;
grant all privileges on table public.app_operational_events to service_role;

revoke insert, update, delete on table public.user_subscriptions from anon, authenticated;
grant select on table public.user_subscriptions to authenticated;
grant all on table public.user_subscriptions to service_role;

alter table public.qbank_catalog enable row level security;
alter table public.questions enable row level security;
alter table public.qbank_versions enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.subscription_audit_logs enable row level security;
alter table public.pricing_plans enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.email_notifications enable row level security;
alter table public.app_operational_events enable row level security;

drop policy if exists "Public can read pricing plans" on public.pricing_plans;
create policy "Public can read pricing plans"
  on public.pricing_plans for select
  to anon, authenticated
  using (true);

-- Catalog policies (locked down: no direct anon/authenticated access; served via backend service_role)
drop policy if exists "Authenticated users can read qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can upsert qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can update qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can delete qbank catalog" on public.qbank_catalog;

-- Questions policies (locked down: no direct anon/authenticated access; served via backend service_role)
drop policy if exists "Authenticated users can read questions" on public.questions;
drop policy if exists "Authenticated users can upsert questions" on public.questions;
drop policy if exists "Authenticated users can update questions" on public.questions;
drop policy if exists "Authenticated users can delete questions" on public.questions;

-- Subscription policies (users may read only their own row; mutations restricted to service_role / trigger)
drop policy if exists "Users can read own subscription" on public.user_subscriptions;
create policy "Users can read own subscription"
  on public.user_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can initialize own subscription" on public.user_subscriptions;

drop policy if exists "Users can read own payment transactions" on public.payment_transactions;
create policy "Users can read own payment transactions"
  on public.payment_transactions for select
  to authenticated
  using (auth.uid() = user_id);

-- 5. Storage Bucket 'qbanks' for pre-compiled .sqlite database files & per-user progress
--    (Strictly private; no direct anon/authenticated object policies; served via Express service_role)
insert into storage.buckets (id, name, public)
values ('qbanks', 'qbanks', false)
on conflict (id) do update set public = false;

drop policy if exists "Authenticated users can download qbank sqlite files" on storage.objects;
drop policy if exists "Authenticated users can upload qbank sqlite files" on storage.objects;
drop policy if exists "Authenticated users can update qbank sqlite files" on storage.objects;

-- 6. Storage Bucket 'qbank-media' for clinical question images (ECG, X-Ray, CT, Pathology, Labs)
--    Public read access only; uploads/updates restricted to backend service_role (verified owner)
insert into storage.buckets (id, name, public)
values ('qbank-media', 'qbank-media', true)
on conflict (id) do update set public = true;

drop policy if exists "Public can view qbank media images" on storage.objects;
create policy "Public can view qbank media images"
  on storage.objects for select
  to public
  using (bucket_id = 'qbank-media');

drop policy if exists "Authenticated users can upload qbank media images" on storage.objects;
drop policy if exists "Authenticated users can update qbank media images" on storage.objects;

-- ============================================================================
-- 7. Phase 3 Manual Bank Transfer, Staff Verification & Serial Number Licensing
-- ============================================================================

create table if not exists public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('payment_staff')),
  is_active boolean not null default true,
  permissions jsonb not null default '{"review_payments": true, "issue_serials": true, "assign_serials": true, "revoke_serials": true}'::jsonb,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_staff_roles_email on public.staff_roles (lower(email));
create index if not exists idx_staff_roles_active on public.staff_roles (is_active, role);

revoke all privileges on table public.staff_roles from public, anon, authenticated;
grant select on table public.staff_roles to authenticated;
grant all privileges on table public.staff_roles to service_role;
alter table public.staff_roles enable row level security;

drop policy if exists "Users can read own staff role" on public.staff_roles;
create policy "Users can read own staff role"
  on public.staff_roles for select
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.bank_transfer_config (
  id text primary key default 'default' check (id = 'default'),
  bank_name text not null default '',
  account_title text not null default '',
  account_number_or_iban text not null default '',
  branch_or_routing text not null default '',
  transfer_instructions text not null default '',
  supported_methods text[] not null default ARRAY['Bank Transfer / IBFT', 'RAAST']::text[],
  reference_instructions text not null default 'Include your generated Payment Request ID in the bank transfer reference/remarks.',
  support_contact text not null default '',
  payment_qr_image_url text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.bank_transfer_config (id) values ('default') on conflict (id) do nothing;

revoke all privileges on table public.bank_transfer_config from public, anon, authenticated;
grant select on table public.bank_transfer_config to authenticated;
grant all privileges on table public.bank_transfer_config to service_role;
alter table public.bank_transfer_config enable row level security;

drop policy if exists "Authenticated users can read bank transfer config" on public.bank_transfer_config;
create policy "Authenticated users can read bank transfer config"
  on public.bank_transfer_config for select
  to authenticated
  using (true);

create table if not exists public.manual_pricing_config (
  id text primary key default 'default' check (id = 'default'),
  currency text not null default 'PKR',
  minor_unit_scale integer not null default 100 check (minor_unit_scale in (1, 100)),
  price_6m_minor integer check (price_6m_minor is null or price_6m_minor >= 0),
  price_1y_minor integer check (price_1y_minor is null or price_1y_minor >= 0),
  price_2y_minor integer check (price_2y_minor is null or price_2y_minor >= 0),
  duration_6m_enabled boolean not null default true,
  duration_1y_enabled boolean not null default true,
  duration_2y_enabled boolean not null default true,
  included_qbank_slugs text[] not null default '{}'::text[],
  renewal_policy text not null default 'extend_from_expiry'
    check (renewal_policy in ('extend_from_expiry', 'start_immediately')),
  version integer not null default 1,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.manual_pricing_config (id, currency) values ('default', 'PKR') on conflict (id) do nothing;

revoke all privileges on table public.manual_pricing_config from public, anon, authenticated;
grant select on table public.manual_pricing_config to anon, authenticated;
grant all privileges on table public.manual_pricing_config to service_role;
alter table public.manual_pricing_config enable row level security;

drop policy if exists "Public can read manual pricing config" on public.manual_pricing_config;
create policy "Public can read manual pricing config"
  on public.manual_pricing_config for select
  to anon, authenticated
  using (true);

create table if not exists public.qbank_addon_pricing (
  qbank_slug text primary key,
  addon_price_minor integer check (addon_price_minor is null or addon_price_minor >= 0),
  is_available boolean not null default true,
  is_addon_enabled boolean not null default false,
  required_plan text check (required_plan is null or required_plan in ('basic', 'pro', 'king')),
  is_active boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

revoke all privileges on table public.qbank_addon_pricing from public, anon, authenticated;
grant select on table public.qbank_addon_pricing to anon, authenticated;
grant all privileges on table public.qbank_addon_pricing to service_role;
alter table public.qbank_addon_pricing enable row level security;

drop policy if exists "Public can read qbank addon pricing" on public.qbank_addon_pricing;
create policy "Public can read qbank addon pricing"
  on public.qbank_addon_pricing for select
  to anon, authenticated
  using (true);

create table if not exists public.manual_pricing_history (
  id uuid primary key default gen_random_uuid(),
  currency text not null,
  price_6m_minor integer,
  price_1y_minor integer,
  price_2y_minor integer,
  included_qbank_slugs text[] not null default '{}'::text[],
  addon_prices_snapshot jsonb not null default '[]'::jsonb,
  renewal_policy text not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_by_email text,
  change_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_manual_pricing_history_created
  on public.manual_pricing_history (created_at desc);

revoke all privileges on table public.manual_pricing_history from public, anon, authenticated;
grant all privileges on table public.manual_pricing_history to service_role;
alter table public.manual_pricing_history enable row level security;

create table if not exists public.manual_payment_requests (
  id uuid primary key default gen_random_uuid(),
  request_code text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text,
  user_name text,
  request_type text not null default 'new' check (request_type in ('new', 'renewal', 'addon')),
  duration_code text check (duration_code is null or duration_code in ('6m', '1y', '2y')),
  duration_months integer not null default 0 check (duration_months >= 0),
  included_qbanks_snapshot text[] not null default '{}'::text[],
  addon_qbanks_snapshot jsonb not null default '[]'::jsonb,
  pricing_snapshot jsonb not null default '{}'::jsonb,
  base_amount_minor integer not null default 0 check (base_amount_minor >= 0),
  addons_amount_minor integer not null default 0 check (addons_amount_minor >= 0),
  calculated_total_minor integer not null default 0 check (calculated_total_minor >= 0),
  submitted_amount_minor integer not null default 0 check (submitted_amount_minor >= 0),
  currency text not null default 'PKR',
  transaction_reference text not null,
  payment_date date not null,
  sender_name text,
  student_notes text,
  receipt_storage_path text,
  receipt_mime_type text,
  receipt_size_bytes integer,
  status text not null default 'submitted'
    check (status in ('awaiting_submission', 'submitted', 'under_review', 'approved', 'rejected', 'more_info_required', 'cancelled')),
  staff_notes text,
  rejection_reason text,
  more_info_message text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_by_email text,
  reviewed_at timestamptz,
  verified_payment_at timestamptz,
  duplicate_ref_flagged boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_manual_pay_req_user_created on public.manual_payment_requests (user_id, created_at desc);
create index if not exists idx_manual_pay_req_status_created on public.manual_payment_requests (status, created_at desc);
create index if not exists idx_manual_pay_req_txref on public.manual_payment_requests (lower(transaction_reference));

revoke all privileges on table public.manual_payment_requests from public, anon, authenticated;
grant select on table public.manual_payment_requests to authenticated;
grant all privileges on table public.manual_payment_requests to service_role;
alter table public.manual_payment_requests enable row level security;

drop policy if exists "Students can read own manual payment requests" on public.manual_payment_requests;
create policy "Students can read own manual payment requests"
  on public.manual_payment_requests for select
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.payment_verification_logs (
  id uuid primary key default gen_random_uuid(),
  payment_request_id uuid not null references public.manual_payment_requests(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_role text not null check (actor_role in ('owner', 'payment_staff', 'student', 'system')),
  action text not null,
  previous_status text,
  new_status text,
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_pay_verif_logs_req_created on public.payment_verification_logs (payment_request_id, created_at desc);
create index if not exists idx_pay_verif_logs_actor_created on public.payment_verification_logs (actor_user_id, created_at desc);

revoke all privileges on table public.payment_verification_logs from public, anon, authenticated;
grant all privileges on table public.payment_verification_logs to service_role;
alter table public.payment_verification_logs enable row level security;

create table if not exists public.subscription_serials (
  id uuid primary key default gen_random_uuid(),
  serial_prefix text not null,
  serial_hash text not null unique,
  payment_request_id uuid references public.manual_payment_requests(id) on delete set null,
  verified_payment_ref text,
  request_type text not null default 'new' check (request_type in ('new', 'renewal', 'addon')),
  duration_code text check (duration_code is null or duration_code in ('6m', '1y', '2y')),
  duration_months integer not null default 0 check (duration_months >= 0),
  base_package text not null default 'Standard Bundle',
  included_qbanks text[] not null default '{}'::text[],
  addon_qbanks text[] not null default '{}'::text[],
  approved_amount_minor integer not null default 0 check (approved_amount_minor >= 0),
  currency text not null default 'PKR',
  intended_user_id uuid references auth.users(id) on delete set null,
  intended_user_email text,
  is_account_bound boolean not null default true,
  status text not null default 'issued'
    check (status in ('generated', 'issued', 'redeemed', 'expired', 'revoked')),
  issued_by uuid references auth.users(id) on delete set null,
  issued_by_email text,
  issued_at timestamptz not null default now(),
  serial_expires_at timestamptz,
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_by_email text,
  redeemed_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  reissued_from_serial_id uuid references public.subscription_serials(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_serials_one_active_per_request
  on public.subscription_serials (payment_request_id)
  where payment_request_id is not null and status in ('generated', 'issued', 'redeemed');
create index if not exists idx_serials_intended_user on public.subscription_serials (intended_user_id, created_at desc);
create index if not exists idx_serials_status_created on public.subscription_serials (status, created_at desc);

revoke all privileges on table public.subscription_serials from public, anon, authenticated;
grant select on table public.subscription_serials to authenticated;
grant all privileges on table public.subscription_serials to service_role;
alter table public.subscription_serials enable row level security;

drop policy if exists "Students can view own serial status metadata" on public.subscription_serials;
create policy "Students can view own serial status metadata"
  on public.subscription_serials for select
  to authenticated
  using (auth.uid() = intended_user_id or auth.uid() = redeemed_by);

create table if not exists public.subscription_qbank_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  qbank_slug text not null,
  source text not null check (source in ('bundle_included', 'addon_purchased', 'owner_grant', 'serial_redemption')),
  serial_id uuid references public.subscription_serials(id) on delete set null,
  payment_request_id uuid references public.manual_payment_requests(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, qbank_slug)
);

create index if not exists idx_sub_qbank_entitlements_user on public.subscription_qbank_entitlements (user_id, status);

revoke all privileges on table public.subscription_qbank_entitlements from public, anon, authenticated;
grant select on table public.subscription_qbank_entitlements to authenticated;
grant all privileges on table public.subscription_qbank_entitlements to service_role;
alter table public.subscription_qbank_entitlements enable row level security;

drop policy if exists "Users can read own qbank entitlements" on public.subscription_qbank_entitlements;
create policy "Users can read own qbank entitlements"
  on public.subscription_qbank_entitlements for select
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.subscription_renewal_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('activation', 'renewal', 'addon_purchase', 'owner_adjustment', 'revocation', 'expiration')),
  duration_code text,
  duration_months integer not null default 0,
  previous_expires_at timestamptz,
  new_starts_at timestamptz,
  new_expires_at timestamptz,
  renewal_policy text,
  included_qbanks text[] not null default '{}'::text[],
  addon_qbanks text[] not null default '{}'::text[],
  serial_id uuid references public.subscription_serials(id) on delete set null,
  payment_request_id uuid references public.manual_payment_requests(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sub_renewal_history_user_created on public.subscription_renewal_history (user_id, created_at desc);

revoke all privileges on table public.subscription_renewal_history from public, anon, authenticated;
grant select on table public.subscription_renewal_history to authenticated;
grant all privileges on table public.subscription_renewal_history to service_role;
alter table public.subscription_renewal_history enable row level security;

drop policy if exists "Users can read own renewal history" on public.subscription_renewal_history;
create policy "Users can read own renewal history"
  on public.subscription_renewal_history for select
  to authenticated
  using (auth.uid() = user_id);

-- Private storage bucket 'payment-receipts' (no direct client/public object policies)
insert into storage.buckets (id, name, public)
values ('payment-receipts', 'payment-receipts', false)
on conflict (id) do update set public = false;

drop policy if exists "Anyone can view payment receipts" on storage.objects;
drop policy if exists "Authenticated users can upload payment receipts" on storage.objects;

create or replace function public.redeem_subscription_serial(
  p_serial_hash text,
  p_user_id uuid,
  p_user_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_serial public.subscription_serials%rowtype;
  v_sub public.user_subscriptions%rowtype;
  v_policy text := 'extend_from_expiry';
  v_now timestamptz := now();
  v_has_sub boolean := false;
  v_is_existing_active boolean := false;
  v_prev_expires timestamptz := null;
  v_new_starts timestamptz := v_now;
  v_base_for_expiry timestamptz := v_now;
  v_new_expires timestamptz := null;
  v_next_plan_name text := 'Standard Bundle';
  v_merged_qbanks text[] := '{}'::text[];
  v_slug text;
  v_event_type text := 'activation';
begin
  select * into v_serial from public.subscription_serials where serial_hash = p_serial_hash for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Invalid or unrecognized activation serial.');
  end if;
  if v_serial.status = 'revoked' then
    return jsonb_build_object('ok', false, 'code', 'REVOKED', 'error', 'This activation serial has been revoked.');
  end if;
  if v_serial.status = 'redeemed' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REDEEMED', 'error', 'This activation serial has already been redeemed.');
  end if;
  if v_serial.status = 'expired' or (v_serial.serial_expires_at is not null and v_serial.serial_expires_at <= v_now) then
    update public.subscription_serials set status = 'expired' where id = v_serial.id and status in ('generated', 'issued');
    return jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'This activation serial has expired before redemption.');
  end if;
  if v_serial.status not in ('generated', 'issued') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'error', 'This serial cannot be redeemed.');
  end if;
  if v_serial.is_account_bound and v_serial.intended_user_id is not null and v_serial.intended_user_id <> p_user_id then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_MISMATCH', 'error', 'This activation serial is assigned to a different student account.');
  end if;
  if v_serial.is_account_bound and v_serial.intended_user_id is null and v_serial.intended_user_email is not null and length(trim(v_serial.intended_user_email)) > 0 then
    if p_user_email is null or lower(trim(p_user_email)) <> lower(trim(v_serial.intended_user_email)) then
      return jsonb_build_object('ok', false, 'code', 'ACCOUNT_MISMATCH', 'error', 'This activation serial is assigned to a different email address.');
    end if;
  end if;

  select renewal_policy into v_policy from public.manual_pricing_config where id = 'default' limit 1;
  if v_policy is null then v_policy := 'extend_from_expiry'; end if;

  select * into v_sub from public.user_subscriptions where user_id = p_user_id for update;
  v_has_sub := found;
  if v_has_sub then
    v_prev_expires := v_sub.expires_at;
    v_is_existing_active := (
      v_sub.status in ('active', 'trial')
      and lower(coalesce(v_sub.plan_name, 'free')) <> 'free'
      and v_sub.expires_at is not null
      and v_sub.expires_at > v_now
    );
  end if;

  if v_serial.request_type = 'addon' then
    v_event_type := 'addon_purchase';
    if not v_is_existing_active and v_serial.duration_months <= 0 then
      return jsonb_build_object('ok', false, 'code', 'ACTIVE_SUB_REQUIRED', 'error', 'An active base subscription is required to redeem an add-on-only serial.');
    end if;
    if v_is_existing_active then
      v_new_starts := coalesce(v_sub.starts_at, v_now);
      v_new_expires := v_sub.expires_at;
      if v_serial.duration_months > 0 then
        v_new_expires := v_sub.expires_at + make_interval(months => v_serial.duration_months);
      end if;
      v_next_plan_name := v_sub.plan_name;
    else
      v_new_starts := v_now;
      v_new_expires := v_now + make_interval(months => greatest(1, v_serial.duration_months));
      v_next_plan_name := coalesce(nullif(v_serial.base_package, ''), 'Standard Bundle');
    end if;
  else
    v_event_type := case when v_serial.request_type = 'renewal' or v_is_existing_active then 'renewal' else 'activation' end;
    if v_is_existing_active and v_policy = 'extend_from_expiry' then
      v_new_starts := coalesce(v_sub.starts_at, v_now);
      v_base_for_expiry := v_sub.expires_at;
    else
      v_new_starts := v_now;
      v_base_for_expiry := v_now;
    end if;
    v_new_expires := v_base_for_expiry + make_interval(months => greatest(1, v_serial.duration_months));
    v_next_plan_name := coalesce(nullif(v_serial.base_package, ''), 'Standard Bundle');
    if v_is_existing_active then
      if (
        case
          when lower(coalesce(v_sub.plan_name, '')) in ('king', 'king plan', 'usmle king', 'usmle step 1 king', 'step 1 king', 'coursology king') then 3
          when lower(coalesce(v_sub.plan_name, '')) in ('pro', 'pro plan', 'usmle pro', 'usmle step 1 pro', 'step 1 pro', 'coursology pro') then 2
          else 1
        end
      ) > (
        case
          when lower(coalesce(v_next_plan_name, '')) in ('king', 'king plan', 'usmle king', 'usmle step 1 king', 'step 1 king', 'coursology king') then 3
          when lower(coalesce(v_next_plan_name, '')) in ('pro', 'pro plan', 'usmle pro', 'usmle step 1 pro', 'step 1 pro', 'coursology pro') then 2
          else 1
        end
      ) then
        v_next_plan_name := v_sub.plan_name;
      end if;
    end if;
  end if;

  if v_is_existing_active and v_sub.allowed_qbanks is not null then
    v_merged_qbanks := v_sub.allowed_qbanks;
  else
    v_merged_qbanks := '{}'::text[];
  end if;
  v_merged_qbanks := (
    select coalesce(array_agg(distinct lower(trim(x))), '{}'::text[])
    from unnest(
      coalesce(v_merged_qbanks, '{}'::text[]) ||
      coalesce(v_serial.included_qbanks, '{}'::text[]) ||
      coalesce(v_serial.addon_qbanks, '{}'::text[])
    ) as x
    where length(trim(x)) > 0
  );

  update public.subscription_serials
  set status = 'redeemed', redeemed_by = p_user_id, redeemed_by_email = coalesce(p_user_email, redeemed_by_email), redeemed_at = v_now
  where id = v_serial.id;

  insert into public.user_subscriptions (
    user_id, email, plan_name, status, allowed_qbanks, starts_at, expires_at,
    subscription_source, cancel_at_period_end, canceled_at, updated_at
  ) values (
    p_user_id, p_user_email, v_next_plan_name, 'active', v_merged_qbanks,
    v_new_starts, v_new_expires, 'serial_redemption', false, null, v_now
  )
  on conflict (user_id) do update set
    email = coalesce(excluded.email, public.user_subscriptions.email),
    plan_name = excluded.plan_name,
    status = 'active',
    allowed_qbanks = excluded.allowed_qbanks,
    starts_at = excluded.starts_at,
    expires_at = excluded.expires_at,
    subscription_source = 'serial_redemption',
    cancel_at_period_end = false,
    canceled_at = null,
    updated_at = v_now;

  foreach v_slug in array coalesce(v_serial.included_qbanks, '{}'::text[])
  loop
    v_slug := lower(trim(v_slug));
    if length(v_slug) > 0 then
      insert into public.subscription_qbank_entitlements (user_id, qbank_slug, source, serial_id, payment_request_id, status, starts_at, expires_at, updated_at)
      values (p_user_id, v_slug, 'bundle_included', v_serial.id, v_serial.payment_request_id, 'active', v_new_starts, v_new_expires, v_now)
      on conflict (user_id, qbank_slug) do update set
        source = excluded.source, serial_id = excluded.serial_id, payment_request_id = excluded.payment_request_id,
        status = 'active', starts_at = excluded.starts_at, expires_at = excluded.expires_at, updated_at = v_now;
    end if;
  end loop;

  foreach v_slug in array coalesce(v_serial.addon_qbanks, '{}'::text[])
  loop
    v_slug := lower(trim(v_slug));
    if length(v_slug) > 0 then
      insert into public.subscription_qbank_entitlements (user_id, qbank_slug, source, serial_id, payment_request_id, status, starts_at, expires_at, updated_at)
      values (p_user_id, v_slug, 'addon_purchased', v_serial.id, v_serial.payment_request_id, 'active', v_new_starts, v_new_expires, v_now)
      on conflict (user_id, qbank_slug) do update set
        source = excluded.source, serial_id = excluded.serial_id, payment_request_id = excluded.payment_request_id,
        status = 'active', starts_at = excluded.starts_at, expires_at = excluded.expires_at, updated_at = v_now;
    end if;
  end loop;

  insert into public.subscription_renewal_history (
    user_id, event_type, duration_code, duration_months, previous_expires_at,
    new_starts_at, new_expires_at, renewal_policy, included_qbanks, addon_qbanks,
    serial_id, payment_request_id, actor_user_id, notes
  ) values (
    p_user_id, v_event_type, v_serial.duration_code, v_serial.duration_months,
    v_prev_expires, v_new_starts, v_new_expires, v_policy,
    coalesce(v_serial.included_qbanks, '{}'::text[]), coalesce(v_serial.addon_qbanks, '{}'::text[]),
    v_serial.id, v_serial.payment_request_id, p_user_id,
    'Redeemed activation serial ' || v_serial.serial_prefix
  );

  insert into public.subscription_audit_logs (
    actor_user_id, actor_email, target_user_id, target_email, action, previous_state, new_state, reason
  ) values (
    p_user_id, p_user_email, p_user_id, p_user_email, 'serial_redeemed',
    case when v_has_sub then to_jsonb(v_sub) else '{}'::jsonb end,
    jsonb_build_object('plan_name', v_next_plan_name, 'status', 'active', 'allowed_qbanks', v_merged_qbanks, 'starts_at', v_new_starts, 'expires_at', v_new_expires, 'serial_id', v_serial.id, 'serial_prefix', v_serial.serial_prefix),
    'Student redeemed verified serial ' || v_serial.serial_prefix
  );

  return jsonb_build_object(
    'ok', true,
    'serialId', v_serial.id,
    'serialPrefix', v_serial.serial_prefix,
    'eventType', v_event_type,
    'planName', v_next_plan_name,
    'startsAt', v_new_starts,
    'expiresAt', v_new_expires,
    'allowedQbanks', v_merged_qbanks,
    'includedQbanks', coalesce(v_serial.included_qbanks, '{}'::text[]),
    'addonQbanks', coalesce(v_serial.addon_qbanks, '{}'::text[])
  );
end;
$$;

revoke all on function public.redeem_subscription_serial(text, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_subscription_serial(text, uuid, text) to service_role;

create table if not exists public.pwa_android_assetlinks (
  id text primary key default 'default' check (id = 'default'),
  package_name text not null default '',
  sha256_cert_fingerprints text[] not null default '{}'::text[],
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

revoke all privileges on table public.pwa_android_assetlinks from public, anon, authenticated;
grant all privileges on table public.pwa_android_assetlinks to service_role;
alter table public.pwa_android_assetlinks enable row level security;


