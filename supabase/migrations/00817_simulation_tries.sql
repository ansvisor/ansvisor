-- ============================================================================
-- 00817: Saved "what if" tries of a customer simulation
-- ============================================================================
-- What a person changed in the answers of one prediction (00813), and how the
-- same customers then decided. The API works the result out itself and writes
-- it; a try goes with its prediction. The coefficients aren't kept here.
--
-- Read and written by the servers alone. Schema only: a new, empty table,
-- applied in seconds.

set lock_timeout = '5s';

create table if not exists public.simulation_tries (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  prediction_id uuid not null references public.simulation_predictions(id) on delete cascade,
  -- What the answers would say: 'recommend', 'first', 'need:<id>' and so on.
  changes text[] not null default '{}'::text[],
  price numeric check (price > 0),
  -- The changes and the price in one, so a try is kept once.
  choice_key text not null,
  -- { share, low, high, outcomes }, as the prediction has them.
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (cardinality(changes) > 0 or price is not null)
);

create unique index if not exists simulation_tries_key
  on public.simulation_tries (prediction_id, choice_key);
create index if not exists simulation_tries_brand_idx
  on public.simulation_tries (brand_id, created_at desc);

alter table public.simulation_tries enable row level security;
revoke all on table public.simulation_tries from public, anon, authenticated;
grant select, insert, update, delete on table public.simulation_tries to service_role;

comment on table public.simulation_tries is
  'Saved "what if" tries of a customer simulation (00817). For the servers only.';

reset lock_timeout;

notify pgrst, 'reload schema';
