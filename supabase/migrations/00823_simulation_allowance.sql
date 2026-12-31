-- ============================================================================
-- 00823: the prompts a workspace may simulate a month
-- ============================================================================
-- Customer simulation counts prompts against a monthly allowance of its own,
-- not the plan's AI budget (server/src/lib/simulation/allowance.js). A prompt
-- simulated once is one, on however many platforms; its workspace's brands
-- share the allowance. A prompt that gave no result isn't counted.
--
-- 1. `simulation_allowances`: the number Ansvisor staff set for a workspace.
--    No row: its plan's.
-- 2. `simulation_usage`: a row per run, held at its prompts when it starts
--    (`settled_at` null), then set to those that gave a result and to what
--    its model calls cost us. It outlives its brand, so deleting one gives
--    nothing back.
-- 3. `simulation_prompts_used`: a workspace's sums since a day. A hold counts
--    while its run is under way, and no more once that failed or its server
--    stopped.
-- 4. `hold_simulation_prompts`: the count and the hold in one step, one start
--    of a workspace at a time, so two brands at once can't pass it together.
-- 5. The staff's log takes its action.
-- 6. `prompt_improve_usage` takes no 'simulation' any more (00814): nothing is
--    held there for it, and nothing was while it is off.
--
-- Schema and functions only: the count starts empty.

set lock_timeout = '3s';

-- ── 1. The staff's number ───────────────────────────────────────────────────
create table if not exists public.simulation_allowances (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  monthly_prompts integer not null check (monthly_prompts between 0 and 1000000),
  updated_at timestamptz not null default now()
);

comment on table public.simulation_allowances is
  'Prompts a workspace may simulate a month, where Ansvisor staff set its own number (00823). Written by the server only.';

alter table public.simulation_allowances enable row level security;
revoke all on table public.simulation_allowances from anon, authenticated;
grant all on table public.simulation_allowances to service_role;

-- ── 2. What was simulated ───────────────────────────────────────────────────
create table if not exists public.simulation_usage (
  -- The run's id, held before the run is made.
  run_id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  prompts integer not null check (prompts >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0),
  used_at timestamptz not null default now(),
  settled_at timestamptz
);

comment on table public.simulation_usage is
  'Prompts a workspace simulated, per run (00823). Written by the server only.';

create index if not exists simulation_usage_org_used_idx
  on public.simulation_usage (organization_id, used_at);
create index if not exists simulation_usage_brand_idx
  on public.simulation_usage (brand_id);

alter table public.simulation_usage enable row level security;
revoke all on table public.simulation_usage from anon, authenticated;
grant all on table public.simulation_usage to service_role;

-- ── 3. The sums ─────────────────────────────────────────────────────────────
create or replace function public.simulation_prompts_used(
  p_organization_id uuid,
  p_since timestamptz
)
returns table (prompts bigint, cost_usd numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.prompts), 0)::bigint, coalesce(sum(u.cost_usd), 0)
    from public.simulation_usage u
    left join public.simulation_runs r on r.id = u.run_id
   where u.organization_id = p_organization_id
     and u.used_at >= p_since
     and (
       u.settled_at is not null
       or r.status = 'done'
       or (r.status in ('waiting', 'running') and r.beat_at > now() - interval '10 minutes')
       -- Held, its run about to be made.
       or (r.id is null and u.used_at > now() - interval '1 minute')
     );
$$;

comment on function public.simulation_prompts_used(uuid, timestamptz) is
  'Prompts a workspace simulated since p_since, those of runs under way included, and what they cost us (00823).';

revoke all on function public.simulation_prompts_used(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.simulation_prompts_used(uuid, timestamptz) to service_role;

-- ── 4. Count and hold ───────────────────────────────────────────────────────
create or replace function public.hold_simulation_prompts(
  p_organization_id uuid,
  p_brand_id uuid,
  p_run_id uuid,
  p_prompts integer,
  p_limit integer,
  p_since timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('simulation:' || p_organization_id::text, 0)
  );
  select u.prompts into v_used
    from public.simulation_prompts_used(p_organization_id, p_since) u;
  if v_used + p_prompts > p_limit then
    return false;
  end if;
  insert into public.simulation_usage (run_id, organization_id, brand_id, prompts)
  values (p_run_id, p_organization_id, p_brand_id, p_prompts);
  return true;
end;
$$;

comment on function public.hold_simulation_prompts(uuid, uuid, uuid, integer, integer, timestamptz) is
  'Holds a run''s prompts on its workspace''s monthly allowance; false, and nothing held, when p_limit leaves too few (00823).';

revoke all on function public.hold_simulation_prompts(uuid, uuid, uuid, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.hold_simulation_prompts(uuid, uuid, uuid, integer, integer, timestamptz)
  to service_role;

-- ── 5. Logged ───────────────────────────────────────────────────────────────
-- 00765's actions, plus the new one: every row passes, so the check isn't run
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
    'prompt_writing_changed',
    'simulation_allowance_changed'
  )) not valid;

-- ── 6. Off the AI budget ────────────────────────────────────────────────────
alter table public.prompt_improve_usage
  drop constraint if exists prompt_improve_usage_feature_check,
  add constraint prompt_improve_usage_feature_check
    check (
      feature is null
      or feature in (
        'improve', 'content', 'action_center', 'quality', 'chat', 'agent', 'schedule', 'image',
        'ads', 'keyword_import'
      )
    ) not valid;

reset lock_timeout;

notify pgrst, 'reload schema';
