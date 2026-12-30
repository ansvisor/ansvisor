-- ============================================================================
-- 00813: Customer simulation
-- ============================================================================
-- Invented customers read the real AI answers to a brand's tracked prompts,
-- and fixed rules in the web app decide whom each one picks. A model only
-- reads what an answer says of each brand; that reading is stored here once,
-- so results and what-ifs are worked out from it and cost nothing more.
--
--   * simulation_settings: a brand's set-up. No row: never set up.
--   * simulation_prompts: the prompts it runs for. Only these are read.
--   * simulation_audiences: what customers care about (needs) and who they are
--     (personas), for the brand (no topic) or for one of its topics. Needs are
--     the brand's own, in any industry; personas are invented, never people.
--   * simulation_readings: what one answer says of each brand. An answer that
--     says the same as one already read takes over its reading.
--   * simulation_runs: one per refresh, with the audiences as they were then,
--     so an old week's result and report stay as they were.
--
-- The people who may see the brand read them; only the API writes them. Behind
-- SIMULATION_ENABLED (off). Schema only: new, empty tables, applied in seconds.

set lock_timeout = '5s';

create table if not exists public.simulation_settings (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  platforms text[] not null default '{}'::text[],
  customers integer not null default 100 check (customers in (10, 100, 1000)),
  -- Prompts added later to a chosen prompt's topic join too.
  follow_topics boolean not null default false,
  -- When the weekly refresh is due; null while it is off.
  next_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists simulation_settings_due_idx
  on public.simulation_settings (next_run_at)
  where next_run_at is not null;

create table if not exists public.simulation_prompts (
  prompt_id uuid primary key references public.prompts(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists simulation_prompts_brand_idx
  on public.simulation_prompts (brand_id);

create table if not exists public.simulation_audiences (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  -- Null: the brand's own, for every topic without one of its own.
  topic_id uuid references public.topics(id) on delete cascade,
  -- [{ id, label, kind? }]
  needs jsonb not null default '[]'::jsonb check (jsonb_typeof(needs) = 'array'),
  -- [{ id, name, description, share, priorities, budget, mustHave, readDepth, aiTrust, threshold }]
  personas jsonb not null default '[]'::jsonb check (jsonb_typeof(personas) = 'array'),
  -- A person changed it: it is never written over.
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One for the brand and one for each topic.
create unique index if not exists simulation_audiences_brand_key
  on public.simulation_audiences (brand_id)
  where topic_id is null;
create unique index if not exists simulation_audiences_topic_key
  on public.simulation_audiences (topic_id)
  where topic_id is not null;
create index if not exists simulation_audiences_brand_idx
  on public.simulation_audiences (brand_id);

create table if not exists public.simulation_readings (
  -- The answer read: once at most.
  result_id uuid primary key references public.prompt_results(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  prompt_id uuid not null references public.prompts(id) on delete cascade,
  platform text not null,
  answered_at timestamptz not null,
  -- [{ id, own, tell, from, link, price, facts }], as the engine reads them.
  brands jsonb not null check (jsonb_typeof(brands) = 'array'),
  -- What the answer says and the needs it was read for, as a hash: the same
  -- one means the same reading.
  fingerprint text not null,
  -- True: taken over from an earlier answer, with no model call.
  reused boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists simulation_readings_prompt_idx
  on public.simulation_readings (prompt_id, platform, answered_at desc);
create index if not exists simulation_readings_brand_idx
  on public.simulation_readings (brand_id, answered_at desc);

create table if not exists public.simulation_runs (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'failed')),
  -- The days of answers it read, both included.
  from_day date not null,
  to_day date not null,
  -- The set-up as it was: { platforms, customers, prompts, audiences }.
  setup jsonb not null default '{}'::jsonb check (jsonb_typeof(setup) = 'object'),
  -- The version of the rules its result is worked out with.
  engine_version integer not null,
  answers_read integer not null default 0,
  answers_reused integer not null default 0,
  -- A short code of why it failed, never a provider's words.
  error text check (error is null or char_length(error) <= 100),
  requested_by uuid references public.profiles(id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  check (from_day <= to_day)
);

create index if not exists simulation_runs_brand_idx
  on public.simulation_runs (brand_id, created_at desc);
-- A brand has one run under way at most, however often Start is pressed.
create unique index if not exists simulation_runs_one_live
  on public.simulation_runs (brand_id)
  where status in ('waiting', 'running');

create or replace trigger simulation_settings_updated_at
  before update on public.simulation_settings
  for each row execute function public.handle_updated_at();
create or replace trigger simulation_audiences_updated_at
  before update on public.simulation_audiences
  for each row execute function public.handle_updated_at();

-- ─── Who reads and writes ───────────────────────────────────────────────────

alter table public.simulation_settings enable row level security;
alter table public.simulation_prompts enable row level security;
alter table public.simulation_audiences enable row level security;
alter table public.simulation_readings enable row level security;
alter table public.simulation_runs enable row level security;

revoke all on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs
  from public, anon, authenticated;
grant select on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs
  to authenticated;
grant all on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs
  to service_role;

drop policy if exists "simulation_settings: brand select" on public.simulation_settings;
create policy "simulation_settings: brand select" on public.simulation_settings
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "simulation_prompts: brand select" on public.simulation_prompts;
create policy "simulation_prompts: brand select" on public.simulation_prompts
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "simulation_audiences: brand select" on public.simulation_audiences;
create policy "simulation_audiences: brand select" on public.simulation_audiences
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "simulation_readings: brand select" on public.simulation_readings;
create policy "simulation_readings: brand select" on public.simulation_readings
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "simulation_runs: brand select" on public.simulation_runs;
create policy "simulation_runs: brand select" on public.simulation_runs
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.simulation_settings is
  'Customer simulation (00813): a brand''s set-up and when its weekly refresh is due. Written by the API only.';
comment on table public.simulation_prompts is
  'Customer simulation (00813): the tracked prompts a brand chose. Only their answers are read. Written by the API only.';
comment on table public.simulation_audiences is
  'Customer simulation (00813): what customers care about and the invented personas, for a brand or one of its topics. Written by the API only.';
comment on table public.simulation_readings is
  'Customer simulation (00813): what one AI answer says of each brand, read once. Written by the API only.';
comment on table public.simulation_runs is
  'Customer simulation (00813): each refresh, with the set-up as it was then. Written by the API only.';

notify pgrst, 'reload schema';
