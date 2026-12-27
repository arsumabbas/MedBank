-- ============================================================================
-- Phase 3: QBank Schema v2 Additive Migration (Dynamic Options & Rich Media)
-- Non-destructive & idempotent. Preserves all existing catalog rows, questions,
-- versions, subscriptions, RLS lockdown, and private user progress separation.
-- ============================================================================

alter table public.qbank_catalog
  add column if not exists schema_version integer not null default 1,
  add column if not exists media_count integer not null default 0;

alter table public.qbank_versions
  add column if not exists schema_version integer not null default 1,
  add column if not exists media_count integer not null default 0;

alter table public.questions
  add column if not exists question_type text not null default 'single_best_answer',
  add column if not exists tags_json jsonb not null default '[]'::jsonb,
  add column if not exists media_json jsonb not null default '[]'::jsonb,
  add column if not exists media_in_stem boolean not null default false,
  add column if not exists randomize_options boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_questions_question_type on public.questions(question_type);
