-- ============================================================================
-- 00659: weekly tracking — a prompt can run once a week (#3639)
-- ============================================================================
-- Until now every tracked prompt ran every day (1 to 4 times, 00638). A
-- prompt can now run once a week instead, on a weekday of its choosing, at
-- its brand's tracking hour. A weekly prompt counts a fifth of a prompt
-- location against the plan, so the same plan covers many more prompts.
--
--   * prompts.tracking_frequency: 'daily' (every prompt today) or 'weekly'.
--   * prompts.weekly_day: the ISO weekday a weekly prompt runs on, 1 (Monday,
--     the default) to 7 (Sunday). Kept on a daily prompt too, unused.
--   * A weekly prompt runs once that day: weekly and runs a day (00638)
--     don't combine (prompts_weekly_one_run).
--   * organizations.weekly_tracking: Ansvisor staff's override, 'on' or
--     'off'; null (every workspace today) follows the plan. Only the server
--     sets it (the 00631 guard). Growth and Enterprise have weekly tracking
--     (the plan's weekly_tracking feature, web/src/config/plans.ts); agency
--     contract plans are Enterprise underneath.
--   * weekly_tracking_allowed(plan, override): whether a workspace's weekly
--     prompts are weekly. Where they are not (a plan without it, or staff
--     turned it off) a prompt marked weekly counts and runs as a daily one:
--     the setting is kept but gains nothing, so writing it straight to the
--     table can't get past the plan.
--   * weekly_prompt_divisor(): 5. The counts that limit prompts
--     (org_prompt_location_usage, prompt_usage_actual,
--     org_platform_slot_usage) add a brand's weekly locations divided by
--     it, rounded up: daily locations × runs + ceil(weekly locations / 5).
--     web/src/lib/weekly-tracking.ts and server/src/lib/weekly-tracking.js
--     hold the same value; their tests read it here.
--
-- Schema and functions only, applied in seconds: the columns have constant
-- defaults (no table rewrite) and their checks are validated apart from the
-- lock. No backfill: every prompt starts daily, so every count is unchanged.

set lock_timeout = '5s';

alter table public.prompts
  add column if not exists tracking_frequency text not null default 'daily';
alter table public.prompts
  add column if not exists weekly_day smallint not null default 1;

alter table public.prompts
  drop constraint if exists prompts_tracking_frequency_check;
alter table public.prompts
  add constraint prompts_tracking_frequency_check
  check (tracking_frequency in ('daily', 'weekly')) not valid;
alter table public.prompts
  validate constraint prompts_tracking_frequency_check;

alter table public.prompts
  drop constraint if exists prompts_weekly_day_range;
alter table public.prompts
  add constraint prompts_weekly_day_range check (weekly_day between 1 and 7) not valid;
alter table public.prompts
  validate constraint prompts_weekly_day_range;

alter table public.prompts
  drop constraint if exists prompts_weekly_one_run;
alter table public.prompts
  add constraint prompts_weekly_one_run
  check (tracking_frequency = 'daily' or daily_runs = 1) not valid;
alter table public.prompts
  validate constraint prompts_weekly_one_run;

comment on column public.prompts.tracking_frequency is
  'How often the prompt runs: ''daily'', or ''weekly'' on weekly_day (00659). A weekly prompt counts a fifth of a prompt location; where its workspace may not have weekly tracking (weekly_tracking_allowed) it runs and counts as a daily one.';
comment on column public.prompts.weekly_day is
  'The ISO weekday a weekly prompt runs on, 1 (Monday) to 7 (Sunday), at its brand''s tracking hour (00659). Unused on a daily prompt.';

-- The few weekly prompts, for the scheduler. Empty until one is set.
create index if not exists idx_prompts_weekly
  on public.prompts (prompt_set_id) include (weekly_day)
  where tracking_frequency = 'weekly';

alter table public.organizations
  add column if not exists weekly_tracking text;

alter table public.organizations
  drop constraint if exists organizations_weekly_tracking_check;
alter table public.organizations
  add constraint organizations_weekly_tracking_check
  check (weekly_tracking is null or weekly_tracking in ('on', 'off')) not valid;
alter table public.organizations
  validate constraint organizations_weekly_tracking_check;

comment on column public.organizations.weekly_tracking is
  'Ansvisor staff''s override of weekly tracking (00659): ''on'' gives it to a plan without it, ''off'' takes it away; null follows the plan (Growth and Enterprise). Only the server sets it.';

-- ─── The one value and the one rule ─────────────────────────────────────────

create or replace function public.weekly_prompt_divisor()
returns integer
language sql
immutable
set search_path = ''
as $$ select 5 $$;

comment on function public.weekly_prompt_divisor() is
  'A weekly prompt counts 1/this of a prompt location (00659). Mirrored by WEEKLY_PROMPT_DIVISOR in web/src/lib/weekly-tracking.ts and server/src/lib/weekly-tracking.js.';

create or replace function public.weekly_tracking_allowed(p_plan text, p_override text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_override
    when 'on' then true
    when 'off' then false
    else coalesce(p_plan in ('growth', 'enterprise'), false)
  end
$$;

comment on function public.weekly_tracking_allowed(text, text) is
  'Whether a workspace''s weekly prompts run weekly (00659): staff''s override (organizations.weekly_tracking) when set, else its plan (Growth and Enterprise). Mirrored by weeklyTrackingAllowed in web/src/lib/weekly-tracking.ts.';

-- ─── The prompt-location quota: 00638's, weekly prompts at a fifth ──────────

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

-- ─── The usage counters (00139): weekly prompts at a fifth ──────────────────

create or replace function public.prompt_usage_actual(p_brand_ids uuid[] default null)
returns table (
  brand_id uuid,
  organization_id uuid,
  active_prompts integer,
  paused_prompts integer,
  active_locations integer
)
language sql
stable
set search_path = public
as $$
  select
    b.id,
    b.organization_id,
    count(p.id) filter (where p.is_active)::integer,
    count(p.id) filter (where not p.is_active)::integer,
    (
      coalesce(
        sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
          filter (where p.is_active and not w.weekly),
        0
      )
      + ceil(
        coalesce(
          sum(greatest(coalesce(array_length(p.regions, 1), 0), 1))
            filter (where p.is_active and w.weekly),
          0
        )::numeric / public.weekly_prompt_divisor()
      )
    )::integer
  from public.brands b
  left join public.organizations o on o.id = b.organization_id
  left join public.prompt_sets ps on ps.brand_id = b.id
  left join public.prompts p on p.prompt_set_id = ps.id
  cross join lateral (
    select coalesce(
             p.tracking_frequency = 'weekly'
             and public.weekly_tracking_allowed(o.plan, o.weekly_tracking),
             false
           ) as weekly
  ) w
  where p_brand_ids is null or b.id = any(p_brand_ids)
  group by b.id, b.organization_id;
$$;

-- ─── Tracking slots per platform (00564): weekly prompts at a fifth ─────────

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

-- ─── The account's override: set by Ansvisor staff only ──────────────────────

-- 00638's guard, with the new column: only the server sets it.
create or replace function public.guard_organization_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.plan is distinct from 'free'
       or new.plan_overrides is not null
       or new.subscription_status is distinct from 'incomplete'
       or new.subscription_ends_at is not null
       or new.stripe_customer_id is not null
       or new.stripe_subscription_id is not null
       or new.anthropic_api_key_encrypted is not null
       or new.anthropic_api_key_last4 is not null
       or new.anthropic_api_key_set_at is not null
       or new.anthropic_api_key_set_by is not null
       or new.legacy_key_grandfathered is distinct from false
       or new.legacy_key_until is not null
       or new.agency_plans is distinct from false
       or new.contract_plan is not null
       or new.staff_stopped_at is not null
       or new.staff_stopped_status is not null
       or new.automation_settings is distinct from '{}'::jsonb
       or new.max_daily_runs is distinct from 1
       or new.weekly_tracking is not null
    then
      raise exception 'organization column is managed server-side and cannot be set from the client'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.plan is distinct from old.plan
     or new.plan_overrides is distinct from old.plan_overrides
     or new.subscription_status is distinct from old.subscription_status
     or new.subscription_ends_at is distinct from old.subscription_ends_at
     or new.stripe_customer_id is distinct from old.stripe_customer_id
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id
     or new.anthropic_api_key_encrypted is distinct from old.anthropic_api_key_encrypted
     or new.anthropic_api_key_last4 is distinct from old.anthropic_api_key_last4
     or new.anthropic_api_key_set_at is distinct from old.anthropic_api_key_set_at
     or new.anthropic_api_key_set_by is distinct from old.anthropic_api_key_set_by
     or new.legacy_key_grandfathered is distinct from old.legacy_key_grandfathered
     or new.legacy_key_until is distinct from old.legacy_key_until
     or new.agency_plans is distinct from old.agency_plans
     or new.contract_plan is distinct from old.contract_plan
     or new.staff_stopped_at is distinct from old.staff_stopped_at
     or new.staff_stopped_status is distinct from old.staff_stopped_status
     or new.automation_settings is distinct from old.automation_settings
     or new.max_daily_runs is distinct from old.max_daily_runs
     or new.weekly_tracking is distinct from old.weekly_tracking
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';
