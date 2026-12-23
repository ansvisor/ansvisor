-- A team's AI share (#3649, part 4b): the most of the workspace's monthly AI
-- usage a team's people may use.
--
-- 00670 gave teams ai_share_pct (all teams together at most 100%) without
-- applying it. Here:
--   * prompt_improve_usage.team_id: the team of the person a row's AI call
--     was for. A new, empty column: rows already there stay without one, and
--     no row is written here.
--   * reserve_ai_usage takes the caller's team (p_team_id, from the server)
--     and reserve_chat_ai_usage finds it from the chat's author (a scheduled
--     chat has none). With a share, a hold that its team's spend this period
--     can't take is refused, under the same per-workspace lock as the
--     workspace's budget; the row keeps its team either way.
--   * team_ai_usage: each team's spend in a period, for Settings and Billing.
--
-- A share is a ceiling for the team, never a reserve: the workspace's own
-- budget still decides first, people without a team and work no person
-- started (scheduled runs, tracking) draw on it as before, and tracking is
-- never held by a share. Functions and one nullable column only, no
-- backfill. No index: the period's rows are found through the existing
-- (organization_id, used_at) index, and a workspace's rows of a month are few.

alter table public.prompt_improve_usage
  add column if not exists team_id uuid;

comment on column public.prompt_improve_usage.team_id is
  'Teams (00673): the team of the person the call was for, when they were in one (null: no team, or work no person started). No foreign key: a deleted team''s rows keep its id and count for no team.';

-- ─── The team a hold is for ────────────────────────────────────────────────

-- The team's share left: whether a hold of p_cost fits under its ceiling
-- (p_budget × ai_share_pct / 100) with what its rows spent since p_since,
-- own-key rows left out. True for no team, a team of another workspace, or
-- one without a share. Call it under the workspace's lock.
create or replace function public.team_ai_share_fits(
  p_organization_id uuid,
  p_team_id         uuid,
  p_since           timestamptz,
  p_budget          numeric,
  p_cost            numeric
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share numeric;
  v_spent numeric;
begin
  if p_team_id is null or p_budget is null then
    return true;
  end if;
  select t.ai_share_pct into v_share
  from public.teams t
  where t.id = p_team_id and t.organization_id = p_organization_id;
  if v_share is null then
    return true;
  end if;
  select coalesce(sum(u.cost_usd), 0) into v_spent
  from public.prompt_improve_usage u
  where u.organization_id = p_organization_id
    and u.team_id = p_team_id
    and u.used_at >= p_since
    and not u.own_key;
  return v_spent + greatest(coalesce(p_cost, 0), 0) <= p_budget * v_share / 100;
end;
$$;

revoke all on function public.team_ai_share_fits(uuid, uuid, timestamptz, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.team_ai_share_fits(uuid, uuid, timestamptz, numeric, numeric)
  to service_role;

-- ─── The budget's hold (00243, 00405), with the team ───────────────────────

drop function if exists public.reserve_ai_usage(
  uuid, timestamptz, numeric, numeric, text, text, uuid, uuid, uuid);

create or replace function public.reserve_ai_usage(
  p_organization_id  uuid,
  p_since            timestamptz,
  p_budget           numeric,
  p_cost             numeric,
  p_feature          text,
  p_model            text,
  p_prompt_id        uuid default null,
  p_action_id        uuid default null,
  p_content_draft_id uuid default null,
  p_team_id          uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_spent numeric;
  v_team  uuid;
  v_id    uuid;
begin
  -- One reservation at a time per organization: the next waits and sees this one.
  perform pg_advisory_xact_lock(hashtext('ai_usage:' || p_organization_id::text));

  select coalesce(sum(cost_usd), 0) into v_spent
  from public.prompt_improve_usage
  where organization_id = p_organization_id
    and used_at >= p_since
    and not own_key;

  if v_spent >= p_budget then
    return null;
  end if;

  -- The team only when it is the workspace's.
  select t.id into v_team
  from public.teams t
  where t.id = p_team_id and t.organization_id = p_organization_id;

  if not public.team_ai_share_fits(p_organization_id, v_team, p_since, p_budget, p_cost) then
    return null;
  end if;

  insert into public.prompt_improve_usage (
    organization_id, feature, model, prompt_id, action_id, content_draft_id, cost_usd, team_id)
  values (
    p_organization_id, p_feature, p_model, p_prompt_id, p_action_id, p_content_draft_id,
    greatest(p_cost, 0), v_team)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.reserve_ai_usage(
  uuid, timestamptz, numeric, numeric, text, text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(
  uuid, timestamptz, numeric, numeric, text, text, uuid, uuid, uuid, uuid)
  to service_role;

-- ─── A Chat step's hold (00405, 00419, 00457), with the author's team ──────

create or replace function public.reserve_chat_ai_usage(
  p_organization_id  uuid,
  p_chat_run_id      uuid,
  p_chat_run_step_id uuid,
  p_feature          text,
  p_model            text,
  p_cost             numeric,
  p_own_key          boolean,
  p_since            timestamptz,
  p_budget           numeric,
  p_agent_run_id     uuid default null,
  p_run_cap          numeric default null,
  p_schedule_id      uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_id uuid;
  v_agent_run uuid;
  v_schedule  uuid;
  v_author    uuid;
  v_team      uuid;
  v_agent_id  uuid;
  v_spent     numeric;
  v_run_spent numeric;
  v_id        uuid;
begin
  if p_feature is null or p_feature not in ('chat', 'agent', 'schedule', 'image') then
    raise exception 'not a Chat feature: %', p_feature using errcode = '22023';
  end if;
  select r.parent_run_id, c.agent_run_id, c.schedule_id, c.user_id
    into v_parent_id, v_agent_run, v_schedule, v_author
  from public.chat_runs r
  join public.chat_conversations c on c.id = r.conversation_id
  where r.id = p_chat_run_id
    and c.organization_id = p_organization_id;
  if not found or (
    p_chat_run_step_id is not null
    and not exists (
      select 1 from public.chat_run_steps s
      where s.id = p_chat_run_step_id and s.run_id = p_chat_run_id
    )
  ) then
    raise exception 'chat run not found' using errcode = 'P0002';
  end if;
  if p_agent_run_id is not null and p_agent_run_id is distinct from v_agent_run then
    raise exception 'agent run is not the chat''s' using errcode = '22023';
  end if;
  if p_schedule_id is not null and p_schedule_id is distinct from v_schedule then
    raise exception 'schedule is not the chat''s' using errcode = '22023';
  end if;
  if p_run_cap is not null and v_agent_run is null then
    raise exception 'a run cap needs an agent run' using errcode = '22023';
  end if;

  if v_agent_run is not null then
    select a.agent_id into v_agent_id
    from public.chat_agent_runs a
    where a.id = v_agent_run
      and a.organization_id = p_organization_id;
    if not found then
      raise exception 'agent run not found' using errcode = 'P0002';
    end if;
  end if;

  -- The author's team, in this workspace; a scheduled chat runs for no one.
  if v_schedule is null then
    select tm.team_id into v_team
    from public.team_members tm
    where tm.user_id = v_author and tm.organization_id = p_organization_id;
  end if;

  if (not coalesce(p_own_key, false) and p_budget is not null) or p_run_cap is not null then
    -- The lock reserve_ai_usage takes: one hold at a time per organization.
    perform pg_advisory_xact_lock(hashtext('ai_usage:' || p_organization_id::text));
  end if;

  if not coalesce(p_own_key, false) and p_budget is not null then
    select coalesce(sum(cost_usd), 0) into v_spent
    from public.prompt_improve_usage
    where organization_id = p_organization_id
      and used_at >= p_since
      and not own_key;

    if v_spent >= p_budget or v_spent + greatest(p_cost, 0) > p_budget then
      return null;
    end if;

    if not public.team_ai_share_fits(p_organization_id, v_team, p_since, p_budget, p_cost) then
      return null;
    end if;
  end if;

  if p_run_cap is not null then
    -- Own-key steps count too: the cap stops a runaway run on any key.
    select coalesce(sum(cost_usd), 0) into v_run_spent
    from public.prompt_improve_usage
    where agent_run_id = v_agent_run;

    if v_run_spent + greatest(p_cost, 0) > p_run_cap then
      return null;
    end if;
  end if;

  insert into public.prompt_improve_usage (
    organization_id, feature, model, cost_usd, own_key, chat_run_id, chat_run_step_id,
    agent_id, agent_run_id, parent_run_id, schedule_id, team_id)
  values (
    p_organization_id, p_feature, p_model, greatest(p_cost, 0), coalesce(p_own_key, false),
    p_chat_run_id, p_chat_run_step_id, v_agent_id, v_agent_run, v_parent_id, v_schedule, v_team)
  returning id into v_id;
  return v_id;
end;
$$;

-- ─── Each team's spend ─────────────────────────────────────────────────────

-- What each of the workspace's teams spent since p_since, own-key rows left
-- out: the teams with a row only.
create or replace function public.team_ai_usage(
  p_organization_id uuid,
  p_since           timestamptz
)
returns table (team_id uuid, cost_usd numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select u.team_id, sum(u.cost_usd) as cost_usd
  from public.prompt_improve_usage u
  join public.teams t on t.id = u.team_id and t.organization_id = u.organization_id
  where u.organization_id = p_organization_id
    and u.used_at >= p_since
    and not u.own_key
  group by u.team_id;
$$;

revoke all on function public.team_ai_usage(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.team_ai_usage(uuid, timestamptz) to service_role;

comment on function public.reserve_ai_usage(uuid, timestamptz, numeric, numeric, text, text, uuid, uuid, uuid, uuid) is
  'Holds a call''s cost (p_cost) under the per-organization lock while the period''s spend since p_since (own-key rows left out, holds in flight in) is under p_budget and, for the caller''s team (p_team_id, the workspace''s), the team''s spend plus p_cost fits its share (00673); returns the row to settle, or null.';

comment on function public.reserve_chat_ai_usage(uuid, uuid, uuid, text, text, numeric, boolean, timestamptz, numeric, uuid, numeric, uuid) is
  'Holds a Chat step''s worst-case cost (p_cost) under the per-organization lock, only while the period''s spend since p_since (own-key rows left out, holds in flight in) plus p_cost stays within p_budget, the chat author''s team''s spend plus p_cost fits its share (00673; a scheduled chat has no team) and, given p_run_cap, the agent run''s spend (own-key rows in) plus p_cost stays within it; returns the row to settle, or null. Own-key steps and an unlimited budget (null) skip the budget and share checks. The row is named by its run''s parent, its agent run''s agent (00419), its chat''s scheduled job (00457) and the author''s team (00673).';
