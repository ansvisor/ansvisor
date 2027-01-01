-- ============================================================================
-- 00836: customer simulation's AI agents
-- ============================================================================
-- Beside its invented customers, a brand may try how an AI agent does a task:
-- "find waterproof winter boots and order them". Each task is researched once,
-- with real search results and pages; fixed rules on the server then make 100
-- tries from what was found. A model only words a task and notes what a page
-- says: no model chooses.
--
-- 1. `simulation_agent_settings`: the ready-made behaviours a brand has on.
--    No row: the ones on from the start.
--    `simulation_agent_behaviours`: the brand's own ones.
-- 2. `simulation_agent_tasks`: a tracked prompt worded as a task, once per
--    language. Worded again only when the prompt's own text changed.
-- 3. `simulation_agent_runs`: one per start, apart from simulation_runs, so
--    that neither side's latest run is taken for the other's.
--    `simulation_agent_results`: each task of a run with all its tries are
--    worked out from, so an old result and a what-if need no new research.
-- 4. `simulation_agent_pages`: what a page said on a day, shared by the
--    brand's tasks. The page's text isn't kept.
-- 5. `simulation_usage` also counts a run's tasks without a result: they take
--    nothing from the allowance, and the API caps them a day.
-- 6. `simulation_prompts_used` (00823) and `brand_work_running` (00835) as they
--    were, with agent runs too: both sides share one allowance.
--
-- A task is one of two kinds: 'choose' ends in a company chosen, 'inform' in
-- the sources an answer rests on and the names in it.
--
-- Read and written by the servers alone. Behind SIMULATION_AGENTS_ENABLED
-- (off). Schema and functions only: new, empty tables and a column with a
-- constant default, applied in seconds.

set lock_timeout = '5s';

-- ── 1. Behaviours ───────────────────────────────────────────────────────────
create table if not exists public.simulation_agent_settings (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  -- Ready-made ones by their key, and own ones by their id.
  choose_behaviours text[] not null default '{}'::text[],
  inform_behaviours text[] not null default '{}'::text[],
  updated_at timestamptz not null default now()
);

create table if not exists public.simulation_agent_behaviours (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- What it looks at, the most important first.
  priorities text[] not null check (cardinality(priorities) between 1 and 3),
  -- Takes the first that fits, compares all, or drops what it can't verify.
  decides text not null check (decides in ('first', 'compare', 'strict')),
  -- A wish in the person's own words.
  wish text check (char_length(wish) between 1 and 200),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists simulation_agent_behaviours_brand_idx
  on public.simulation_agent_behaviours (brand_id);

-- ── 2. Prompts as tasks ─────────────────────────────────────────────────────
create table if not exists public.simulation_agent_tasks (
  prompt_id uuid not null references public.prompts(id) on delete cascade,
  language text not null check (char_length(language) between 2 and 20),
  brand_id uuid not null references public.brands(id) on delete cascade,
  -- The prompt's text it was worded from, as a hash.
  prompt_hash text not null,
  kind text not null check (kind in ('choose', 'inform')),
  task text not null check (char_length(task) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (prompt_id, language)
);

create index if not exists simulation_agent_tasks_brand_idx
  on public.simulation_agent_tasks (brand_id);

-- ── 3. Runs and their results ───────────────────────────────────────────────
create table if not exists public.simulation_agent_runs (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'failed')),
  -- The set-up as it was: { tasks, behaviours }.
  setup jsonb not null default '{}'::jsonb check (jsonb_typeof(setup) = 'object'),
  -- The version of the rules its tries are made with.
  rules_version integer not null,
  tasks_total integer not null default 0,
  tasks_done integer not null default 0,
  -- A short code of why it failed, never a provider's words.
  error text check (char_length(error) <= 100),
  requested_by uuid references public.profiles(id) on delete set null,
  -- The last sign of life of a run under way, as in 00814.
  beat_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists simulation_agent_runs_brand_idx
  on public.simulation_agent_runs (brand_id, created_at desc);
-- A brand has one run under way at most, however often Start is pressed.
create unique index if not exists simulation_agent_runs_one_live
  on public.simulation_agent_runs (brand_id)
  where status in ('waiting', 'running');

create table if not exists public.simulation_agent_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.simulation_agent_runs(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  -- Its place in the run's set-up.
  position integer not null check (position >= 0),
  -- Null for a task written by hand, or once the prompt is deleted.
  prompt_id uuid references public.prompts(id) on delete set null,
  kind text not null check (kind in ('choose', 'inform')),
  -- The task as it was: its words, how far it goes, its conditions, country.
  task jsonb not null check (jsonb_typeof(task) = 'object'),
  -- False: nothing to try was found. `reason` is a short code of why.
  found boolean not null,
  reason text check (char_length(reason) <= 100),
  -- What the tries are made from: the searches, and what each page said.
  research jsonb not null default '{}'::jsonb check (jsonb_typeof(research) = 'object'),
  -- The sums of its tries, for lists. The tries themselves are made again.
  outcome jsonb not null default '{}'::jsonb check (jsonb_typeof(outcome) = 'object'),
  seed bigint not null,
  created_at timestamptz not null default now(),
  check (found or reason is not null)
);

create unique index if not exists simulation_agent_results_key
  on public.simulation_agent_results (run_id, position);
create index if not exists simulation_agent_results_brand_idx
  on public.simulation_agent_results (brand_id, created_at desc);
create index if not exists simulation_agent_results_prompt_idx
  on public.simulation_agent_results (prompt_id);

-- ── 4. Pages ────────────────────────────────────────────────────────────────
create table if not exists public.simulation_agent_pages (
  -- A hash of the brand and the address: an address can be too long for a key.
  page_key text not null,
  day date not null,
  brand_id uuid not null references public.brands(id) on delete cascade,
  url text not null,
  -- What kind of page it is: one that offers the thing, a list, a guide and
  -- so on. Kept for every page read.
  kind text not null check (char_length(kind) between 1 and 40),
  -- What any task may ask: company, price, delivery, returns, rating.
  facts jsonb not null default '{}'::jsonb check (jsonb_typeof(facts) = 'object'),
  -- What one task asked, by a hash of the question.
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  read_at timestamptz not null default now(),
  primary key (page_key, day)
);

create index if not exists simulation_agent_pages_brand_idx
  on public.simulation_agent_pages (brand_id, day);

-- ── Who reads and writes ────────────────────────────────────────────────────
alter table public.simulation_agent_settings enable row level security;
alter table public.simulation_agent_behaviours enable row level security;
alter table public.simulation_agent_tasks enable row level security;
alter table public.simulation_agent_runs enable row level security;
alter table public.simulation_agent_results enable row level security;
alter table public.simulation_agent_pages enable row level security;

revoke all on table public.simulation_agent_settings, public.simulation_agent_behaviours,
  public.simulation_agent_tasks, public.simulation_agent_runs, public.simulation_agent_results,
  public.simulation_agent_pages
  from public, anon, authenticated;
grant select, insert, update, delete on table public.simulation_agent_settings,
  public.simulation_agent_behaviours, public.simulation_agent_tasks,
  public.simulation_agent_runs, public.simulation_agent_results, public.simulation_agent_pages
  to service_role;

create or replace trigger simulation_agent_settings_updated_at
  before update on public.simulation_agent_settings
  for each row execute function public.handle_updated_at();
create or replace trigger simulation_agent_behaviours_updated_at
  before update on public.simulation_agent_behaviours
  for each row execute function public.handle_updated_at();

comment on table public.simulation_agent_settings is
  'The AI agent behaviours a brand has on (00836). For the servers only.';
comment on table public.simulation_agent_behaviours is
  'A brand''s own AI agent behaviours (00836). For the servers only.';
comment on table public.simulation_agent_tasks is
  'Tracked prompts worded as tasks for an AI agent (00836). For the servers only.';
comment on table public.simulation_agent_runs is
  'Runs of customer simulation''s AI agents (00836). For the servers only.';
comment on table public.simulation_agent_results is
  'What each task of an AI agent run found, and the sums of its tries (00836). For the servers only.';
comment on table public.simulation_agent_pages is
  'What a page said on a day, shared by a brand''s AI agent tasks (00836). For the servers only.';

-- ── 5. Tasks without a result ───────────────────────────────────────────────
alter table public.simulation_usage
  add column if not exists without_result integer not null default 0;

comment on column public.simulation_usage.without_result is
  'An AI agent run''s tasks that gave no result (00836): not in `prompts`, and capped a day by the API.';

-- ── 6. Agent runs count, and keep a brand busy ──────────────────────────────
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
    left join public.simulation_agent_runs a on a.id = u.run_id
   where u.organization_id = p_organization_id
     and u.used_at >= p_since
     and (
       u.settled_at is not null
       or r.status = 'done'
       or (r.status in ('waiting', 'running') and r.beat_at > now() - interval '10 minutes')
       or a.status = 'done'
       or (a.status in ('waiting', 'running') and a.beat_at > now() - interval '10 minutes')
       -- Held, its run about to be made.
       or (r.id is null and a.id is null and u.used_at > now() - interval '1 minute')
     );
$$;

comment on function public.simulation_prompts_used(uuid, timestamptz) is
  'Prompts and AI agent tasks a workspace simulated since p_since, those of runs under way included, and what they cost us (00823, 00836).';

revoke all on function public.simulation_prompts_used(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.simulation_prompts_used(uuid, timestamptz) to service_role;

create or replace function public.brand_work_running(p_brand_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.tracking_runs r
      where r.brand_id = p_brand_id and r.completed_at is null
        and r.started_at > now() - interval '3 hours'
    ) or exists (
      select 1 from public.cloro_pending_tasks c
      where c.brand_id = p_brand_id and c.submitted_at > now() - interval '3 hours'
    ) then 'tracking'
    when exists (
      select 1 from public.jobs j
      where j.brand_id = p_brand_id and j.status in ('waiting', 'active')
        and j.created_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.keyword_imports k
      where k.brand_id = p_brand_id and k.status in ('uploading', 'grouping', 'writing')
        and k.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.prompt_fills f
      where f.brand_id = p_brand_id and f.status = 'writing'
        and f.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.content_draft_queue q
      where q.brand_id = p_brand_id and q.status in ('preparing', 'waiting', 'writing')
        and q.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.chat_agent_runs a
      where a.brand_id = p_brand_id and a.status in ('queued', 'running')
        and a.queued_at > now() - interval '1 day'
    ) then 'jobs'
    when exists (
      select 1 from public.simulation_runs s
      where s.brand_id = p_brand_id and s.status in ('waiting', 'running')
        and s.beat_at > now() - interval '10 minutes'
    ) then 'simulation'
    when exists (
      select 1 from public.simulation_agent_runs g
      where g.brand_id = p_brand_id and g.status in ('waiting', 'running')
        and g.beat_at > now() - interval '10 minutes'
    ) then 'simulation'
  end;
$$;

revoke all on function public.brand_work_running(uuid) from public, anon, authenticated;
grant execute on function public.brand_work_running(uuid) to service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
