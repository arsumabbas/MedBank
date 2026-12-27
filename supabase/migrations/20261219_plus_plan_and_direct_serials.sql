-- =========================================================================
-- Migration: Strictly 3 Plans ('basic', 'pro', 'king') + Serial Redemption
-- Run this once in Supabase -> SQL Editor -> New query -> Run.
-- =========================================================================

do $$
begin
  -- 1. Drop old CHECK constraints if they exist
  if exists (select 1 from pg_constraint where conname = 'qbank_catalog_required_plan_check') then
    alter table public.qbank_catalog drop constraint qbank_catalog_required_plan_check;
  end if;

  if exists (select 1 from pg_constraint where conname = 'qbank_versions_required_plan_check') then
    alter table public.qbank_versions drop constraint qbank_versions_required_plan_check;
  end if;

  if exists (select 1 from pg_constraint where conname = 'pricing_plans_tier_check') then
    alter table public.pricing_plans drop constraint pricing_plans_tier_check;
  end if;

  if exists (select 1 from pg_constraint where conname = 'payment_transactions_plan_tier_check') then
    alter table public.payment_transactions drop constraint payment_transactions_plan_tier_check;
  end if;

  if exists (select 1 from pg_constraint where conname = 'qbank_addon_pricing_required_plan_check') then
    alter table public.qbank_addon_pricing drop constraint qbank_addon_pricing_required_plan_check;
  end if;

  -- 2. Safely map any existing legacy plan values to the 3 plans
  --    free -> basic, plus -> pro, premium -> king
  update public.qbank_catalog
  set required_plan = case required_plan
    when 'free' then 'basic'
    when 'plus' then 'pro'
    when 'premium' then 'king'
    else required_plan
  end
  where required_plan in ('free', 'plus', 'premium');

  update public.qbank_versions
  set required_plan = case required_plan
    when 'free' then 'basic'
    when 'plus' then 'pro'
    when 'premium' then 'king'
    else required_plan
  end
  where required_plan in ('free', 'plus', 'premium');

  update public.payment_transactions
  set plan_tier = case plan_tier
    when 'free' then 'basic'
    when 'plus' then 'pro'
    when 'premium' then 'king'
    else plan_tier
  end
  where plan_tier in ('free', 'plus', 'premium');

  update public.qbank_addon_pricing
  set required_plan = case required_plan
    when 'free' then 'basic'
    when 'plus' then 'pro'
    when 'premium' then 'king'
    else required_plan
  end
  where required_plan in ('free', 'plus', 'premium');

  -- 3. Keep only the 3 plans in pricing_plans
  delete from public.pricing_plans
  where tier in ('free', 'plus', 'premium');

  insert into public.pricing_plans (
    tier, plan_name, tagline, price_cents, promotional_price_cents, currency,
    billing_interval, duration_days, trial_days, included_qbanks, features, is_active
  ) values
    ('basic', 'Basic', 'Free account with sample vignettes, local offline study tools, and progress tracking', 0, null, 'USD', 'free', 0, 0, ARRAY['uworld-sample'], '["Free starter access & sample QBank", "Offline study tools, notes, and flashcards", "Per-user progress synchronization"]'::jsonb, true),
    ('pro', 'Pro', 'Paid account with expanded QBank access and full exam modes', null, null, 'USD', 'annual', 365, 0, ARRAY['uworld-sample', 'step1-cardiology'], '["All Basic features plus Pro-tier QBanks", "Timed, untimed, and custom review modes", "Activated via bank transfer serial number"]'::jsonb, false),
    ('king', 'King', 'Highest account tier with full access to all published QBanks', null, null, 'USD', 'annual', 365, 0, ARRAY['uworld-sample', 'step1-cardiology'], '["Unrestricted access to Basic, Pro, and King QBanks", "Full offline vault & review archive", "Activated via bank transfer serial number"]'::jsonb, false)
  on conflict (tier) do nothing;

  -- 4. Add strict 3-plan CHECK constraints ('basic', 'pro', 'king')
  alter table public.qbank_catalog
    add constraint qbank_catalog_required_plan_check
    check (required_plan in ('basic', 'pro', 'king'));

  alter table public.qbank_versions
    add constraint qbank_versions_required_plan_check
    check (required_plan in ('basic', 'pro', 'king'));

  alter table public.pricing_plans
    add constraint pricing_plans_tier_check
    check (tier in ('basic', 'pro', 'king'));

  alter table public.payment_transactions
    add constraint payment_transactions_plan_tier_check
    check (plan_tier is null or plan_tier in ('basic', 'pro', 'king'));

  alter table public.qbank_addon_pricing
    add constraint qbank_addon_pricing_required_plan_check
    check (required_plan is null or required_plan in ('basic', 'pro', 'king'));
end $$;

-- 5. Atomic serial redemption supporting 3 plans (Basic / Pro / King)
--    and email-bound single-use serial verification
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
  v_next_plan_name text := 'Pro';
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
      and lower(coalesce(v_sub.plan_name, 'basic')) not in ('free', 'basic')
      and v_sub.expires_at is not null
      and v_sub.expires_at > v_now
    );
  end if;

  if v_serial.request_type = 'addon' then
    v_event_type := 'addon_purchase';
    if not v_is_existing_active and v_serial.duration_months <= 0 then
      return jsonb_build_object('ok', false, 'code', 'ACTIVE_SUB_REQUIRED', 'error', 'An active Pro or King subscription is required to redeem an add-on-only serial.');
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
      v_next_plan_name := coalesce(nullif(v_serial.base_package, ''), 'Pro');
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
    v_next_plan_name := coalesce(nullif(v_serial.base_package, ''), 'Pro');
    if v_is_existing_active then
      -- Never downgrade an active King account when redeeming a Pro serial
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
