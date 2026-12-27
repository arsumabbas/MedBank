-- ============================================================================
-- Phase 1C-2 Migration: QBank Catalog, Questions & Storage Access Lockdown
-- Safe, non-destructive, idempotent migration representing executed Phase 1C-2
-- database hardening.
-- Preserves all subscription rows, catalog data, questions, Storage objects,
-- and the authenticated user's own-row SELECT policy on user_subscriptions.
-- ============================================================================

-- 1. Revoke all direct table privileges from PUBLIC, anon, and authenticated on
--    qbank_catalog and questions; grant full access to service_role only.
revoke all privileges on table public.qbank_catalog from public, anon, authenticated;
revoke all privileges on table public.questions from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on table public.qbank_catalog to service_role;
grant all privileges on table public.questions to service_role;

-- 2. Keep Row Level Security enabled and remove permissive authenticated policies
--    on public.qbank_catalog and public.questions.
alter table public.qbank_catalog enable row level security;
alter table public.questions enable row level security;

drop policy if exists "Authenticated users can read qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can upsert qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can update qbank catalog" on public.qbank_catalog;
drop policy if exists "Authenticated users can delete qbank catalog" on public.qbank_catalog;

drop policy if exists "Authenticated users can read questions" on public.questions;
drop policy if exists "Authenticated users can upsert questions" on public.questions;
drop policy if exists "Authenticated users can update questions" on public.questions;
drop policy if exists "Authenticated users can delete questions" on public.questions;

-- 3. Preserve user_subscriptions own-row SELECT policy and service_role access
alter table public.user_subscriptions enable row level security;
revoke insert, update, delete on table public.user_subscriptions from anon, authenticated;
grant select on table public.user_subscriptions to authenticated;
grant all privileges on table public.user_subscriptions to service_role;

drop policy if exists "Users can initialize own subscription" on public.user_subscriptions;
drop policy if exists "Users can read own subscription" on public.user_subscriptions;
create policy "Users can read own subscription"
  on public.user_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

-- 4. Keep Storage bucket 'qbanks' strictly private and remove all authenticated
--    direct object download/upload/update policies (served via Express service_role).
insert into storage.buckets (id, name, public)
values ('qbanks', 'qbanks', false)
on conflict (id) do update set public = false;

drop policy if exists "Authenticated users can download qbank sqlite files" on storage.objects;
drop policy if exists "Authenticated users can upload qbank sqlite files" on storage.objects;
drop policy if exists "Authenticated users can update qbank sqlite files" on storage.objects;

-- 5. Remove authenticated upload/update policies on 'qbank-media'; keep public
--    read access for question clinical media images.
insert into storage.buckets (id, name, public)
values ('qbank-media', 'qbank-media', true)
on conflict (id) do update set public = true;

drop policy if exists "Authenticated users can upload qbank media images" on storage.objects;
drop policy if exists "Authenticated users can update qbank media images" on storage.objects;

drop policy if exists "Public can view qbank media images" on storage.objects;
create policy "Public can view qbank media images"
  on storage.objects for select
  to public
  using (bucket_id = 'qbank-media');
