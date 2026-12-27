-- ============================================================================
-- Phase 3 Migration (Manual Bank Transfer, Staff Verification, Serial Licensing,
-- Flexible Duration/Bundle Pricing, Add-on Entitlements & Renewal History)
-- Idempotent & non-destructive to existing users, Pro subscriptions, and QBanks.
-- ============================================================================

-- 1. Server-managed staff roles (never sourced from editable user_metadata)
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

-- 2. Owner-configured Bank Transfer Details (read-only to students; no bank secrets)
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

insert into public.bank_transfer_config (id)
values ('default')
on conflict (id) do nothing;

revoke all privileges on table public.bank_transfer_config from public, anon, authenticated;
grant select on table public.bank_transfer_config to authenticated;
grant all privileges on table public.bank_transfer_config to service_role;
alter table public.bank_transfer_config enable row level security;

drop policy if exists "Authenticated users can read bank transfer config" on public.bank_transfer_config;
create policy "Authenticated users can read bank transfer config"
  on public.bank_transfer_config for select
  to authenticated
  using (true);

-- 3. Owner-configured Manual Bundle & Duration Pricing (integer minor units)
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

insert into public.manual_pricing_config (id, currency)
values ('default', 'PKR')
on conflict (id) do nothing;

revoke all privileges on table public.manual_pricing_config from public, anon, authenticated;
grant select on table public.manual_pricing_config to anon, authenticated;
grant all privileges on table public.manual_pricing_config to service_role;
alter table public.manual_pricing_config enable row level security;

drop policy if exists "Public can read manual pricing config" on public.manual_pricing_config;
create policy "Public can read manual pricing config"
  on public.manual_pricing_config for select
  to anon, authenticated
  using (true);

-- 3b. Per-QBank add-on pricing & availability configuration
create table if not exists public.qbank_addon_pricing (
  qbank_slug text primary key,
  addon_price_minor integer check (addon_price_minor is null or addon_price_minor >= 0),
  is_available boolean not null default true,
  is_addon_enabled boolean not null default false,
  required_plan text check (required_plan is null or required_plan in ('free', 'basic', 'pro', 'premium')),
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

-- 3c. Immutable pricing configuration history (service_role only)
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

-- 4. Student Manual Bank Payment Requests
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

create index if not exists idx_manual_pay_req_user_created
  on public.manual_payment_requests (user_id, created_at desc);
create index if not exists idx_manual_pay_req_status_created
  on public.manual_payment_requests (status, created_at desc);
create index if not exists idx_manual_pay_req_txref
  on public.manual_payment_requests (lower(transaction_reference));

revoke all privileges on table public.manual_payment_requests from public, anon, authenticated;
grant select on table public.manual_payment_requests to authenticated;
grant all privileges on table public.manual_payment_requests to service_role;
alter table public.manual_payment_requests enable row level security;

drop policy if exists "Students can read own manual payment requests" on public.manual_payment_requests;
create policy "Students can read own manual payment requests"
  on public.manual_payment_requests for select
  to authenticated
  using (auth.uid() = user_id);

-- 5. Immutable Payment Verification Logs (service_role only)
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

create index if not exists idx_pay_verif_logs_req_created
  on public.payment_verification_logs (payment_request_id, created_at desc);
create index if not exists idx_pay_verif_logs_actor_created
  on public.payment_verification_logs (actor_user_id, created_at desc);

revoke all privileges on table public.payment_verification_logs from public, anon, authenticated;
grant all privileges on table public.payment_verification_logs to service_role;
alter table public.payment_verification_logs enable row level security;

-- 6. Cryptographic Subscription Serials (hash-only storage after issuance)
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

-- Guarantee a single verified payment request cannot issue multiple concurrent active/redeemed serials
create unique index if not exists idx_serials_one_active_per_request
  on public.subscription_serials (payment_request_id)
  where payment_request_id is not null and status in ('generated', 'issued', 'redeemed');

create index if not exists idx_serials_intended_user
  on public.subscription_serials (intended_user_id, created_at desc);
create index if not exists idx_serials_status_created
  on public.subscription_serials (status, created_at desc);

revoke all privileges on table public.subscription_serials from public, anon, authenticated;
grant select on table public.subscription_serials to authenticated;
grant all privileges on table public.subscription_serials to service_role;
alter table public.subscription_serials enable row level security;

drop policy if exists "Students can view own serial status metadata" on public.subscription_serials;
create policy "Students can view own serial status metadata"
  on public.subscription_serials for select
  to authenticated
  using (auth.uid() = intended_user_id or auth.uid() = redeemed_by);

-- 7. Per-QBank Subscription Entitlements & Renewal History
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

create index if not exists idx_sub_qbank_entitlements_user
  on public.subscription_qbank_entitlements (user_id, status);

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

create index if not exists idx_sub_renewal_history_user_created
  on public.subscription_renewal_history (user_id, created_at desc);

revoke all privileges on table public.subscription_renewal_history from public, anon, authenticated;
grant select on table public.subscription_renewal_history to authenticated;
grant all privileges on table public.subscription_renewal_history to service_role;
alter table public.subscription_renewal_history enable row level security;

drop policy if exists "Users can read own renewal history" on public.subscription_renewal_history;
create policy "Users can read own renewal history"
  on public.subscription_renewal_history for select
  to authenticated
  using (auth.uid() = user_id);

-- 8. Private Storage Bucket 'payment-receipts' (no public or client storage policies)
insert into storage.buckets (id, name, public)
values ('payment-receipts', 'payment-receipts', false)
on conflict (id) do update set public = false;

drop policy if exists "Anyone can view payment receipts" on storage.objects;
drop policy if exists "Authenticated users can upload payment receipts" on storage.objects;

-- 9. Atomic Serial Redemption Function (single-use row lock + calendar-month expiry)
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
  select *
  into v_serial
  from public.subscription_serials
  where serial_hash = p_serial_hash
  for update;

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
    update public.subscription_serials
      set status = 'expired'
      where id = v_serial.id and status in ('generated', 'issued');
    return jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'This activation serial has expired before redemption.');
  end if;

  if v_serial.status not in ('generated', 'issued') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'error', 'This serial cannot be redeemed.');
  end if;

  if v_serial.is_account_bound and v_serial.intended_user_id is not null and v_serial.intended_user_id <> p_user_id then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_MISMATCH', 'error', 'This activation serial is assigned to a different student account.');
  end if;

  select renewal_policy
  into v_policy
  from public.manual_pricing_config
  where id = 'default'
  limit 1;
  if v_policy is null then
    v_policy := 'extend_from_expiry';
  end if;

  select *
  into v_sub
  from public.user_subscriptions
  where user_id = p_user_id
  for update;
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

    -- Preserve legitimate existing Pro/Premium tiers on renewal/extension
    if v_has_sub and lower(coalesce(v_sub.plan_name, '')) in ('pro', 'usmle pro', 'usmle step 1 pro', 'step 1 pro', 'coursology pro', 'premium', 'usmle premium', 'all access', 'all-access', 'unlimited') then
      v_next_plan_name := v_sub.plan_name;
    else
      v_next_plan_name := coalesce(nullif(v_serial.base_package, ''), 'Standard Bundle');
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
  set
    status = 'redeemed',
    redeemed_by = p_user_id,
    redeemed_by_email = coalesce(p_user_email, redeemed_by_email),
    redeemed_at = v_now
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
      insert into public.subscription_qbank_entitlements (
        user_id, qbank_slug, source, serial_id, payment_request_id, status, starts_at, expires_at, updated_at
      ) values (
        p_user_id, v_slug, 'bundle_included', v_serial.id, v_serial.payment_request_id, 'active', v_new_starts, v_new_expires, v_now
      )
      on conflict (user_id, qbank_slug) do update set
        source = excluded.source,
        serial_id = excluded.serial_id,
        payment_request_id = excluded.payment_request_id,
        status = 'active',
        starts_at = excluded.starts_at,
        expires_at = excluded.expires_at,
        updated_at = v_now;
    end if;
  end loop;

  foreach v_slug in array coalesce(v_serial.addon_qbanks, '{}'::text[])
  loop
    v_slug := lower(trim(v_slug));
    if length(v_slug) > 0 then
      insert into public.subscription_qbank_entitlements (
        user_id, qbank_slug, source, serial_id, payment_request_id, status, starts_at, expires_at, updated_at
      ) values (
        p_user_id, v_slug, 'addon_purchased', v_serial.id, v_serial.payment_request_id, 'active', v_new_starts, v_new_expires, v_now
      )
      on conflict (user_id, qbank_slug) do update set
        source = excluded.source,
        serial_id = excluded.serial_id,
        payment_request_id = excluded.payment_request_id,
        status = 'active',
        starts_at = excluded.starts_at,
        expires_at = excluded.expires_at,
        updated_at = v_now;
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
    p_user_id, p_user_email, p_user_id, p_user_email,
    'serial_redeemed',
    case when v_has_sub then to_jsonb(v_sub) else '{}'::jsonb end,
    jsonb_build_object(
      'plan_name', v_next_plan_name,
      'status', 'active',
      'allowed_qbanks', v_merged_qbanks,
      'starts_at', v_new_starts,
      'expires_at', v_new_expires,
      'serial_id', v_serial.id,
      'serial_prefix', v_serial.serial_prefix
    ),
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
