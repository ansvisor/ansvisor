-- ============================================================================
-- 00842: The IP address in the workspace's activity log (#3891)
-- ============================================================================
-- ip_address: where the person was when they made the change, for the
-- workspace's Admins. Written by the web app and the API server on the plans
-- with the log (Enterprise, the agency plans, self-host), and only for a
-- change a person made themselves in the app: never for an agent's run, an
-- AI app connected through MCP, or Ansvisor's own team.
--
--   * A column of its own, so details keeps refusing addresses as before.
--   * Kept for 90 days: clear_workspace_activity_ips() empties it, for the
--     API server's daily run, a batch at a time. The row stays its 18 months.
--   * The log stays append-only. The trigger lets one more update through:
--     that clearing, of a row past 90 days, and of ip_address alone.
--   * A person deleted: their address goes at once, with actor_id.
--   * The same policy as before: the workspace's Admins read it.
--
-- Schema and functions only; no row is filled in.

set lock_timeout = '5s';

alter table public.workspace_activity_log
  add column if not exists ip_address inet;

comment on column public.workspace_activity_log.ip_address is
  'Where the person was when they made the change (00842), on the plans with the log; null for an agent''s run, MCP, Ansvisor''s team, or when it isn''t known. Emptied after 90 days by clear_workspace_activity_ips(), and at once when the person is deleted.';

-- The clearing's own read: rows that still have an address, oldest first.
create index if not exists workspace_activity_log_ip_address_idx
  on public.workspace_activity_log (created_at)
  where ip_address is not null;

create or replace function public.workspace_activity_log_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- The retention purge: a row past 18 months, inside purge_workspace_activity_log().
    if current_setting('workspace.activity_log_purge', true) = 'on'
      and old.created_at < now() - interval '18 months' then
      return old;
    end if;
    -- The workspace deleted: the foreign key's cascade, once it is gone.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
  end if;
  -- A person or a brand deleted: the foreign keys' set null on actor_id or
  -- brand_id, and nothing else. The person's address goes with them.
  if tg_op = 'UPDATE'
    and (new.actor_id is not distinct from old.actor_id or new.actor_id is null)
    and (new.brand_id is not distinct from old.brand_id or new.brand_id is null)
    and (new.actor_id is distinct from old.actor_id or new.brand_id is distinct from old.brand_id)
    and (to_jsonb(new) - 'actor_id' - 'brand_id') = (to_jsonb(old) - 'actor_id' - 'brand_id') then
    if new.actor_id is null then
      new.ip_address := null;
    end if;
    return new;
  end if;
  -- An address past its 90 days, inside clear_workspace_activity_ips(), and nothing else.
  if tg_op = 'UPDATE'
    and current_setting('workspace.activity_log_ip_clear', true) = 'on'
    and old.created_at < now() - interval '90 days'
    and new.ip_address is null
    and (to_jsonb(new) - 'ip_address') = (to_jsonb(old) - 'ip_address') then
    return new;
  end if;
  raise exception 'The workspace activity log is append-only: its rows cannot be changed or deleted'
    using errcode = '42501';
end;
$$;

-- The one way an address is emptied, for the retention job: rows older than
-- p_before, which must be at least 90 days ago, oldest first, p_limit at a
-- time. Answers how many it emptied.
create or replace function public.clear_workspace_activity_ips(
  p_before timestamptz,
  p_limit integer default 5000
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cleared integer;
begin
  if p_before is null or p_before > now() - interval '90 days' then
    raise exception 'Workspace activity log addresses are kept for 90 days';
  end if;
  perform set_config('workspace.activity_log_ip_clear', 'on', true);
  update public.workspace_activity_log
  set ip_address = null
  where id in (
    select id from public.workspace_activity_log
    where ip_address is not null
      and created_at < p_before
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 5000), 10000))
  );
  get diagnostics v_cleared = row_count;
  perform set_config('workspace.activity_log_ip_clear', 'off', true);
  return v_cleared;
end;
$$;

revoke all on function public.clear_workspace_activity_ips(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.clear_workspace_activity_ips(timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
