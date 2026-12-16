-- ============================================================================
-- 00633: Answer exports — every AI answer of a date range, with its full text
-- ============================================================================
-- Visibility's quick CSV has no answer text and stops at 50,000 rows: an
-- enterprise brand (10,000 prompts × 4 platforms) makes more than that in a
-- day. A person now asks for a range (at most 92 days) and a format (CSV or
-- NDJSON, gzipped); the API's worker writes the file in the background and
-- e-mails them when it is ready (scale plan PR 9).
--
--   * answer_exports: one row a request. Members who reach the brand read
--     its exports; the app inserts them (after its own checks) and the API's
--     worker changes them, both with the service role.
--   * claim_answer_export(): the worker's next job, the oldest queued one or
--     one whose worker stopped beating, taken under SKIP LOCKED so two
--     servers never take the same one.
--   * answer-exports bucket: private. The worker writes each day's rows as
--     gzip parts ({organization_id}/{export_id}/…); the API streams the parts
--     one after the other as one .gz file (gzip members joined are one valid
--     gzip stream), so no part comes near the storage's size limit. Nothing
--     here is ever public; parts are removed when the file expires.
--
-- Schema only: a new, empty table, its indexes, a function and a bucket.

create table if not exists public.answer_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  -- The range, in UTC days, both included (as Visibility's own ranges).
  day_from date not null,
  day_to date not null,
  -- The page's filters at the time: model, region, topicId, stage.
  filters jsonb not null default '{}'::jsonb,
  format text not null check (format in ('csv', 'ndjson')),
  -- The download: one gzip file, or a .zip of one file per day (for spreadsheets).
  layout text not null default 'single' check (layout in ('single', 'daily')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'ready', 'failed', 'expired', 'cancelled')),
  days_total integer generated always as ((day_to - day_from) + 1) stored,
  -- Days written; a worker that restarts goes on from the next one.
  days_done integer not null default 0,
  row_count bigint not null default 0,
  byte_size bigint not null default 0,
  error text check (error is null or char_length(error) <= 500),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  -- The worker's sign of life: a running job without one for minutes is taken again.
  heartbeat_at timestamptz,
  ready_at timestamptz,
  expires_at timestamptz,
  constraint answer_exports_range check (day_to >= day_from and day_to - day_from < 92),
  constraint answer_exports_days_done check (days_done between 0 and (day_to - day_from) + 1)
);

-- The dialog's list: a brand's exports, newest first.
create index if not exists answer_exports_brand_created
  on public.answer_exports (brand_id, created_at desc);

-- The worker's queue and the app's limits (jobs not finished, per workspace).
create index if not exists answer_exports_open
  on public.answer_exports (status, created_at)
  where status in ('queued', 'running');

-- The expiry sweep.
create index if not exists answer_exports_ready_expires
  on public.answer_exports (expires_at)
  where status = 'ready';

alter table public.answer_exports enable row level security;
revoke all on table public.answer_exports from anon, authenticated;
grant select on table public.answer_exports to authenticated;
grant all on table public.answer_exports to service_role;

drop policy if exists "answer_exports: member read" on public.answer_exports;
create policy "answer_exports: member read"
  on public.answer_exports
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.answer_exports is
  'Answer exports (00633): a brand''s AI answers of a range of UTC days, with their full text, written by the API''s worker as gzip parts in the private answer-exports bucket. Members who reach the brand read; the service role writes.';

-- The worker's next job: the oldest queued, else a running one whose worker
-- went quiet for p_stale (a restart mid-run). Marks it running and beats.
create or replace function public.claim_answer_export(p_stale interval default interval '10 minutes')
returns setof public.answer_exports
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.answer_exports e
  set status = 'running',
      started_at = coalesce(e.started_at, now()),
      heartbeat_at = now()
  where e.id = (
    select q.id
    from public.answer_exports q
    where q.status = 'queued'
       or (q.status = 'running' and (q.heartbeat_at is null or q.heartbeat_at < now() - p_stale))
    order by q.created_at
    limit 1
    for update skip locked
  )
  returning e.*;
$$;

revoke all on function public.claim_answer_export(interval) from public, anon, authenticated;
grant execute on function public.claim_answer_export(interval) to service_role;

comment on function public.claim_answer_export(interval) is
  'Answer exports (00633): the API worker''s next job (oldest queued, or a running one quiet for p_stale), marked running. SKIP LOCKED: two servers never take one job. Service role only.';

insert into storage.buckets (id, name, public)
values ('answer-exports', 'answer-exports', false)
-- Run again, it leaves the bucket as an admin may have set it.
on conflict (id) do nothing;

notify pgrst, 'reload schema';
