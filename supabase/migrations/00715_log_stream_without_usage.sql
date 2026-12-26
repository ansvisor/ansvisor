-- ============================================================================
-- 00715: How the workspace is used stays out of the SIEM stream (#3891)
-- ============================================================================
-- The activity log now also has agent runs and skills used in Chat, on the
-- plans with the log. A stream was set up for security: it gets these only
-- once an Admin can choose them, as an option of its own that is off at
-- first. Until then the two functions a stream reads by (00681) leave them
-- out. Functions only; the rows stay on the page and in its CSV.
--
-- The areas are USAGE_AREAS in web/src/lib/activity-log/actions.ts.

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
    and split_part(action, '.', 1) not in ('agent')
  order by created_at, id
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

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
            and split_part(a.action, '.', 1) not in ('agent')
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

revoke all on function public.log_stream_activity_rows(uuid, timestamptz, uuid, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.log_stream_activity_rows(uuid, timestamptz, uuid, timestamptz, integer)
  to service_role;
revoke all on function public.log_stream_waiting(uuid, integer) from public, anon, authenticated;
grant execute on function public.log_stream_waiting(uuid, integer) to service_role;
