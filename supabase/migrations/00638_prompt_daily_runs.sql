-- ============================================================================
-- 00638: a prompt can be asked up to four times a day (runs per day)
-- ============================================================================
-- Until now a cloud plan asked each prompt once a day on each engine and
-- location (one answer a day, 00609 and server/src/lib/answered-today.js).
-- Some customers want a steadier reading of answers that change from run to
-- run, so a prompt can now run 1 to 4 times a day. It is off unless Ansvisor
-- staff turn it on for an account (organizations.max_daily_runs, staff
-- Accounts page), and each extra run counts against the plan like one more
-- prompt location: a prompt run three times a day in two locations counts 6.
--
--   * prompts.daily_runs: 1 to 4, default 1. Every prompt has 1 today.
--   * organizations.max_daily_runs: what staff allow the account, 1 to 4,
--     default 1 (off); only the server sets it (the 00631 guard), and a
--     prompt can't go above it (guard_prompt_daily_runs).
--   * The counts that limit prompts (org_prompt_location_usage,
--     prompt_usage_actual behind the usage counters, org_platform_slot_usage
--     behind the per-platform tracking slots) multiply each prompt's
--     locations by its runs.
--   * prompt_results_superseded keeps the latest `daily_runs` answers of a
--     UTC day for each prompt, engine, model and location instead of the
--     latest one, so Visibility counts every run of the day: its rates are
--     the day's average. A prompt on one run a day is counted as before.
--
-- Schema and functions only, applied in seconds: the column has a constant
-- default (no table rewrite), its check is validated apart from the lock,
-- and the partial index is empty (no prompt has more than one run yet). No
-- backfill: every count is unchanged until staff allow an account more runs.

set lock_timeout = '5s';

alter table public.prompts
  add column if not exists daily_runs smallint not null default 1;

alter table public.prompts
  drop constraint if exists prompts_daily_runs_range;
alter table public.prompts
  add constraint prompts_daily_runs_range check (daily_runs between 1 and 4) not valid;
alter table public.prompts
  validate constraint prompts_daily_runs_range;

comment on column public.prompts.daily_runs is
  'How many times a day the prompt is asked on each engine and location, 1 to 4 (00638). More than 1 only where staff allowed the account more runs (organizations.max_daily_runs); each run counts as a prompt location.';

-- The few prompts on more than one run, for prompt_results_superseded.
create index if not exists idx_prompts_daily_runs_multi
  on public.prompts (id) include (daily_runs)
  where daily_runs > 1;

-- ─── The prompt-location quota: 00380's, times each prompt's runs ───────────

create or replace function public.org_prompt_location_usage(p_organization_id uuid)
returns table (brand_id uuid, locations bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with per_brand as (
    select b.id,
           sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)::bigint
             as locations
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.brands b on b.id = ps.brand_id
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

-- ─── The usage counters (00139): active locations times runs ────────────────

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
    coalesce(
      sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)
        filter (where p.is_active),
      0
    )::integer
  from public.brands b
  left join public.prompt_sets ps on ps.brand_id = b.id
  left join public.prompts p on p.prompt_set_id = ps.id
  where p_brand_ids is null or b.id = any(p_brand_ids)
  group by b.id, b.organization_id;
$$;

-- ─── Tracking slots per platform (00564): locations times runs ──────────────

create or replace function public.org_platform_slot_usage(p_organization_id uuid)
returns table (platform text, slots bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select pl.platform,
         sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs)::bigint
  from public.prompts p
  join public.prompt_sets ps on ps.id = p.prompt_set_id
  join public.brands b on b.id = ps.brand_id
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

-- ─── Visibility: the latest `daily_runs` answers of a day count (00609) ─────

create or replace function public.prompt_results_superseded(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date
)
returns uuid[]
language sql
stable
set search_path to 'public'
as $$
  select coalesce(array_agg(s.id), '{}')
  from (
    select pr.id,
           row_number() over (
             partition by pr.prompt_id, pr.platform, pr.model_used, pr.region,
                          (pr.created_at at time zone 'utc')::date
             order by pr.created_at desc, pr.id desc) as later,
           coalesce(m.daily_runs, 1) as runs
    from public.prompt_results pr
    left join public.prompts m
      on m.id = pr.prompt_id and m.daily_runs > 1
    where pr.brand_id = p_brand_id
      and pr.prompt_id is not null
      and pr.created_at >= p_day_from::timestamp at time zone 'utc'
      and pr.created_at < (p_day_to + 1)::timestamp at time zone 'utc'
  ) s
  where s.later > s.runs;
$$;

comment on function public.prompt_results_superseded(uuid, date, date) is
  'One answer a day per run (00609, 00638): the ids of the brand''s answers between two UTC days beyond the latest `prompts.daily_runs` (1 for most prompts) to the same prompt on the same engine, model and location that day. Visibility counts and lists only the others. Security invoker: a signed-in caller sees only their organization''s answers.';


-- ─── The account's allowance: set by Ansvisor staff only ─────────────────────

alter table public.organizations
  add column if not exists max_daily_runs smallint not null default 1;

alter table public.organizations
  drop constraint if exists organizations_max_daily_runs_range;
alter table public.organizations
  add constraint organizations_max_daily_runs_range check (max_daily_runs between 1 and 4) not valid;
alter table public.organizations
  validate constraint organizations_max_daily_runs_range;

comment on column public.organizations.max_daily_runs is
  'The most runs a day a prompt of this workspace may have, 1 to 4 (00638). 1 (off) unless Ansvisor staff raised it for a Growth or Enterprise account that asked, on the staff Accounts page.';

-- 00631's guard, with the new column: only the server sets it.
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
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- A prompt never runs more often than its workspace allows. Prompts are
-- written by their members (row policies), so the check is here too, not
-- only in the app. Cheap: it reads the workspace only for a prompt on more
-- than one run.
create or replace function public.guard_prompt_daily_runs()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_max smallint;
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;
  select o.max_daily_runs into v_max
  from public.prompt_sets ps
  join public.brands b on b.id = ps.brand_id
  join public.organizations o on o.id = b.organization_id
  where ps.id = new.prompt_set_id;
  if new.daily_runs > coalesce(v_max, 1) then
    raise exception 'daily_runs % is over this workspace''s allowance of %',
      new.daily_runs, coalesce(v_max, 1)
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prompts_guard_daily_runs on public.prompts;
create trigger trg_prompts_guard_daily_runs
  before insert or update of daily_runs, prompt_set_id on public.prompts
  for each row
  when (new.daily_runs > 1)
  execute function public.guard_prompt_daily_runs();

-- ─── The staff's log (00631's list, with this change) ────────────────────────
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
    'daily_runs_changed'
  )) not valid;

alter table public.staff_account_changes
  validate constraint staff_account_changes_action_check;

notify pgrst, 'reload schema';
