-- ============================================================================
-- 00840: simulation packs
-- ============================================================================
-- More prompts to simulate, bought once: 100, 250 or 500, valid 12 months and
-- never renewed (owner, 2027-01-01). Growth's and the agency plans' (an
-- Enterprise row that names its contract plan; the web app tells them apart).
-- Customers and AI agents, and all of the workspace's brands, share them.
--
-- 1. `add_on_products` takes a kind 'simulations' with `grant_simulations`.
--    Its three rows name their Stripe prices by lookup key, as the other
--    add-ons (00546): until those are open in Stripe nothing is on sale.
-- 2. `simulation_packs`: what a paid purchase gave, written by the Stripe
--    webhook alone, once per purchase. A full refund sets `refunded_at`: what
--    was used stays used, the rest goes.
-- 3. `simulation_pack_draws`: what a run took from a pack. A run takes the
--    month's prompts first, then packs, the one ending soonest first;
--    `after_prompts` is how many of the run's prompts came before this pack's.
--    When fewer of them gave a result, or none, the last taken go back first:
--    that is worked out from simulation_usage.prompts, so settling a run stays
--    the one update it was.
-- 4. `simulation_live_usage`: the runs that count (00836's rule, in one place).
--    `simulation_prompts_used` gives the month's own prompts, without what
--    packs gave; `simulation_packs_left` what is left of each pack.
-- 5. `hold_simulation_prompts` (00823) holds on both.
--
-- Schema, functions and the catalog's three rows only.

set lock_timeout = '5s';

-- ── 1. The catalog ──────────────────────────────────────────────────────────
alter table public.add_on_products
  add column if not exists grant_simulations integer check (grant_simulations > 0);

alter table public.add_on_products
  drop constraint if exists add_on_products_kind_check,
  drop constraint if exists add_on_products_simulations_check,
  drop constraint if exists add_on_products_simulations_billing_check;

alter table public.add_on_products
  add constraint add_on_products_kind_check
    check (kind in ('ai', 'storage', 'tracking', 'brand', 'ai_topup', 'slots', 'simulations')),
  add constraint add_on_products_simulations_check
    check ((kind = 'simulations') = (grant_simulations is not null)),
  add constraint add_on_products_simulations_billing_check
    check (kind <> 'simulations' or (billing = 'one_time' and valid_months is not null));

comment on column public.add_on_products.grant_simulations is
  'kind = simulations: the prompts one pack lets a workspace simulate (00840).';

-- Run again, it leaves them as staff may have changed them.
insert into public.add_on_products
  (id, kind, name, price_cents, billing, grant_simulations, valid_months,
   stripe_lookup_key, sale, plans, sort)
values
  ('simulations_100', 'simulations', '100 simulations', 7900, 'one_time', 100, 12,
   'addon_simulations_100', 'self_serve', '{growth,enterprise}', 1),
  ('simulations_250', 'simulations', '250 simulations', 18900, 'one_time', 250, 12,
   'addon_simulations_250', 'self_serve', '{growth,enterprise}', 2),
  ('simulations_500', 'simulations', '500 simulations', 35900, 'one_time', 500, 12,
   'addon_simulations_500', 'self_serve', '{growth,enterprise}', 3)
on conflict (id) do nothing;

-- ── 2. What was bought ──────────────────────────────────────────────────────
create table if not exists public.simulation_packs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  purchase_id uuid not null unique references public.add_on_purchases(id) on delete cascade,
  prompts integer not null check (prompts > 0),
  paid_at timestamptz not null,
  expires_at timestamptz not null,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > paid_at)
);

comment on table public.simulation_packs is
  'Simulation packs a workspace paid for (00840): one row per purchase, written by the Stripe webhook only.';

create index if not exists simulation_packs_org_expires_idx
  on public.simulation_packs (organization_id, expires_at);

alter table public.simulation_packs enable row level security;
revoke all on table public.simulation_packs from public, anon, authenticated;
grant all on table public.simulation_packs to service_role;

-- ── 3. What runs took from them ─────────────────────────────────────────────
create table if not exists public.simulation_pack_draws (
  run_id uuid not null references public.simulation_usage(run_id) on delete cascade,
  pack_id uuid not null references public.simulation_packs(id) on delete cascade,
  prompts integer not null check (prompts > 0),
  after_prompts integer not null check (after_prompts >= 0),
  primary key (run_id, pack_id)
);

comment on table public.simulation_pack_draws is
  'Prompts a run held on a pack (00840); those that gave no result are back in it, the last taken first. Written by hold_simulation_prompts only.';

create index if not exists simulation_pack_draws_pack_idx
  on public.simulation_pack_draws (pack_id);

alter table public.simulation_pack_draws enable row level security;
revoke all on table public.simulation_pack_draws from public, anon, authenticated;
grant all on table public.simulation_pack_draws to service_role;

-- ── 4. The sums ─────────────────────────────────────────────────────────────
create or replace function public.simulation_live_usage(p_organization_id uuid)
returns table (run_id uuid, prompts integer, cost_usd numeric, used_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.run_id, u.prompts, u.cost_usd, u.used_at
    from public.simulation_usage u
    left join public.simulation_runs r on r.id = u.run_id
    left join public.simulation_agent_runs a on a.id = u.run_id
   where u.organization_id = p_organization_id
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

comment on function public.simulation_live_usage(uuid) is
  'The runs of both sides whose prompts count: settled, done, under way or about to be made (00840).';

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
  select
    coalesce(sum(u.prompts - coalesce(d.taken, 0)), 0)::bigint,
    coalesce(sum(u.cost_usd), 0)
    from public.simulation_live_usage(p_organization_id) u
    left join lateral (
      select sum(greatest(0, least(w.prompts, u.prompts - w.after_prompts))) as taken
        from public.simulation_pack_draws w
       where w.run_id = u.run_id
    ) d on true
   where u.used_at >= p_since;
$$;

comment on function public.simulation_prompts_used(uuid, timestamptz) is
  'Prompts and AI agent tasks a workspace simulated since p_since on its plan''s own number, without what packs gave, those of runs under way included, and what all of them cost us (00823, 00836, 00840).';

create or replace function public.simulation_packs_left(p_organization_id uuid)
returns table (pack_id uuid, prompts integer, prompts_left integer, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.prompts, greatest(0, p.prompts - coalesce(d.taken, 0))::integer, p.expires_at
    from public.simulation_packs p
    left join lateral (
      select sum(greatest(0, least(w.prompts, u.prompts - w.after_prompts))) as taken
        from public.simulation_pack_draws w
        join public.simulation_live_usage(p_organization_id) u on u.run_id = w.run_id
       where w.pack_id = p.id
    ) d on true
   where p.organization_id = p_organization_id
     and p.refunded_at is null
     and p.expires_at > now()
   order by p.expires_at, p.paid_at, p.id;
$$;

comment on function public.simulation_packs_left(uuid) is
  'A workspace''s packs that still hold, the one ending soonest first, with the prompts left in each (00840).';

-- ── 5. Count and hold ───────────────────────────────────────────────────────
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
  v_month integer;
  v_need integer;
  v_packs integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('simulation:' || p_organization_id::text, 0)
  );
  select least(p_prompts, greatest(0, p_limit - u.prompts)) into v_month
    from public.simulation_prompts_used(p_organization_id, p_since) u;
  v_need := p_prompts - v_month;
  if v_need > 0 then
    select coalesce(sum(l.prompts_left), 0) into v_packs
      from public.simulation_packs_left(p_organization_id) l;
    if v_packs < v_need then
      return false;
    end if;
  end if;

  -- The packs are read before this run's row is there.
  with taken as materialized (
    select l.pack_id, l.prompts_left,
           (sum(l.prompts_left) over (order by l.expires_at, l.pack_id) - l.prompts_left)::integer
             as before
      from public.simulation_packs_left(p_organization_id) l
     where v_need > 0 and l.prompts_left > 0
  ), made as (
    insert into public.simulation_usage (run_id, organization_id, brand_id, prompts)
    values (p_run_id, p_organization_id, p_brand_id, p_prompts)
    returning run_id
  )
  insert into public.simulation_pack_draws (run_id, pack_id, prompts, after_prompts)
  select m.run_id, t.pack_id, least(t.prompts_left, v_need - t.before), v_month + t.before
    from taken t cross join made m
   where t.before < v_need;
  return true;
end;
$$;

comment on function public.hold_simulation_prompts(uuid, uuid, uuid, integer, integer, timestamptz) is
  'Holds a run''s prompts on its workspace''s monthly number, then on its packs, the one ending soonest first; false, and nothing held, when both leave too few (00823, 00840).';

revoke all on function public.simulation_live_usage(uuid) from public, anon, authenticated;
revoke all on function public.simulation_packs_left(uuid) from public, anon, authenticated;
grant execute on function public.simulation_live_usage(uuid) to service_role;
grant execute on function public.simulation_packs_left(uuid) to service_role;
-- 00823's grants on the other two stay: replacing a function keeps them.

reset lock_timeout;

notify pgrst, 'reload schema';
