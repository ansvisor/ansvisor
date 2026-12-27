-- ============================================================================
-- 00743: Find New Prompts' source counts, kept
-- ============================================================================
-- Find New Prompts' menu says how many items each source has. Two of them
-- (ChatGPT's searches and its follow-up questions) are counted from a month of
-- stored answers, over half a minute on a brand with thousands of prompts, and
-- the menu waited for the slowest. The last counts are kept here, so the menu
-- shows them at once while the API counts again behind it
-- (server/src/lib/suggestion-source-counts.js).
--
--   - counts: { gap, gsc, ga, fanout, followUp, dataSets }, a source that was
--     never counted left out.
--   - took_ms: how long each source took the last time, in milliseconds.
--
-- Numbers only, for the API alone: row-level security is on and there is no
-- policy. One new table: schema only, applies in seconds.

create table if not exists public.suggestion_source_counts (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  counts jsonb not null default '{}'::jsonb,
  took_ms jsonb not null default '{}'::jsonb,
  counted_at timestamptz not null default now()
);

alter table public.suggestion_source_counts enable row level security;
revoke all on public.suggestion_source_counts from anon, authenticated;
grant all on public.suggestion_source_counts to service_role;

comment on table public.suggestion_source_counts is
  'Find New Prompts'' source menu (00743): the last count of each data source for a brand and how long it took, shown while the API counts again. Service role only.';
