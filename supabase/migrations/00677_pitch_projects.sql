-- ============================================================================
-- 00677: pitch projects — a 7-day prospect brand outside the plan's limits (#3644)
-- ============================================================================
-- An agency shows a prospect their AI visibility before the deal with a pitch
-- project: a brand that tracks and reports like any other for 7 days, with a
-- small fixed prompt allowance, and that never counts against the plan's
-- brands or prompt locations. Converted, it becomes an ordinary brand and
-- keeps everything; left alone, its tracking stops when it ends and the
-- server deletes it 14 days later (web/src/lib/pitch-projects.ts holds the
-- numbers; the server's sweep comes in its own change).
--
-- 1. `brands.pitch_expires_at`: when the pitch ends; null on every other
--    brand, and on a pitch once it is converted. A brand whose value has
--    passed has ended: its tracking stops, and an end user can't resume it
--    (the guard below). Only the server sets it (guard_brand_server_columns).
--
-- 2. `brand_pitches`: one row per pitch ever started, kept when its brand is
--    deleted (brand_id set null): the month's count, the 90-day rule for a
--    website pitched again, and the staff page read it. Service role only.
--
-- 3. The plan's counts leave pitch brands out, as they leave the demo brand
--    out (00380): org_brand_count (maxBrands), org_prompt_location_usage
--    (maxPrompts) and org_platform_slot_usage (slots). 00659's definitions,
--    plus `b.pitch_expires_at is null`.
--
-- 4. org_pitch_usage(org): the pitches running now and started this calendar
--    month (UTC), for the workspace's members and the server.
--
-- 5. A pitch's prompts: at most pitch_prompt_cap() (25) active, each in one
--    location, once a day, daily (not weekly). A trigger refuses anything
--    else, whichever path writes the prompt. Bulk import (import_prompts,
--    00634's) counts a pitch's own allowance, so the rows past it wait.
--
-- 6. The staff's log (00618) takes the pitch actions the staff page writes.
--
-- Schema and functions only, applied in seconds: a nullable column with no
-- default and an empty table; no row is changed.

set lock_timeout = '5s';

-- ── 1. brands.pitch_expires_at ──────────────────────────────────────────────
alter table public.brands
  add column if not exists pitch_expires_at timestamptz;

comment on column public.brands.pitch_expires_at is
  'A pitch project (00677): when it ends. Null on an ordinary brand and on a converted pitch. A pitch brand never counts against the plan''s brands or prompt locations; once this has passed its tracking stops and it is deleted after the grace period. Set by the server only.';

-- The workspace's pitches, for the counts and the server's sweep. Empty until one is started.
create index if not exists idx_brands_pitch
  on public.brands (organization_id, pitch_expires_at)
  where pitch_expires_at is not null;

-- ── 2. brand_pitches ────────────────────────────────────────────────────────
create table if not exists public.brand_pitches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete set null,
  brand_name text not null,
  domain text not null,
  created_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  extended_at timestamptz,
  converted_at timestamptz,
  ended_at timestamptz,
  ended_by text,
  deleted_at timestamptz,
  -- The reminders the server sent (PR 2's sweep): one each, at most.
  ending_mailed_at timestamptz,
  ended_mailed_at timestamptz,
  deleting_mailed_at timestamptz,
  constraint brand_pitches_expires_after_start check (expires_at > started_at),
  constraint brand_pitches_ended_by_check
    check (ended_by is null or ended_by in ('expiry', 'staff')),
  constraint brand_pitches_domain_format check (char_length(domain) between 1 and 253)
);

create unique index if not exists brand_pitches_brand_idx
  on public.brand_pitches (brand_id)
  where brand_id is not null;
create index if not exists brand_pitches_org_started_idx
  on public.brand_pitches (organization_id, started_at desc);
create index if not exists brand_pitches_org_domain_idx
  on public.brand_pitches (organization_id, domain, started_at desc);
-- The server's sweep: pitches neither converted nor deleted, by their end.
create index if not exists brand_pitches_open_idx
  on public.brand_pitches (expires_at)
  where converted_at is null and deleted_at is null;

alter table public.brand_pitches enable row level security;

revoke all on table public.brand_pitches from anon, authenticated;
grant select, insert, update, delete on table public.brand_pitches to service_role;

comment on table public.brand_pitches is
  'Pitch projects (00677): one row per pitch a workspace started, kept after its brand is deleted, for the month''s count, the 90-day rule and the staff page. Service role only.';

-- ── 3. The plan's counts leave pitches out ──────────────────────────────────

create or replace function public.org_brand_count(p_organization_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.brands b
  where b.organization_id = p_organization_id
    and not b.is_demo
    and b.pitch_expires_at is null
    and (
      coalesce(auth.role(), '') = 'service_role'
      or exists (
        select 1 from public.profiles pf
        where pf.id = auth.uid() and pf.organization_id = p_organization_id
      )
    );
$$;

comment on function public.org_brand_count(uuid) is
  'Brand access (00390): the organization''s brands the plan counts (maxBrands), the demo brand (00380) and pitch projects (00677) left out, whatever brands the caller sees. For its members and the server; 0 for anyone else.';

create or replace function public.org_prompt_location_usage(p_organization_id uuid)
returns table (brand_id uuid, locations bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with per_brand as (
    select b.id,
           (
             coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
               filter (where not w.weekly), 0)
             + ceil(coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1))
               filter (where w.weekly), 0)::numeric / public.weekly_prompt_divisor())
           )::bigint as locations
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.brands b on b.id = ps.brand_id
    join public.organizations o on o.id = b.organization_id
    cross join lateral (
      select p.tracking_frequency = 'weekly'
             and public.weekly_tracking_allowed(o.plan, o.weekly_tracking) as weekly
    ) w
    where b.organization_id = p_organization_id
      and not b.is_demo
      and b.pitch_expires_at is null
      and p.is_active
      and (
        coalesce(auth.role(), '') = 'service_role'
        or exists (
          select 1 from public.profiles pf
          where pf.id = auth.uid() and pf.organization_id = p_organization_id
        )
      )
    group by b.id
  ),
  shown as (
    select
      case
        when coalesce(auth.role(), '') = 'service_role'
          or u.id in (select public.user_brand_ids())
        then u.id
      end as brand_id,
      u.locations
    from per_brand u
  )
  select s.brand_id, sum(s.locations)::bigint
  from shown s
  group by s.brand_id;
$$;

create or replace function public.org_platform_slot_usage(p_organization_id uuid)
returns table (platform text, slots bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select pl.platform,
         (
           coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
             filter (where not w.weekly), 0)
           + ceil(coalesce(sum(greatest(coalesce(array_length(p.regions, 1), 0), 1))
             filter (where w.weekly), 0)::numeric / public.weekly_prompt_divisor())
         )::bigint
  from public.prompts p
  join public.prompt_sets ps on ps.id = p.prompt_set_id
  join public.brands b on b.id = ps.brand_id
  join public.organizations o on o.id = b.organization_id
  cross join lateral (
    select p.tracking_frequency = 'weekly'
           and public.weekly_tracking_allowed(o.plan, o.weekly_tracking) as weekly
  ) w
  cross join lateral unnest(p.platforms) as pl(platform)
  where b.organization_id = p_organization_id
    and not b.is_demo
    and b.pitch_expires_at is null
    and p.is_active
    and (
      coalesce(auth.role(), '') = 'service_role'
      or exists (
        select 1 from public.profiles pf
        where pf.id = auth.uid() and pf.organization_id = p_organization_id
      )
    )
  group by pl.platform;
$$;

-- ── 4. The workspace's pitches: running now, started this month ─────────────

create or replace function public.org_pitch_usage(p_organization_id uuid)
returns table (running integer, started_this_month integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (
      select count(*)::integer
      from public.brands b
      where b.organization_id = p_organization_id
        and b.pitch_expires_at > now()
    ),
    (
      select count(*)::integer
      from public.brand_pitches bp
      where bp.organization_id = p_organization_id
        and bp.started_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    )
  where coalesce(auth.role(), '') = 'service_role'
     or exists (
       select 1 from public.profiles pf
       where pf.id = auth.uid() and pf.organization_id = p_organization_id
     );
$$;

revoke all on function public.org_pitch_usage(uuid) from public, anon;
grant execute on function public.org_pitch_usage(uuid) to authenticated, service_role;

comment on function public.org_pitch_usage(uuid) is
  'Pitch projects (00677): the workspace''s pitches running now and those started this calendar month (UTC), for its members and the server; no row for anyone else.';

-- ── 5. A pitch's prompts ────────────────────────────────────────────────────

create or replace function public.pitch_prompt_cap()
returns integer
language sql
immutable
set search_path = ''
as $$ select 25 $$;

comment on function public.pitch_prompt_cap() is
  'Active prompts a pitch project may track (00677), each in one location, once a day. Mirrored by PITCH_PROMPT_CAP in web/src/lib/pitch-projects.ts.';

create or replace function public.guard_pitch_prompts()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_brand uuid;
  v_pitch timestamptz;
  v_active integer;
begin
  if not new.is_active then
    return new;
  end if;

  select b.id, b.pitch_expires_at
    into v_brand, v_pitch
  from public.prompt_sets ps
  join public.brands b on b.id = ps.brand_id
  where ps.id = new.prompt_set_id;

  if v_pitch is null then
    return new;
  end if;

  if coalesce(array_length(new.regions, 1), 0) > 1
     or new.daily_runs > 1
     or new.tracking_frequency is distinct from 'daily'
  then
    raise exception 'pitch_prompt_rules: a pitch project''s prompts run in one location, once a day'
      using errcode = '23514';
  end if;

  -- One writer at a time per pitch, so two saves can't both take the last spot.
  perform 1 from public.brands where id = v_brand for update;

  select count(*)::integer
    into v_active
  from public.prompts p
  join public.prompt_sets ps on ps.id = p.prompt_set_id
  where ps.brand_id = v_brand
    and p.is_active
    and p.id is distinct from new.id;

  if v_active >= public.pitch_prompt_cap() then
    raise exception 'pitch_prompt_limit: a pitch project tracks at most % prompts', public.pitch_prompt_cap()
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists prompts_guard_pitch on public.prompts;
create trigger prompts_guard_pitch
  before insert or update of is_active, regions, daily_runs, tracking_frequency, prompt_set_id
  on public.prompts
  for each row execute function public.guard_pitch_prompts();

-- Bulk import (00634's import_prompts): into a pitch, its own allowance
-- counts instead of the workspace's, each row in its first location only,
-- and the rows past it wait (or stop, with 'skip') as past the plan's.
create or replace function public.import_prompts(
  p_prompt_set_id uuid,
  p_organization_id uuid,
  p_max_locations integer,
  p_rows jsonb,
  p_over_limit text default 'skip'
)
returns table (idx integer, id uuid, waiting boolean)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_used bigint;
  v_max integer := p_max_locations;
  v_brand uuid;
  v_pitch timestamptz;
  v_row jsonb;
  v_regions text[];
  v_cost integer;
  v_id uuid;
  v_over boolean := false;
begin
  if p_over_limit is null or p_over_limit not in ('skip', 'wait') then
    raise exception 'p_over_limit must be skip or wait' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('import_prompts:' || p_organization_id::text, 0));

  select b.id, b.pitch_expires_at
    into v_brand, v_pitch
  from public.prompt_sets ps
  join public.brands b on b.id = ps.brand_id
  where ps.id = p_prompt_set_id;

  if v_pitch is not null then
    -- A pitch (00677): its own active prompts against its own allowance.
    select count(*) into v_used
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = v_brand and p.is_active;
    v_max := public.pitch_prompt_cap();
  else
    select coalesce(sum(u.locations), 0) into v_used
    from public.org_prompt_location_usage(p_organization_id) u;
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_regions := array(select jsonb_array_elements_text(v_row -> 'regions'));
    if v_pitch is not null then
      v_regions := v_regions[1:1];
    end if;
    -- Same unit as org_prompt_location_usage: one per region, minimum one.
    v_cost := greatest(coalesce(array_length(v_regions, 1), 0), 1);
    v_over := v_over or (v_max <> -1 and v_used + v_cost > v_max);
    exit when v_over and p_over_limit = 'skip';

    insert into public.prompts
      (prompt_set_id, text, category, topic_id, platforms, models, regions, is_active, waiting_since,
       funnel_stage, tags)
    values (
      p_prompt_set_id,
      v_row ->> 'text',
      nullif(v_row ->> 'category', ''),
      nullif(v_row ->> 'topic_id', '')::uuid,
      array(select jsonb_array_elements_text(v_row -> 'platforms')),
      array(select jsonb_array_elements_text(v_row -> 'models')),
      v_regions,
      not v_over,
      case when v_over then now() end,
      -- The stage it was written for; none when absent or unknown (00610).
      case when v_row ->> 'funnel_stage' in ('learn', 'compare', 'choose')
        then v_row ->> 'funnel_stage' end,
      -- The row's custom tags (00634); none when absent.
      case when jsonb_typeof(v_row -> 'tags') = 'array'
        then array(select jsonb_array_elements_text(v_row -> 'tags'))
        else '{}'::text[] end
    )
    returning prompts.id into v_id;

    if not v_over then
      v_used := v_used + v_cost;
    end if;
    idx := (v_row ->> 'idx')::integer;
    id := v_id;
    waiting := v_over;
    return next;
  end loop;
end;
$$;

comment on function public.import_prompts(uuid, uuid, integer, jsonb, text) is
  'Bulk-inserts prompts [{idx, text, category, topic_id, platforms, models, regions, funnel_stage?, tags?}] in order under a per-organization advisory lock, up to p_max_locations tracked locations for the org (-1 = unlimited); into a pitch project, up to pitch_prompt_cap() of its own, each in its first location (00677). Past the limit: p_over_limit ''skip'' (default) stops there, ''wait'' saves the rest waiting for a spot (inactive, waiting_since now; 00535). funnel_stage: learn, compare or choose, else null (00610). tags: text array, else none (00634). Returns (idx, id, waiting) for each saved row. PROMPT-005.';

-- 00627's guard, with the pitch: only the server sets pitch_expires_at, and
-- an end user can't resume a pitch that has ended.
create or replace function public.guard_brand_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A role that bypasses row-level security is server-side (the service
  -- role key, migrations, psql); everything else carries an end user's JWT.
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if (tg_op = 'INSERT' and (new.sentiment_enabled is distinct from true
                            or new.staff_stopped_at is not null
                            or new.daily_tracking_at is not null
                            or new.pitch_expires_at is not null))
     or (tg_op = 'UPDATE' and (new.sentiment_enabled is distinct from old.sentiment_enabled
                               or new.staff_stopped_at is distinct from old.staff_stopped_at
                               or new.daily_tracking_at is distinct from old.daily_tracking_at
                               or new.pitch_expires_at is distinct from old.pitch_expires_at))
  then
    raise exception 'brand column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and new.is_active
     and not old.is_active
     and new.pitch_expires_at is not null
     and new.pitch_expires_at <= now()
  then
    raise exception 'pitch_ended: an ended pitch project can''t be resumed; convert it to a brand'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ── 6. The staff's log ──────────────────────────────────────────────────────
-- 00639's actions and 00661's, plus the pitch ones.
alter table public.staff_account_changes
  drop constraint if exists staff_account_changes_action_check;

alter table public.staff_account_changes
  add constraint staff_account_changes_action_check
  check (action in (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off',
    'brand_sentiment_turned_off',
    'brand_sentiment_turned_on',
    'brand_stopped',
    'brand_started',
    'account_stopped',
    'account_started',
    'plan_limit_changed',
    'automation_settings_changed',
    'daily_runs_changed',
    'sso_connected',
    'sso_changed',
    'sso_disconnected',
    'weekly_tracking_changed',
    'pitch_extended',
    'pitch_ended',
    'pitch_deleted'
  )) not valid;

alter table public.staff_account_changes
  validate constraint staff_account_changes_action_check;

notify pgrst, 'reload schema';
