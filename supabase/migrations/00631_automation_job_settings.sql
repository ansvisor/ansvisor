-- ============================================================================
-- 00631: a workspace's automatic jobs, set by Ansvisor staff
-- ============================================================================
-- Scale plan PR 6. The AI work that runs by itself for a workspace (content
-- opportunities, weekly prompt suggestions, demand analysis, the Action
-- Center's tasks, the competitor timeline, brand facts reads, page
-- opportunities) can be turned off for one workspace, or capped per calendar
-- month, from its page on the staff Accounts page. Each nightly or periodic
-- job reads the setting once per run (server/src/lib/automation-jobs.js).
--
-- 1. `organizations.automation_settings`: `{ "<job>": { "enabled": bool,
--    "monthly_cap": int | null } }`. A job with no entry is on with no cap,
--    as every workspace runs today. A constant default is added without
--    rewriting the table.
--
-- 2. `automation_job_usage`: what each job did for a workspace, in the
--    job's own unit (opportunities, runs, prompts, tasks), written by the job
--    as it works; a cap counts this month's rows. Empty at first: caps count
--    from the day this ships. Service role only.
--
-- 3. `automation_job_units(org, job, since)`: that count, for a job's check.
--
-- 4. `staff_ai_usage_by_feature(org, since)`: a workspace's metered AI calls
--    and their cost by feature, for the staff card's AI uses and Est. cost
--    columns. A call on the customer's own key counts as a use and costs us
--    nothing, as staff_account_usage (00623) counts it. Service role only.
--
-- 5. Only the server sets the column: guard_organization_server_columns
--    (00618, 00625) refuses it from an end user's JWT.
--
-- 6. The staff's log takes 'automation_settings_changed'. 'plan_limit_changed'
--    (00629, in another open change) is kept in the list so either order of
--    the two works.
--
-- Schema and functions only (CLAUDE.md rule 2): no backfill. The usage
-- table's index is created with the table, while it is empty.

-- ── 1. organizations.automation_settings ──────────────────────────────────
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS automation_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.organizations.automation_settings IS
  'Automatic jobs Ansvisor staff turned off or capped for this workspace: { job: { enabled, monthly_cap } }; a job with no entry is on with no cap. Set by Ansvisor staff only (00631).';

-- ── 2. automation_job_usage ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.automation_job_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  job text NOT NULL CHECK (job IN (
    'content_opportunities',
    'prompt_suggestions',
    'demand_analysis',
    'action_center',
    'competitor_timeline',
    'brand_facts',
    'page_opportunities'
  )),
  units integer NOT NULL CHECK (units > 0),
  used_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.automation_job_usage IS
  'What an automatic job did for a workspace, in its own unit, for its monthly cap (00631). Written by the server only.';

CREATE INDEX IF NOT EXISTS automation_job_usage_org_job_used_idx
  ON public.automation_job_usage (organization_id, job, used_at);

ALTER TABLE public.automation_job_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.automation_job_usage FROM anon, authenticated;
GRANT ALL ON TABLE public.automation_job_usage TO service_role;

-- ── 3. A job's count since a moment ───────────────────────────────────────
create or replace function public.automation_job_units(
  p_organization_id uuid,
  p_job text,
  p_since timestamptz
)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.units), 0)::bigint
  from public.automation_job_usage u
  where u.organization_id = p_organization_id
    and u.job = p_job
    and u.used_at >= p_since;
$$;

comment on function public.automation_job_units(uuid, text, timestamptz) is
  'What an automatic job counted for a workspace since p_since, for its monthly cap (00631).';

revoke all on function public.automation_job_units(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.automation_job_units(uuid, text, timestamptz) to service_role;

-- ── 4. A workspace's AI calls by feature, for staff ───────────────────────
create or replace function public.staff_ai_usage_by_feature(
  p_organization_id uuid,
  p_since timestamptz
)
returns table (feature text, uses bigint, cost_usd numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(u.feature, 'other') as feature,
    count(*)::bigint as uses,
    coalesce(sum(case when u.own_key then 0 else u.cost_usd end), 0) as cost_usd
  from public.prompt_improve_usage u
  where u.organization_id = p_organization_id
    and u.used_at >= p_since
  group by 1;
$$;

comment on function public.staff_ai_usage_by_feature(uuid, timestamptz) is
  'A workspace''s metered AI calls and what they cost us, by feature, since p_since, for the staff Accounts page (00631).';

revoke all on function public.staff_ai_usage_by_feature(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.staff_ai_usage_by_feature(uuid, timestamptz) to service_role;

-- ── 5. Guard: server-side only ────────────────────────────────────────────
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
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ── 6. The staff's log ────────────────────────────────────────────────────
ALTER TABLE public.staff_account_changes
  DROP CONSTRAINT IF EXISTS staff_account_changes_action_check;

ALTER TABLE public.staff_account_changes
  ADD CONSTRAINT staff_account_changes_action_check
  CHECK (action IN (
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
    'automation_settings_changed'
  )) NOT VALID;

ALTER TABLE public.staff_account_changes
  VALIDATE CONSTRAINT staff_account_changes_action_check;
