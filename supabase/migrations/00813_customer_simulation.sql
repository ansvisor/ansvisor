-- ============================================================================
-- 00813: Customer simulation
-- ============================================================================
-- Invented customers read the real AI answers to a brand's tracked prompts,
-- and fixed rules on the server decide whom each one picks. A model only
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
--   * simulation_predictions: what a run predicted, written once and never
--     changed, with all it was worked out from. It is checked later against
--     real AI visits and sales; what is measured then goes in a table of its
--     own, so a prediction can't be made to fit what happened.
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
  -- [{ id, label, kind?, currency?, period? }]
  needs jsonb not null default '[]'::jsonb check (jsonb_typeof(needs) = 'array'),
  -- What choosing a brand means here: a shop's is bought from, a clinic visited.
  choice text not null default 'choose'
    check (choice in ('choose', 'buy', 'book', 'visit', 'try', 'apply', 'contact', 'subscribe')),
  -- [{ id, name, description, share, priorities, spends, budget, mustHave, readDepth, aiTrust,
  --    threshold }]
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
  -- [{ id, name, own, tell, from, link, price, facts, quote }], as the engine
  -- reads them. A company the brand doesn't track has an id of its name.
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

create index if not exists simulation_readings_fingerprint_idx
  on public.simulation_readings (brand_id, fingerprint);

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

create table if not exists public.simulation_predictions (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  -- The prompt may be deleted later: the prediction stays, with its words.
  prompt_id uuid references public.prompts(id) on delete set null,
  prompt_text text not null,
  topic_id uuid references public.topics(id) on delete set null,
  platform text not null,
  stage text not null check (stage in ('tofu', 'mofu', 'bofu')),
  -- Percent of the customers by brand id, and by outcome.
  shares jsonb not null check (jsonb_typeof(shares) = 'object'),
  outcomes jsonb not null check (jsonb_typeof(outcomes) = 'object'),
  -- The own brand's range; null when it couldn't be worked out.
  range_low numeric,
  range_high numeric,
  -- The rule to beat, "most mentioned wins": shares by brand id.
  baseline jsonb not null check (jsonb_typeof(baseline) = 'object'),
  -- What it was worked out from: [{ resultId, answeredAt, brands }], a copy,
  -- as an answer's own reading goes when the answer does; the audience; and
  -- the rules' version, coefficients and seed.
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  audience jsonb not null check (jsonb_typeof(audience) = 'object'),
  customers integer not null check (customers > 0),
  engine_version integer not null,
  coefficients jsonb not null check (jsonb_typeof(coefficients) = 'object'),
  seed bigint not null,
  created_at timestamptz not null default now(),
  check (range_low <= range_high)
);

-- One prediction a run for a prompt on a platform at a stage.
create unique index if not exists simulation_predictions_key
  on public.simulation_predictions (run_id, prompt_id, platform, stage);
create index if not exists simulation_predictions_brand_idx
  on public.simulation_predictions (brand_id, created_at desc);
create index if not exists simulation_predictions_prompt_idx
  on public.simulation_predictions (prompt_id);
create index if not exists simulation_predictions_topic_idx
  on public.simulation_predictions (topic_id);

-- Written once, by anyone: only a deleted prompt's or topic's id is emptied.
create or replace function public.simulation_prediction_unchanged()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.prompt_id is not null and new.prompt_id is distinct from old.prompt_id)
    or (new.topic_id is not null and new.topic_id is distinct from old.topic_id)
    or (to_jsonb(new) - 'prompt_id' - 'topic_id')
      is distinct from (to_jsonb(old) - 'prompt_id' - 'topic_id')
  then
    raise exception 'simulation_predictions: a prediction is never changed';
  end if;
  return new;
end;
$$;

revoke all on function public.simulation_prediction_unchanged() from public, anon, authenticated;

create or replace trigger simulation_predictions_unchanged
  before update on public.simulation_predictions
  for each row execute function public.simulation_prediction_unchanged();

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
alter table public.simulation_predictions enable row level security;

revoke all on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs,
  public.simulation_predictions
  from public, anon, authenticated;
grant select on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs
  to authenticated;
-- All of a prediction but its coefficients: an install's tuned ones are its own.
grant select (
  id, brand_id, run_id, prompt_id, prompt_text, topic_id, platform, stage,
  shares, outcomes, range_low, range_high, baseline, answers, audience,
  customers, engine_version, seed, created_at
) on table public.simulation_predictions to authenticated;
grant all on table public.simulation_settings, public.simulation_prompts,
  public.simulation_audiences, public.simulation_readings, public.simulation_runs,
  public.simulation_predictions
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

drop policy if exists "simulation_predictions: brand select" on public.simulation_predictions;
create policy "simulation_predictions: brand select" on public.simulation_predictions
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

comment on table public.simulation_predictions is
  'Customer simulation (00813): what a run predicted and all it was worked out from, to check against real visits later. Written once, by the API only.';

notify pgrst, 'reload schema';
