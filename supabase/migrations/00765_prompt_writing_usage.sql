-- ============================================================================
-- 00765: prompts AI writes for a workspace, counted by the month
-- ============================================================================
-- Prompts a person has written by topic, from their keywords and with Find
-- New Prompts count against a monthly allowance per plan
-- (server/src/lib/prompt-writing.js). Prompts typed in, imported from a file
-- or suggested automatically don't.
--
-- 1. `organizations.prompt_writing`: what Ansvisor staff set for one
--    workspace: { "enabled": bool, "monthly": int, "extra": { "prompts":
--    int, "until": timestamptz } }. Empty: the plan's allowance.
-- 2. `prompt_writing_usage`: a row per ask, held at what it may write
--    (`settled_at` null), then set to what it wrote and what that cost us.
--    A hold an hour old is a server that stopped: it counts no more.
-- 3. `hold_prompt_writing`: the count and the hold in one step, one ask of a
--    workspace at a time, so two at once can't pass the allowance together.
-- 4. `prompt_writing_by_source`: a workspace's sums, for its count and the
--    staff page.
-- 5. Only the server sets the column, and the staff's log takes its action.
--
-- Schema and functions only: no backfill, the count starts empty. A constant
-- default is added without rewriting the table.

set lock_timeout = '3s';

-- ── 1. The staff's settings ─────────────────────────────────────────────────
alter table public.organizations
  add column if not exists prompt_writing jsonb not null default '{}'::jsonb;

comment on column public.organizations.prompt_writing is
  'The workspace''s own monthly allowance of prompts AI writes, extra for a month, and whether writing is off: { enabled, monthly, extra: { prompts, until } }. Set by Ansvisor staff only (00765).';

-- ── 2. What was written ─────────────────────────────────────────────────────
create table if not exists public.prompt_writing_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  source text not null check (source in ('topics', 'keywords', 'find')),
  prompts integer not null check (prompts >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0),
  used_at timestamptz not null default now(),
  settled_at timestamptz
);

comment on table public.prompt_writing_usage is
  'Prompts AI wrote for a workspace when a person asked, per ask (00765). Written by the server only.';

create index if not exists prompt_writing_usage_org_used_idx
  on public.prompt_writing_usage (organization_id, used_at);
create index if not exists prompt_writing_usage_brand_idx
  on public.prompt_writing_usage (brand_id);

alter table public.prompt_writing_usage enable row level security;
revoke all on table public.prompt_writing_usage from anon, authenticated;
grant all on table public.prompt_writing_usage to service_role;

-- ── 3. Count and hold ───────────────────────────────────────────────────────
create or replace function public.hold_prompt_writing(
  p_organization_id uuid,
  p_brand_id uuid,
  p_source text,
  p_prompts integer,
  p_limit integer,
  p_since timestamptz
)
returns table (hold_id uuid, granted integer, used bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
  v_granted integer;
  v_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('prompt_writing:' || p_organization_id::text, 0)
  );
  select coalesce(sum(u.prompts), 0)
    into v_used
    from public.prompt_writing_usage u
   where u.organization_id = p_organization_id
     and u.used_at >= p_since
     and (u.settled_at is not null or u.used_at > now() - interval '1 hour');
  v_granted := least(p_prompts::bigint, greatest(p_limit - v_used, 0))::integer;
  if v_granted > 0 then
    insert into public.prompt_writing_usage (organization_id, brand_id, source, prompts)
    values (p_organization_id, p_brand_id, p_source, v_granted)
    returning id into v_id;
  end if;
  return query select v_id, greatest(v_granted, 0), v_used;
end;
$$;

comment on function public.hold_prompt_writing(uuid, uuid, text, integer, integer, timestamptz) is
  'Holds up to p_prompts of a workspace''s monthly allowance, as many as p_limit leaves; no row without any (00765).';

revoke all on function public.hold_prompt_writing(uuid, uuid, text, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.hold_prompt_writing(uuid, uuid, text, integer, integer, timestamptz)
  to service_role;

-- ── 4. Sums by source ───────────────────────────────────────────────────────
create or replace function public.prompt_writing_by_source(
  p_organization_id uuid,
  p_since timestamptz
)
returns table (source text, prompts bigint, cost_usd numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select u.source, sum(u.prompts)::bigint, sum(u.cost_usd)
    from public.prompt_writing_usage u
   where u.organization_id = p_organization_id
     and u.used_at >= p_since
     and (u.settled_at is not null or u.used_at > now() - interval '1 hour')
   group by u.source;
$$;

comment on function public.prompt_writing_by_source(uuid, timestamptz) is
  'Prompts AI wrote for a workspace and what they cost us, by source, since p_since (00765).';

revoke all on function public.prompt_writing_by_source(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.prompt_writing_by_source(uuid, timestamptz) to service_role;

-- ── 5. Set by the server only, and logged ───────────────────────────────────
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
       or new.prompt_writing is distinct from '{}'::jsonb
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
     or new.prompt_writing is distinct from old.prompt_writing
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- 00677's actions, plus the new one: every row passes, so the check isn't run
-- over the table under its lock.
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
    'pitch_deleted',
    'prompt_writing_changed'
  )) not valid;

reset lock_timeout;

notify pgrst, 'reload schema';
