-- ============================================================================
-- 00838: customer simulation's runs wait their turn, and outlive a restart
-- ============================================================================
-- All simulations read with the same few keys, so only so many model calls may
-- be under way at once, whichever brand or API process makes them.
--
-- 1. `simulation_turns`: for each API process and brand, the calls it has under
--    way, those that wait, and those it was given since it last asked. A row
--    not renewed in a minute is a stopped server's and counts no more.
-- 2. `take_simulation_turns`: a process says what it has and wants, and gets
--    how many more calls each of its brands may make. The free places go one by
--    one to the brand with the fewest calls under way, and among equals to the
--    one whose last turn is longest ago: a large simulation never keeps a small
--    one waiting. Places that go to another process's brand are noted for it.
--    When the provider asked to wait, nothing is given until then.
-- 3. `simulation_runs` and `simulation_agent_runs`: `in_line` while a run only
--    waits for its turn, for the screens; `attempt`, how many times it was
--    taken up again after a server stopped. A server that lost its run finds
--    another attempt there, and leaves it alone.
--
-- Read and written by the servers alone. Schema and functions only: a new,
-- empty table and columns with a constant default, applied in seconds.
-- ============================================================================

set lock_timeout = '5s';

-- ── 1. The line ─────────────────────────────────────────────────────────────
-- Unlogged: after a crash of the database the line starts empty, as it should.
create unlogged table if not exists public.simulation_turns (
  process uuid not null,
  -- The brand, or what else takes turns as one. No foreign key: a row lives a minute.
  turn_of uuid not null,
  running integer not null default 0 check (running >= 0),
  waiting integer not null default 0 check (waiting >= 0),
  given integer not null default 0 check (given >= 0),
  last_turn_at timestamptz,
  hold_until timestamptz,
  seen_at timestamptz not null default now(),
  primary key (process, turn_of)
);

comment on table public.simulation_turns is
  'Model calls of simulations under way and waiting, by API process and brand (00838).';

alter table public.simulation_turns enable row level security;
revoke all on table public.simulation_turns from public, anon, authenticated;
grant select, insert, update, delete on table public.simulation_turns to service_role;

-- ── 2. Taking turns ─────────────────────────────────────────────────────────
create or replace function public.take_simulation_turns(
  p_process uuid,
  -- [{ "of": uuid, "running": n, "waiting": n }], all the process has.
  p_calls jsonb,
  p_most integer,
  -- Nothing is given for so long: the provider asked to wait.
  p_hold_seconds integer default 0
)
returns table (turn_of uuid, given integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_free integer;
  v_process uuid;
  v_of uuid;
begin
  -- One process at a time, so two can't give the same place.
  perform pg_advisory_xact_lock(hashtext('public.simulation_turns'));

  delete from public.simulation_turns t
   where t.seen_at < v_now - interval '60 seconds'
      or (t.process = p_process
          and not exists (
            select 1 from jsonb_array_elements(p_calls) c where (c->>'of')::uuid = t.turn_of
          ));

  insert into public.simulation_turns as t (process, turn_of, running, waiting, hold_until, seen_at)
  select p_process, (c->>'of')::uuid, (c->>'running')::integer, (c->>'waiting')::integer,
         case when p_hold_seconds > 0 then v_now + make_interval(secs => p_hold_seconds) end, v_now
    from jsonb_array_elements(p_calls) c
  on conflict on constraint simulation_turns_pkey do update
     set running = excluded.running,
         waiting = excluded.waiting,
         -- One given to a call that no longer waits is free again.
         given = least(t.given, excluded.waiting),
         hold_until = greatest(t.hold_until, excluded.hold_until),
         seen_at = excluded.seen_at;

  if exists (select 1 from public.simulation_turns t where t.hold_until > v_now) then
    return;
  end if;

  select p_most - coalesce(sum(t.running + t.given), 0) into v_free from public.simulation_turns t;
  while v_free > 0 loop
    select t.process, t.turn_of into v_process, v_of
      from public.simulation_turns t
      join (
        select b.turn_of, sum(b.running + b.given) as has, max(b.last_turn_at) as last_at
          from public.simulation_turns b
         group by b.turn_of
      ) brand on brand.turn_of = t.turn_of
     where t.waiting > t.given
     order by brand.has, brand.last_at nulls first, t.turn_of, t.process
     limit 1;
    exit when not found;
    update public.simulation_turns t
       set given = t.given + 1, last_turn_at = clock_timestamp()
     where t.process = v_process and t.turn_of = v_of;
    v_free := v_free - 1;
  end loop;

  return query
    with mine as (
      select t.turn_of as of_, t.given as n
        from public.simulation_turns t
       where t.process = p_process and t.given > 0
    ), taken as (
      update public.simulation_turns t
         set running = t.running + m.n, waiting = t.waiting - m.n, given = 0
        from mine m
       where t.process = p_process and t.turn_of = m.of_
      returning m.of_, m.n
    )
    select taken.of_, taken.n from taken;
end;
$$;

revoke all on function public.take_simulation_turns(uuid, jsonb, integer, integer)
  from public, anon, authenticated;
grant execute on function public.take_simulation_turns(uuid, jsonb, integer, integer)
  to service_role;

-- ── 3. Runs ─────────────────────────────────────────────────────────────────
alter table public.simulation_runs
  add column if not exists in_line boolean not null default false,
  add column if not exists attempt smallint not null default 0;
alter table public.simulation_agent_runs
  add column if not exists in_line boolean not null default false,
  add column if not exists attempt smallint not null default 0;

notify pgrst, 'reload schema';
