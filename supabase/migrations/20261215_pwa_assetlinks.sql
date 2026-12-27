-- Phase 3.1: Android TWA Digital Asset Links config for PWABuilder APK address-bar verification
-- Enables Owner Console to publish package_name + sha256_cert_fingerprints to /.well-known/assetlinks.json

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
