-- ============================================================================
-- 00642: Account exports — all of a workspace's (or some brands') data in one .zip
-- ============================================================================
-- When a contract ends, or for a GDPR / KVKK data request, an Admin takes
-- everything Ansvisor holds for the workspace in one package: its brands,
-- topics, prompts, every AI answer, competitors, Action Center, content
-- drafts, audits, the team and the activity log (scale plan PR 20). No
-- secrets, no billing details, no internal costs.
--
--   * account_exports: one row a request. The workspace's Admins read its
--     exports; the app inserts them (after its own checks) and the API's
--     worker changes them, both with the service role.
--   * claim_account_export(): the worker's next job, the oldest queued one
--     or one whose worker stopped beating, taken under SKIP LOCKED so two
--     servers never take the same one.
--   * Files: the worker writes each of the package's files ("sections") as
--     gzip parts in the private answer-exports bucket (00633), under
--     {organization_id}/account/{export_id}/; the API zips them as the
--     download streams. A restart goes on from the next section.
--
-- Schema only: a new, empty table, its indexes and a function.

create table if not exists public.account_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  -- 'workspace': every brand, the team and the activity log; 'brands': the
  -- brands listed, nothing of the workspace's own.
  scope text not null check (scope in ('workspace', 'brands')),
  -- The brands asked for ('brands'), or every brand when the worker started
  -- ('workspace'): the package's brands stay the same after a restart.
  brand_ids uuid[] not null default '{}',
  -- The answers' format; the other files have their own (CSV, or NDJSON when nested).
  format text not null check (format in ('csv', 'ndjson')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'ready', 'failed', 'expired', 'cancelled')),
  -- Sections (the package's files, in order) written; a worker that restarts
  -- goes on from the next one. Total is known once the worker has started.
  sections_done integer not null default 0 check (sections_done >= 0),
  sections_total integer check (sections_total is null or sections_total >= 0),
  row_count bigint not null default 0,
  byte_size bigint not null default 0,
  error text check (error is null or char_length(error) <= 500),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  -- The worker's sign of life: a running job without one for minutes is taken again.
  heartbeat_at timestamptz,
  ready_at timestamptz,
  expires_at timestamptz,
  constraint account_exports_brands check (scope = 'workspace' or cardinality(brand_ids) > 0),
  constraint account_exports_sections_done
    check (sections_total is null or sections_done <= sections_total)
);

-- The Settings list: a workspace's exports, newest first; and its limits.
create index if not exists account_exports_org_created
  on public.account_exports (organization_id, created_at desc);

-- The worker's queue.
create index if not exists account_exports_open
  on public.account_exports (status, created_at)
  where status in ('queued', 'running');

-- The expiry sweep.
create index if not exists account_exports_ready_expires
  on public.account_exports (expires_at)
  where status = 'ready';

alter table public.account_exports enable row level security;
revoke all on table public.account_exports from anon, authenticated;
grant select on table public.account_exports to authenticated;
grant all on table public.account_exports to service_role;

-- The workspace's Admins, while they belong to it (as its activity log, 00602).
drop policy if exists "account_exports: admin read" on public.account_exports;
create policy "account_exports: admin read"
  on public.account_exports
  for select
  to authenticated
  using (
    organization_id in (
      select p.organization_id
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'admin'
    )
  );

comment on table public.account_exports is
  'Account exports (00642): all of a workspace''s or some brands'' data as one .zip, written by the API''s worker as gzip parts in the private answer-exports bucket ({organization_id}/account/{id}/). The workspace''s Admins read; the service role writes.';

-- The worker's next job: the oldest queued, else a running one whose worker
-- went quiet for p_stale (a restart mid-run). Marks it running and beats.
create or replace function public.claim_account_export(p_stale interval default interval '10 minutes')
returns setof public.account_exports
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.account_exports e
  set status = 'running',
      started_at = coalesce(e.started_at, now()),
      heartbeat_at = now()
  where e.id = (
    select q.id
    from public.account_exports q
    where q.status = 'queued'
       or (q.status = 'running' and (q.heartbeat_at is null or q.heartbeat_at < now() - p_stale))
    order by q.created_at
    limit 1
    for update skip locked
  )
  returning e.*;
$$;

revoke all on function public.claim_account_export(interval) from public, anon, authenticated;
grant execute on function public.claim_account_export(interval) to service_role;

comment on function public.claim_account_export(interval) is
  'Account exports (00642): the API worker''s next job (oldest queued, or a running one quiet for p_stale), marked running. SKIP LOCKED: two servers never take one job. Service role only.';

notify pgrst, 'reload schema';
