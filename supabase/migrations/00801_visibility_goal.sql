-- ============================================================================
-- 00801: a brand's goal with a date (#4235)
-- ============================================================================
-- A KPI's target said how far, never by when. A brand now has one goal with a
-- date: its Visibility score, its rank on the leaderboard or its share of
-- voice, a target and the day to reach it by.
--
-- It lives on the KPI's own row, so the Action Center's target and the goal
-- are one number: goal_starts_on and goal_ends_on, on at most one KPI per
-- brand. The rank is a kpi_key of its own ('leaderboard_rank'), which the KPI
-- page doesn't list. The start, the figure now and On track or Behind are
-- worked out when they are read; nothing computed is kept.
--
--   * save_visibility_goal: sets it in one step, moving the dates off the KPI
--     that had them. As the caller: kpi_definitions' policies decide who may.
--   * mark_brand_kpi_setup and seed_kpi_presets: a goal set before the KPI
--     tab was ever opened doesn't take the ready-made KPIs away (00163).
--
-- Schema and functions only: two empty columns, applied in seconds.

set lock_timeout = '5s';

alter table public.kpi_definitions
  add column if not exists goal_starts_on date,
  add column if not exists goal_ends_on date;

alter table public.kpi_definitions
  drop constraint if exists kpi_definitions_goal_days;
alter table public.kpi_definitions
  add constraint kpi_definitions_goal_days check (
    (goal_starts_on is null) = (goal_ends_on is null)
    and (goal_ends_on is null or goal_ends_on >= goal_starts_on + 13)
  );

create unique index if not exists kpi_definitions_one_goal_idx
  on public.kpi_definitions (brand_id) where goal_ends_on is not null;

comment on column public.kpi_definitions.goal_starts_on is
  'The first day of the brand''s goal with a date (00801); null on every other KPI.';
comment on column public.kpi_definitions.goal_ends_on is
  'The day the goal is to be reached by (00801); kept once it passed, so its result still shows.';

-- p_restart: a new goal, from today. Without it, a goal on the same measure
-- keeps its first day, so a corrected target or day doesn't start it over.
create or replace function public.save_visibility_goal(
  p_brand_id uuid,
  p_kpi_key text,
  p_target numeric,
  p_ends_on date,
  p_restart boolean default false
)
returns void
language plpgsql
security invoker
set search_path to 'public'
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  if p_kpi_key not in ('ai_visibility', 'leaderboard_rank', 'share_of_voice')
     or p_target is null or p_target <= 0 or p_target > 100
     or p_ends_on is null or p_ends_on < v_today then
    raise exception 'invalid goal' using errcode = '22023';
  end if;

  -- The rank is no KPI of the Action Center's: without its goal, its row goes.
  delete from public.kpi_definitions
   where brand_id = p_brand_id
     and kpi_key = 'leaderboard_rank'
     and p_kpi_key <> 'leaderboard_rank';

  update public.kpi_definitions
     set goal_starts_on = null, goal_ends_on = null, updated_at = now()
   where brand_id = p_brand_id
     and kpi_key <> p_kpi_key
     and goal_ends_on is not null;

  insert into public.kpi_definitions as d
    (brand_id, kpi_key, target, timeframe, is_active, goal_starts_on, goal_ends_on)
  values (p_brand_id, p_kpi_key, p_target, 'monthly', true, v_today, p_ends_on)
  on conflict (brand_id, kpi_key) do update
     set target = excluded.target,
         is_active = true,
         goal_starts_on = case
           when p_restart or d.goal_starts_on is null then v_today
           else d.goal_starts_on
         end,
         goal_ends_on = excluded.goal_ends_on,
         updated_at = now();
end;
$$;

revoke all on function public.save_visibility_goal(uuid, text, numeric, date, boolean)
  from public, anon;
grant execute on function public.save_visibility_goal(uuid, text, numeric, date, boolean)
  to authenticated, service_role;

comment on function public.save_visibility_goal(uuid, text, numeric, date, boolean) is
  'Sets a brand''s one goal with a date (00801) on a KPI''s row, as the caller.';

-- ── The ready-made KPIs (00163) ─────────────────────────────────────────────
-- As before, but a row that carries the goal doesn't count as setting KPIs up.

create or replace function public.mark_brand_kpi_setup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.goal_ends_on is not null then
    return new;
  end if;
  update public.brands
     set kpi_setup_at = now()
   where id = new.brand_id
     and kpi_setup_at is null;
  return new;
end;
$$;

create or replace function public.seed_kpi_presets(p_brand_id uuid, p_kpis jsonb)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_org     uuid;
  v_setup   timestamptz;
begin
  select b.organization_id, b.kpi_setup_at
    into v_org, v_setup
  from public.brands b
  where b.id = p_brand_id
  for update;
  if not found then
    return false;
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.organization_id = v_org
      and p.role = any (array['admin', 'manager']::public.user_role[])
      and public.can_access_brand(p_brand_id)
  ) then
    raise exception 'Only admins and managers can set up KPIs' using errcode = '42501';
  end if;

  if v_setup is not null
     or exists (
       select 1 from public.kpi_definitions d
       where d.brand_id = p_brand_id and d.goal_ends_on is null
     ) then
    return false;
  end if;

  insert into public.kpi_definitions (brand_id, kpi_key, target, timeframe, is_active)
  select p_brand_id, k.value->>'key', (k.value->>'target')::numeric, 'monthly', true
  from jsonb_array_elements(coalesce(p_kpis, '[]'::jsonb)) k
  where coalesce(k.value->>'key', '') <> ''
    and (k.value->>'target')::numeric > 0
  on conflict (brand_id, kpi_key) do nothing;

  return found;
end;
$$;
