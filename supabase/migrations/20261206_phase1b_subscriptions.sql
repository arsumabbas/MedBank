-- ============================================================================
-- Phase 1B Migration: Subscription Security & Backward-Compatible QBank Tiers
-- Safe, non-destructive, idempotent migration.
-- Does NOT modify Storage RLS, qbank_catalog RLS, questions RLS, or delete
-- existing legitimate user subscription rows.
-- ============================================================================

-- 1. Harden user_subscriptions defaults (Free tier by default, nullable expiry)
alter table public.user_subscriptions
  alter column plan_name set default 'Free';

alter table public.user_subscriptions
  alter column allowed_qbanks set default '{}'::text[];

alter table public.user_subscriptions
  alter column expires_at drop not null;

alter table public.user_subscriptions
  alter column expires_at set default null;

-- 2. Replace signup trigger function so new signups receive Free tier (never auto-Pro)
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

-- 3. Prevent authenticated users from inserting, updating, or deleting subscriptions directly
revoke insert, update, delete on table public.user_subscriptions from anon, authenticated;
grant select on table public.user_subscriptions to authenticated;
grant all on table public.user_subscriptions to service_role;

drop policy if exists "Users can initialize own subscription" on public.user_subscriptions;

drop policy if exists "Users can read own subscription" on public.user_subscriptions;
create policy "Users can read own subscription"
  on public.user_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

-- 4. Backward-compatible entitlement classification columns on qbank_catalog
-- (Does NOT alter qbank_catalog or questions RLS policies in Phase 1B)
alter table public.qbank_catalog
  add column if not exists required_plan text
  check (required_plan in ('free', 'basic', 'pro', 'premium'));

alter table public.qbank_catalog
  add column if not exists is_published boolean not null default true;

-- Classify approved step1-cardiology QBank as Basic or higher (non-destructive)
update public.qbank_catalog
set required_plan = 'basic'
where slug = 'step1-cardiology'
  and required_plan is null;
