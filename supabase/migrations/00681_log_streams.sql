-- ============================================================================
-- 00681: Stream the activity log to a SIEM (#3488)
-- ============================================================================
-- A workspace's Admin (Enterprise, and self-host) sends its activity log
-- (00602) and its SCIM sync log (00674) to Splunk, Datadog, Elastic or an
-- HTTPS endpoint of their own, as it is written. Settings › Activity log ›
-- Stream to your SIEM; the API server sends (lib/log-stream-worker.js).
--
--   * One stream per workspace. Its token is sealed by the API with a key
--     only the API holds (CONNECTOR_CREDENTIALS_KEY, AES-256-GCM, the
--     stream's id as associated data), so the database never sees it in the
--     clear; only its last four characters are kept readable.
--   * No trigger and no queue: the logs are read after the stream's cursor,
--     (created_at, id) of the last row sent from each log, over their
--     (organization_id, created_at) indexes, at most p_limit rows a call. A
--     change is never held up by its stream, and a stream that fails keeps
--     its place: the rows wait in the logs, which keep them 18 months.
--   * claim_log_streams() takes the streams that are due for one pass, so two
--     servers never send the same rows; the pass gives them back with the
--     claim it got.
--   * log_stream_deliveries: each request sent, for the panel; kept 7 days
--     (the worker deletes older ones).
--
-- Schema and functions only: nothing is backfilled. Server only: the web
-- app reads and writes through the service role after checking the Admin
-- and the plan (web lib/actions/log-stream.ts).

create table if not exists public.log_streams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  destination text not null check (destination in ('splunk', 'datadog', 'elastic', 'https')),
  -- Where it posts: the HEC's or Elasticsearch's base address, the endpoint
  -- itself, or Datadog's intake for the site picked.
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  -- Splunk's index, Datadog's site, Elastic's data stream, the HTTPS
  -- endpoint's header name: short strings only.
  options jsonb not null default '{}'::jsonb
    check (jsonb_typeof(options) = 'object' and octet_length(options::text) <= 1024),
  -- The token, sealed by the API: { v, iv, tag, ct } as text.
  secret text not null check (char_length(secret) <= 4096),
  secret_last4 text not null check (char_length(secret_last4) <= 4),
  secret_set_at timestamptz not null default now(),
  secret_set_by uuid references public.profiles (id) on delete set null,
  -- Which logs it sends: the activity log, the SCIM sync log, or both.
  sources text[] not null default array['activity', 'scim']
    check (cardinality(sources) between 1 and 2 and sources <@ array['activity', 'scim']),
  status text not null default 'streaming' check (status in ('streaming', 'retrying', 'paused')),
  -- The last row sent from each log; the stream starts when it is made.
  activity_after_at timestamptz not null default now(),
  activity_after_id uuid not null default '00000000-0000-0000-0000-000000000000',
  scim_after_at timestamptz not null default now(),
  scim_after_id uuid not null default '00000000-0000-0000-0000-000000000000',
  -- Failed requests in a row, and when the next one may go.
  failures integer not null default 0 check (failures >= 0),
  next_attempt_at timestamptz not null default now(),
  failing_since timestamptz,
  last_error text check (last_error is null or last_error ~ '^[a-z0-9_]{1,40}$'),
  last_error_status integer,
  last_success_at timestamptz,
  -- Held by one pass (claim_log_streams) until it is given back or expires.
  claim uuid,
  claimed_until timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists log_streams_due_idx
  on public.log_streams (next_attempt_at)
  where status <> 'paused';

create table if not exists public.log_stream_deliveries (
  id bigint generated always as identity primary key,
  stream_id uuid not null references public.log_streams (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null default 'batch' check (kind in ('batch', 'test')),
  events integer not null check (events >= 0),
  ok boolean not null,
  http_status integer,
  error text check (error is null or error ~ '^[a-z0-9_]{1,40}$'),
  duration_ms integer check (duration_ms is null or duration_ms >= 0)
);

create index if not exists log_stream_deliveries_stream_at_idx
  on public.log_stream_deliveries (stream_id, at desc);
create index if not exists log_stream_deliveries_at_idx
  on public.log_stream_deliveries (at);

comment on table public.log_streams is
  'Stream to your SIEM (00681, #3488): a workspace''s destination for its activity log and SCIM sync log, with its sealed token and its place in each log. Server only.';
comment on table public.log_stream_deliveries is
  'Stream to your SIEM (00681): each request a stream sent, its event count and answer; kept 7 days. Server only.';

-- ─── The passes ─────────────────────────────────────────────────────────────

-- The streams due now, at most p_limit, each held for p_hold_seconds by the
-- claim this call returns; one another pass holds is skipped.
create or replace function public.claim_log_streams(
  p_limit integer default 20,
  p_hold_seconds integer default 120,
  p_organization uuid default null
)
returns setof public.log_streams
language sql
security definer
set search_path = public
as $$
  update public.log_streams s
  set claim = gen_random_uuid(),
      claimed_until = now() + make_interval(secs => greatest(10, least(coalesce(p_hold_seconds, 120), 600)))
  where s.id in (
    select id from public.log_streams
    where status <> 'paused'
      and next_attempt_at <= now()
      and (claimed_until is null or claimed_until < now())
      and (p_organization is null or organization_id = p_organization)
    order by next_attempt_at
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  )
  returning s.*;
$$;

-- A workspace's activity log rows after (p_after_at, p_after_id), written
-- before p_until, oldest first, at most p_limit.
create or replace function public.log_stream_activity_rows(
  p_organization uuid,
  p_after_at timestamptz,
  p_after_id uuid,
  p_until timestamptz,
  p_limit integer default 500
)
returns setof public.workspace_activity_log
language sql
stable
security definer
set search_path = public
as $$
  select * from public.workspace_activity_log
  where organization_id = p_organization
    and (created_at, id) > (p_after_at, p_after_id)
    and created_at < p_until
  order by created_at, id
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

-- The same for the SCIM sync log.
create or replace function public.log_stream_scim_rows(
  p_organization uuid,
  p_after_at timestamptz,
  p_after_id uuid,
  p_until timestamptz,
  p_limit integer default 500
)
returns setof public.scim_events
language sql
stable
security definer
set search_path = public
as $$
  select * from public.scim_events
  where organization_id = p_organization
    and (at, id) > (p_after_at, p_after_id)
    and at < p_until
  order by at, id
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

-- How many rows a stream has still to send, counted up to p_cap.
create or replace function public.log_stream_waiting(p_stream uuid, p_cap integer default 10000)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select
      (case when 'activity' = any (s.sources) then (
        select count(*) from (
          select 1 from public.workspace_activity_log a
          where a.organization_id = s.organization_id
            and (a.created_at, a.id) > (s.activity_after_at, s.activity_after_id)
          limit greatest(1, least(coalesce(p_cap, 10000), 100000))
        ) x) else 0 end)
      +
      (case when 'scim' = any (s.sources) then (
        select count(*) from (
          select 1 from public.scim_events e
          where e.organization_id = s.organization_id
            and (e.at, e.id) > (s.scim_after_at, s.scim_after_id)
          limit greatest(1, least(coalesce(p_cap, 10000), 100000))
        ) y) else 0 end)
    from public.log_streams s
    where s.id = p_stream
  ), 0)::integer;
$$;

-- ─── Who reads and writes: the server alone ─────────────────────────────────

alter table public.log_streams enable row level security;
alter table public.log_stream_deliveries enable row level security;

revoke all on table public.log_streams from anon, authenticated;
revoke all on table public.log_stream_deliveries from anon, authenticated;
grant all on table public.log_streams to service_role;
grant all on table public.log_stream_deliveries to service_role;

revoke all on function public.claim_log_streams(integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.log_stream_activity_rows(uuid, timestamptz, uuid, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.log_stream_scim_rows(uuid, timestamptz, uuid, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.log_stream_waiting(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_log_streams(integer, integer, uuid) to service_role;
grant execute on function public.log_stream_activity_rows(uuid, timestamptz, uuid, timestamptz, integer) to service_role;
grant execute on function public.log_stream_scim_rows(uuid, timestamptz, uuid, timestamptz, integer) to service_role;
grant execute on function public.log_stream_waiting(uuid, integer) to service_role;

notify pgrst, 'reload schema';
