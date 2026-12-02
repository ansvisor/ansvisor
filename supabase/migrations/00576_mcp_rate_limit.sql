-- ============================================================================
-- 00576: A request limit for MCP and its REST API, per credential
-- ============================================================================
-- Nothing limited how often an API key or an app's sign-in connection could
-- call /api/mcp (and the REST routes that sign in the same way). The web app
-- runs on serverless functions, so a counter in memory would be per instance:
-- the count lives here instead.
--
--   * mcp_request_counts: one row per credential and fixed window (a minute
--     by default). credential_id is the API key's id, or `oauth:<grant id>`
--     for an app's connection (McpAuthContext.apiKeyId).
--   * mcp_rate_hit(): adds one request to the credential's current window and
--     returns the count and the seconds left in the window, atomically (one
--     insert ... on conflict). The first request of a new window deletes the
--     credential's older windows, and at most 200 rows of any credential's
--     windows older than an hour, so the table stays about one row per
--     credential in use.
--
-- Only the service role reads or writes it (lib/mcp/rate-limit.ts): RLS on,
-- no policies, nothing granted to anon or authenticated.
--
-- Schema and a function only: a new, empty table; nothing backfilled.

create table if not exists public.mcp_request_counts (
  credential_id text not null,
  window_start timestamptz not null,
  request_count integer not null default 0,
  primary key (credential_id, window_start)
);

comment on table public.mcp_request_counts is
  '00576: MCP/REST API requests per credential (API key id, or oauth:<grant id>) per fixed window, for the request limit. Service role only.';

alter table public.mcp_request_counts enable row level security;
revoke all on table public.mcp_request_counts from public, anon, authenticated;
grant all on table public.mcp_request_counts to service_role;

create or replace function public.mcp_rate_hit(
  p_credential_id text,
  p_window_seconds integer default 60
)
returns table (hit_count integer, retry_after_seconds integer)
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  v_window integer := greatest(coalesce(p_window_seconds, 60), 1);
  v_start timestamptz := to_timestamp(
    floor(extract(epoch from now()) / v_window) * v_window
  );
  v_count integer;
begin
  insert into public.mcp_request_counts as c (credential_id, window_start, request_count)
  values (p_credential_id, v_start, 1)
  on conflict (credential_id, window_start)
  do update set request_count = c.request_count + 1
  returning c.request_count into v_count;

  -- A new window: drop this credential's old ones, and a few stale rows of
  -- credentials no longer in use, so the table never grows.
  if v_count = 1 then
    delete from public.mcp_request_counts
    where credential_id = p_credential_id
      and window_start < v_start;
    delete from public.mcp_request_counts
    where ctid in (
      select ctid from public.mcp_request_counts
      where window_start < now() - interval '1 hour'
      limit 200
    );
  end if;

  return query
  select v_count,
         greatest(
           ceil(extract(epoch from (v_start + make_interval(secs => v_window) - now())))::integer,
           1
         );
end;
$$;

comment on function public.mcp_rate_hit(text, integer) is
  '00576: counts one MCP/REST API request for a credential in the current fixed window; returns the count and the seconds left in the window. Service role only.';

revoke all on function public.mcp_rate_hit(text, integer) from public, anon, authenticated;
grant execute on function public.mcp_rate_hit(text, integer) to service_role;

notify pgrst, 'reload schema';
