-- ============================================================================
-- 00692: Missing answers caught up the same day
-- ============================================================================
-- A provider job that failed used to be logged and forgotten: its prompt ×
-- platform × location stayed empty until the next night. Now each empty
-- cell is kept here with why, and the server asks it again by itself
-- (server/src/lib/tracking-catch-up.js):
--
--   * a failed job is asked again about 20 minutes later, at most twice
--     (next_retry_at, retries);
--   * a later pass the same day asks once more every cell of the day's run
--     that still has no answer (tracking_runs.catch_up_at marks the run's
--     pass as done).
--
-- Neither touches a cell that already has an answer (one answer a day). A
-- Google search with no AI Overview is a result, not a failure: it is kept
-- as `no_overview` and never asked again. Data health reads the rows to
-- list the prompts a platform keeps leaving empty.
--
--   tracking_cell_misses   one row per brand × prompt × platform × location
--                          × UTC day that had no answer, with its reason:
--                          failed         the provider couldn't get one
--                          no_overview    the platform showed none (Google
--                                         AI Overview, Naver AI Briefing,
--                                         Meta AI): a result
--                          wrong_location the platform answered from another
--                                         country, so it wasn't stored
--                          no_answer      nothing came back from the run; the
--                                         day's catch-up asked it again
--   record_tracking_miss   keeps one (insert or count again), scheduling
--                          the retry of a failed job
--   claim_tracking_retries a brand's retries that are due, taken once
--   tracking_caught_up_by_brand  per brand, platform and day, the kept cells
--                          that got their answer after all: staff's Tracking
--                          health counts them as caught up, not missing
--
-- Schema and functions only: a new empty table, a nullable column and its
-- functions. Nothing is filled, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

-- ─── Table ─────────────────────────────────────────────────────────────────

create table if not exists public.tracking_cell_misses (
  brand_id uuid not null references public.brands(id) on delete cascade,
  prompt_id uuid not null references public.prompts(id) on delete cascade,
  platform text not null,
  -- '' when the prompt has no location (one untargeted run).
  region text not null default '',
  day date not null,
  reason text not null check (reason in ('failed', 'no_overview', 'wrong_location', 'no_answer')),
  -- Times the cell came back empty that day.
  attempts smallint not null default 1,
  -- Retries the server queued for it (at most two).
  retries smallint not null default 0,
  next_retry_at timestamptz,
  last_failed_at timestamptz not null default now(),
  primary key (brand_id, prompt_id, platform, region, day)
);

create index if not exists tracking_cell_misses_brand_day_idx
  on public.tracking_cell_misses (brand_id, day);
create index if not exists tracking_cell_misses_retry_idx
  on public.tracking_cell_misses (next_retry_at)
  where next_retry_at is not null;

alter table public.tracking_cell_misses enable row level security;

drop policy if exists "tracking_cell_misses: member select" on public.tracking_cell_misses;
create policy "tracking_cell_misses: member select" on public.tracking_cell_misses
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

grant select on public.tracking_cell_misses to authenticated;

comment on table public.tracking_cell_misses is
  'A tracked prompt × platform × location × UTC day that had no answer, and why (00692): failed (asked again by the server), no_overview (the platform showed none: a result, never asked again), wrong_location, or no_answer (nothing came back; asked again by the day''s catch-up). A row whose cell has an answer that day was caught up. The server writes it; members read it for Data health.';

-- The day's catch-up pass of a run (00692): set once the pass is queued.
alter table public.tracking_runs add column if not exists catch_up_at timestamptz;

comment on column public.tracking_runs.catch_up_at is
  'When the same-day catch-up pass for this run was queued (00692); null before.';

-- ─── Functions ─────────────────────────────────────────────────────────────

create or replace function public.record_tracking_miss(
  p_brand_id uuid,
  p_prompt_id uuid,
  p_platform text,
  p_region text,
  p_reason text,
  p_retry_after interval default interval '20 minutes',
  p_max_retries integer default 2
)
returns void
language sql
volatile
security definer
set search_path to 'public'
as $$
  insert into public.tracking_cell_misses as m
    (brand_id, prompt_id, platform, region, day, reason, next_retry_at)
  values (
    p_brand_id, p_prompt_id, p_platform, coalesce(p_region, ''),
    (now() at time zone 'utc')::date, p_reason,
    case when p_reason = 'failed' and p_max_retries > 0 then now() + p_retry_after end
  )
  on conflict (brand_id, prompt_id, platform, region, day) do update
    set reason = excluded.reason,
        attempts = least(m.attempts + 1, 32767),
        last_failed_at = now(),
        next_retry_at = case
          when excluded.reason = 'failed' and m.retries < p_max_retries
            then now() + p_retry_after
        end;
$$;

revoke all on function public.record_tracking_miss(uuid, uuid, text, text, text, interval, integer)
  from public, anon, authenticated;
grant execute on function public.record_tracking_miss(uuid, uuid, text, text, text, interval, integer)
  to service_role;

comment on function public.record_tracking_miss(uuid, uuid, text, text, text, interval, integer) is
  'Keeps an empty cell of today (UTC) with its reason (00692); a failed one is asked again after p_retry_after while its retries are under p_max_retries. Server only.';

create or replace function public.claim_tracking_retries(
  p_brand_id uuid,
  p_now timestamptz default now()
)
returns table (prompt_id uuid, platform text, region text)
language sql
volatile
security definer
set search_path to 'public'
as $$
  update public.tracking_cell_misses m
     set retries = m.retries + 1,
         next_retry_at = null
   where m.brand_id = p_brand_id
     and m.next_retry_at is not null
     and m.next_retry_at <= p_now
     and m.day = (p_now at time zone 'utc')::date
  returning m.prompt_id, m.platform, m.region;
$$;

revoke all on function public.claim_tracking_retries(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_tracking_retries(uuid, timestamptz) to service_role;

comment on function public.claim_tracking_retries(uuid, timestamptz) is
  'A brand''s failed cells of today whose retry is due (00692), taken once: each is counted as retried and leaves the queue. Server only.';

create or replace function public.tracking_caught_up_by_brand(p_since date)
returns table (brand_id uuid, platform text, day date, caught_up bigint)
language sql
stable
security definer
set search_path to 'public'
as $$
  select m.brand_id, m.platform, m.day, count(*)::bigint as caught_up
  from public.tracking_cell_misses m
  where m.day >= p_since
    and m.reason in ('failed', 'no_answer')
    and exists (
      select 1
      from public.insights_prompt_daily d
      where d.brand_id = m.brand_id
        and d.prompt_id = m.prompt_id
        and d.platform = m.platform
        and coalesce(d.region, '') = m.region
        and d.day = m.day
        and d.answer_count > 0
    )
  group by m.brand_id, m.platform, m.day;
$$;

revoke all on function public.tracking_caught_up_by_brand(date)
  from public, anon, authenticated;
grant execute on function public.tracking_caught_up_by_brand(date) to service_role;

comment on function public.tracking_caught_up_by_brand(date) is
  'Per brand, platform and UTC day, the empty cells kept since p_since (00692) that got their answer the same day after all: the same-day retry and catch-up. Staff''s Tracking health only.';

