-- ============================================================================
-- 00826: a workspace's own AI key and model for customer simulation
-- ============================================================================
-- An Enterprise workspace may have simulations read by a model it picks, on its
-- own key (server/src/lib/simulation/reader.js). The key stays where every own
-- key is, in organization_ai_keys (00188): nothing here holds one.
--
-- 1. `simulation_readers`: whether it does, with which provider and model, and
--    the most its simulations may spend on the key a month. No row: Ansvisor's
--    model. It is not organization_ai_keys.active, which is Chat's.
-- 2. `simulation_usage` takes what a run spent on that key, apart from
--    `cost_usd`, which stays what a run cost us.
-- 3. `simulation_own_spent`: that spend since a day, runs under way included.
-- 4. A notice kind: a simulation stopped at its key or its limit.
--
-- Schema and functions only; no row is written.

set lock_timeout = '5s';

-- ── 1. The choice ───────────────────────────────────────────────────────────
create table if not exists public.simulation_readers (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  own_key boolean not null default false,
  provider text not null
    check (provider in ('anthropic', 'openai', 'google', 'azure', 'openrouter')),
  model text not null check (char_length(model) between 1 and 128),
  -- Azure's name for the model.
  deployment text check (char_length(deployment) between 1 and 64),
  monthly_usd numeric not null check (monthly_usd > 0 and monthly_usd <= 10000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

comment on table public.simulation_readers is
  'Whose AI key and which model read a workspace''s simulations (00826). Holds no key. Written by the server only.';

alter table public.simulation_readers enable row level security;
revoke all on table public.simulation_readers from anon, authenticated;
grant all on table public.simulation_readers to service_role;

-- ── 2. What a run spent on it ───────────────────────────────────────────────
alter table public.simulation_usage
  add column if not exists own_usd numeric not null default 0,
  add column if not exists own_use jsonb;

comment on column public.simulation_usage.own_usd is
  'What the run spent on the workspace''s own AI key, at the provider''s list prices (00826).';
comment on column public.simulation_usage.own_use is
  'That spend in parts: model calls and tokens, for the next run''s estimate (00826).';

-- ── 3. The month's spend ────────────────────────────────────────────────────
create or replace function public.simulation_own_spent(
  p_organization_id uuid,
  p_since timestamptz,
  p_except uuid default null
)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.own_usd), 0)
    from public.simulation_usage u
   where u.organization_id = p_organization_id
     and u.used_at >= p_since
     and u.run_id is distinct from p_except;
$$;

comment on function public.simulation_own_spent(uuid, timestamptz, uuid) is
  'What a workspace''s simulations spent on its own AI key since p_since, but for run p_except (00826).';

revoke all on function public.simulation_own_spent(uuid, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.simulation_own_spent(uuid, timestamptz, uuid) to service_role;

-- ── 4. Told ─────────────────────────────────────────────────────────────────
-- 00545's kinds, plus the new one: every row passes.
alter table public.chat_notices
  drop constraint if exists chat_notices_kind_check;

alter table public.chat_notices
  add constraint chat_notices_kind_check check (
    kind in (
      'own_key_failed',
      'own_key_limit_80',
      'own_key_limit_100',
      'agent_went_live',
      'agent_go_live_off',
      'schedule_failed',
      'schedule_paused',
      'followup_result',
      'agent_needs_you',
      'agent_plan_summary',
      'simulation_stopped'
    )
  ) not valid;

alter table public.chat_notices
  validate constraint chat_notices_kind_check;

reset lock_timeout;

notify pgrst, 'reload schema';
