-- Data health doesn't call a paused prompt's days missing, nor a weekly
-- prompt's other days.
--
-- It counted every whole day since a prompt was added as due. Nothing kept
-- when a prompt or a brand was paused, so once it was resumed the days
-- nobody asked it read as missing answers; and a weekly prompt (00659) read as
-- missing on the six days it doesn't run.
--
--   tracking_pauses     one row per pause: of a prompt, or of the whole brand
--                       (prompt_id null), open until resumed_at is set.
--                       Triggers on prompts and brands write it, whoever
--                       pauses. A prompt saved without tracking is paused
--                       from the start.
--   brand_paused_days   a brand's pauses as UTC days, both ends included
--   brand_data_health   00774's, less the days nobody asked
--   brand_repeat_gaps   00693's, less the days nobody asked
--
-- A day a pause touches still counts where the prompt was asked: an answer,
-- or an ask that came back empty (tracking_cell_misses, 00692), which stays
-- missing. Our own failures are never hidden.
--
-- Pauses from before this migration weren't kept. One that ends from now on
-- is taken to have begun after the last answer, and so is the pause of a
-- brand that is paused now; one that already ended stays as it was counted.
--
-- A new empty table, functions and triggers: nothing is filled.

set lock_timeout = '5s';

create table if not exists public.tracking_pauses (
  id bigint generated always as identity primary key,
  brand_id uuid not null references public.brands(id) on delete cascade,
  -- Null: the whole brand was paused.
  prompt_id uuid references public.prompts(id) on delete cascade,
  paused_at timestamptz not null,
  -- Null while it lasts.
  resumed_at timestamptz
);

create index if not exists tracking_pauses_brand_idx
  on public.tracking_pauses (brand_id);
create index if not exists tracking_pauses_prompt_idx
  on public.tracking_pauses (prompt_id);
create unique index if not exists tracking_pauses_open_prompt_idx
  on public.tracking_pauses (prompt_id)
  where resumed_at is null and prompt_id is not null;
create unique index if not exists tracking_pauses_open_brand_idx
  on public.tracking_pauses (brand_id)
  where resumed_at is null and prompt_id is null;

alter table public.tracking_pauses enable row level security;

drop policy if exists "tracking_pauses: member select" on public.tracking_pauses;
create policy "tracking_pauses: member select" on public.tracking_pauses
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

revoke all on table public.tracking_pauses from public, anon, authenticated;
grant select on public.tracking_pauses to authenticated;
grant all on table public.tracking_pauses to service_role;

comment on table public.tracking_pauses is
  'When a prompt, or a whole brand (prompt_id null), was not tracked (00844): paused_at to resumed_at, open while it lasts. Written by triggers on prompts and brands; read by Data health, which doesn''t call those days missing.';

-- ─── Written by the change itself ──────────────────────────────────────────

create or replace function public.keep_prompt_pauses()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.tracking_pauses (brand_id, prompt_id, paused_at)
    select s.brand_id, n.id, least(n.created_at, now())
    from new_rows n
    join public.prompt_sets s on s.id = n.prompt_set_id
    where n.is_active is false
    on conflict do nothing;
    return null;
  end if;

  if not exists (
    select 1 from new_rows n join old_rows o on o.id = n.id
    where n.is_active is distinct from o.is_active
       or n.tracking_frequency is distinct from o.tracking_frequency
  ) then
    return null;
  end if;

  insert into public.tracking_pauses (brand_id, prompt_id, paused_at)
  select s.brand_id, n.id, now()
  from new_rows n
  join old_rows o on o.id = n.id
  join public.prompt_sets s on s.id = n.prompt_set_id
  where n.is_active is false and o.is_active is not false
  on conflict do nothing;

  -- Resumed: the pause ends. One from before this table began is taken to
  -- have started after the prompt's last answer.
  with resumed as (
    select n.id, n.created_at, s.brand_id
    from new_rows n
    join old_rows o on o.id = n.id
    join public.prompt_sets s on s.id = n.prompt_set_id
    where o.is_active is false and n.is_active is not false
  ), ended as (
    update public.tracking_pauses t set resumed_at = now()
    from resumed r
    where t.prompt_id = r.id and t.resumed_at is null
    returning t.prompt_id
  )
  insert into public.tracking_pauses (brand_id, prompt_id, paused_at, resumed_at)
  select r.brand_id, r.id, coalesce(l.last_at, r.created_at, now()), now()
  from resumed r
  left join lateral (
    select d.day::timestamp at time zone 'utc' as last_at
    from public.insights_prompt_daily d
    where d.brand_id = r.brand_id and d.prompt_id = r.id
    order by d.day desc limit 1
  ) l on true
  where not exists (select 1 from ended e where e.prompt_id = r.id);

  -- From weekly to daily: its days until now ran weekly.
  insert into public.tracking_pauses (brand_id, prompt_id, paused_at, resumed_at)
  select s.brand_id, n.id, n.created_at, now()
  from new_rows n
  join old_rows o on o.id = n.id
  join public.prompt_sets s on s.id = n.prompt_set_id
  where o.tracking_frequency = 'weekly' and n.tracking_frequency is distinct from 'weekly';
  return null;
end;
$$;

revoke all on function public.keep_prompt_pauses() from public, anon, authenticated;

drop trigger if exists prompts_keep_pauses_insert on public.prompts;
create trigger prompts_keep_pauses_insert
  after insert on public.prompts
  referencing new table as new_rows
  for each statement execute function public.keep_prompt_pauses();

drop trigger if exists prompts_keep_pauses_update on public.prompts;
create trigger prompts_keep_pauses_update
  after update on public.prompts
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.keep_prompt_pauses();

create or replace function public.keep_brand_pauses()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.is_active is false then
    insert into public.tracking_pauses (brand_id, paused_at) values (new.id, now())
    on conflict do nothing;
    return null;
  end if;
  update public.tracking_pauses t set resumed_at = now()
   where t.brand_id = new.id and t.prompt_id is null and t.resumed_at is null;
  if not found then
    insert into public.tracking_pauses (brand_id, paused_at, resumed_at)
    values (new.id, coalesce(
      (select d.day::timestamp at time zone 'utc' from public.insights_prompt_daily d
        where d.brand_id = new.id order by d.day desc limit 1), new.created_at, now()), now());
  end if;
  return null;
end;
$$;

revoke all on function public.keep_brand_pauses() from public, anon, authenticated;

drop trigger if exists brands_keep_pauses on public.brands;
create trigger brands_keep_pauses
  after update of is_active on public.brands
  for each row
  when ((old.is_active is false) is distinct from (new.is_active is false))
  execute function public.keep_brand_pauses();

-- ─── Read by Data health ───────────────────────────────────────────────────

create or replace function public.brand_paused_days(p_brand_id uuid)
returns table (prompt_id uuid, day_from date, day_to date)
language sql
stable
security invoker
set search_path to 'public'
as $$
  select t.prompt_id, (t.paused_at at time zone 'utc')::date,
         (coalesce(t.resumed_at, now()) at time zone 'utc')::date
  from public.tracking_pauses t
  where t.brand_id = p_brand_id
  union all
  -- Paused since before pauses were kept: from its last answer.
  select null::uuid, l.day, (now() at time zone 'utc')::date
  from public.brands b
  cross join lateral (
    select d.day from public.insights_prompt_daily d
    where d.brand_id = b.id
    order by d.day desc limit 1
  ) l
  where b.id = p_brand_id
    and b.is_active is false
    and not exists (select 1 from public.tracking_pauses t
                    where t.brand_id = b.id and t.prompt_id is null and t.resumed_at is null)
$$;

revoke all on function public.brand_paused_days(uuid) from public, anon;
grant execute on function public.brand_paused_days(uuid) to authenticated, service_role;

comment on function public.brand_paused_days(uuid) is
  'The UTC days a brand''s prompts (prompt_id null: all of them) were paused on, both ends included (00844), for brand_data_health and brand_repeat_gaps. Security invoker: RLS decides the brand.';

CREATE OR REPLACE FUNCTION public.brand_data_health(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_platform_models jsonb DEFAULT NULL::jsonb, p_known_cities text[] DEFAULT NULL::text[], p_complete_to date DEFAULT NULL::date, p_asked_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_intents text[] DEFAULT NULL::text[])
 RETURNS TABLE(platform text, expected bigint, received bigint, last_answer_at timestamp with time zone, prompts bigint, prompt_locations bigint, caught_up bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET work_mem TO '64MB'
 SET enable_nestloop TO 'off'
 SET enable_sort TO 'off'
 SET jit TO 'off'
AS $function$
  with active as (
    select p.id, p.regions, p.platforms,
           (p.created_at at time zone 'utc')::date as added_day,
           -- Where the workspace may not track weekly, such a prompt runs daily.
           case when p.tracking_frequency = 'weekly' and (
             select public.weekly_tracking_allowed(o.plan, o.weekly_tracking)
             from public.brands b join public.organizations o on o.id = b.organization_id
             where b.id = p_brand_id) then p.weekly_day end as weekly_day
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and p.is_active
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (p_intents is null or p.id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
      -- A run's window: only the prompts there were when it ended.
      and (p_asked_before is null or p.created_at <= p_asked_before)
  ),
  window_days as (
    -- All time starts on the day the oldest active prompt was added. The
    -- window never runs past today; complete_to is the last finished day:
    -- yesterday, or the caller's (a finished run's last day, which may be today).
    select coalesce(p_day_from, (select min(added_day) from active)) as day_from,
           least(coalesce(p_day_to, today), today) as day_to,
           case when p_complete_to is null
                then least(coalesce(p_day_to, today), today - 1)
                else least(p_complete_to, coalesce(p_day_to, today), today)
           end as complete_to
    from (select (now() at time zone 'utc')::date as today) t
  ),
  bounds as (
    select w.*, repeat('0', greatest(w.day_to - w.day_from + 1, 1))::varbit as no_days
    from window_days w
  ),
  listed as (
    -- The countries each provider list names (the worker's supportsCountry).
    select c.model, array_agg(c.country) as countries
    from public.cloro_countries c
    group by c.model
  ),
  cells as (
    -- One per prompt × platform × location, as the worker runs them.
    select row_number() over () as cell, a.id as prompt_id, pl.platform, loc.region, a.weekly_day,
           greatest(a.added_day, b.day_from) as first_day,
           -- The day it was added, when the window has it as a finished day:
           -- due only where it was asked (extra and failed_first).
           case when a.added_day between b.day_from and b.complete_to
                then a.added_day end as added_day
    from active a
    cross join bounds b
    cross join lateral unnest(a.platforms) as pl(platform)
    cross join lateral (
      select r from unnest(a.regions) as r
      union all
      select null::text where coalesce(cardinality(a.regions), 0) = 0
    ) as loc(region)
    left join listed l on l.model = p_platform_models ->> pl.platform
    where pl.platform <> 'chatgpt-shopping'
      and (loc.region is null or strpos(loc.region, '~') = 0
           or pl.platform in ('google-aio', 'google-aimode'))
      -- A city no list names is asked by no engine.
      and (loc.region is null or strpos(loc.region, '~') = 0
           or p_known_cities is null or upper(loc.region) = any (p_known_cities))
      -- Nor is an engine in a country its list leaves out.
      and (loc.region is null or l.model is null
           or upper(split_part(split_part(loc.region, '~', 1), '-', 1)) = any (l.countries))
      and (p_region is null or loc.region = p_region)
      and a.added_day <= b.day_to
  ),
  answered as (
    -- One per cell: the window's days with an answer as a line of bits, the
    -- first day first. Days that several engine versions answered count once,
    -- without a row per cell and day to sort.
    select c.cell, c.platform,
           bit_or(set_bit((select no_days from bounds), d.day - (select day_from from bounds), 1)) as days,
           max(d.max_created_at) as last_at
    from public.insights_prompt_daily d
    join cells c
      on c.prompt_id = d.prompt_id
     and c.platform = d.platform
     and coalesce(c.region, '') = coalesce(d.region, '')
     and c.first_day <= d.day
    where d.brand_id = p_brand_id
      and d.day between (select day_from from bounds) and (select day_to from bounds)
      and (p_region is null or d.region = p_region)
      and d.answer_count > 0
    group by c.cell, c.platform
  ),
  caught as (
    -- The cell was kept empty that day (00692, failed or nothing came back)
    -- and its answer came in after all: the same-day catch-up.
    select a.platform, count(distinct (a.cell, m.day))::bigint as caught_up
    from public.tracking_cell_misses m
    cross join bounds b
    join cells c
      on c.prompt_id = m.prompt_id
     and c.platform = m.platform
     and coalesce(c.region, '') = m.region
    join answered a on a.cell = c.cell
    where m.brand_id = p_brand_id
      and m.day between b.day_from and b.day_to
      and m.reason in ('failed', 'no_answer')
      and get_bit(a.days, m.day - b.day_from) = 1
    group by a.platform
  ),
  due as (
    -- Whole days due per platform, up to the last finished day.
    select c.platform,
           sum(greatest((select complete_to from bounds) - c.first_day + 1
                 - case when c.added_day is null then 0 else 1 end, 0))::bigint as days
    from cells c
    group by c.platform
  ),
  first_answers as (
    -- Answered on the day it was added: Track now, or a run later that day.
    select c.platform, count(*)::bigint as days
    from cells c
    join answered a on a.cell = c.cell
    cross join bounds b
    where c.added_day is not null
      and get_bit(a.days, c.added_day - b.day_from) = 1
    group by c.platform
  ),
  failed_first as (
    -- Asked on the day it was added and still empty: tracking_cell_misses
    -- keeps what was asked and not answered. A prompt that only waited for
    -- the night's run has no row there.
    select c.platform, count(distinct c.cell)::bigint as days
    from public.tracking_cell_misses m
    cross join bounds b
    join cells c
      on c.prompt_id = m.prompt_id
     and c.platform = m.platform
     and coalesce(c.region, '') = m.region
     and c.added_day = m.day
    left join answered a on a.cell = c.cell
    where m.brand_id = p_brand_id
      and (a.cell is null or get_bit(a.days, m.day - b.day_from) = 0)
    group by c.platform
  ),
  off_days as (
    -- The window's days each pause touches, as a line of bits like answered's;
    -- prompt_id null: the whole brand's.
    select f.prompt_id,
           bit_or(set_bit((select no_days from bounds), d::date - (select day_from from bounds), 1)) as days
    from public.brand_paused_days(p_brand_id) f
    cross join bounds b
    cross join lateral generate_series(greatest(f.day_from, b.day_from), least(f.day_to, b.day_to),
                                       interval '1 day') as d
    group by f.prompt_id
  ),
  weekly_off as (
    -- For each weekday in use, the days that aren't its run's. A run starts
    -- at 03:00 in the brand's zone, which can be the day before in UTC.
    select w.weekly_day,
           bit_or(set_bit((select no_days from bounds), d::date - (select day_from from bounds), 1)) as days
    from (select distinct a.weekly_day from active a where a.weekly_day is not null) w
    cross join bounds b
    cross join (
      select coalesce((
        select (((b2.day_to + time '03:00') at time zone br.tracking_time_zone) at time zone 'utc')::date - b2.day_to
        from public.brands br cross join bounds b2
        where br.id = p_brand_id and br.tracking_time_zone is not null), 0) as shift
    ) z
    cross join lateral generate_series(b.day_from, b.day_to, interval '1 day') as d
    where extract(isodow from d::date - z.shift) <> w.weekly_day
    group by w.weekly_day
  ),
  quiet as (
    -- The days nobody asked a cell for: its prompt or brand was paused, or
    -- it runs weekly and it wasn't its day.
    select c.cell, c.platform, c.first_day, c.added_day,
           coalesce(br.days, b.no_days) | coalesce(pr.days, b.no_days) | coalesce(wk.days, b.no_days) as days
    from cells c
    cross join bounds b
    left join off_days br on br.prompt_id is null
    left join off_days pr on pr.prompt_id = c.prompt_id
    left join weekly_off wk on wk.weekly_day = c.weekly_day
    where br.days is not null or pr.days is not null or wk.days is not null
  ),
  asked_empty as (
    -- Asked on such a day all the same (Track now, or before the pause) and
    -- kept empty: that one stays missing.
    select q.cell,
           bit_or(set_bit((select no_days from bounds), m.day - (select day_from from bounds), 1)) as days
    from public.tracking_cell_misses m
    cross join bounds b
    join cells c
      on c.prompt_id = m.prompt_id
     and c.platform = m.platform
     and coalesce(c.region, '') = m.region
    join quiet q on q.cell = c.cell
    where m.brand_id = p_brand_id
      and m.day between b.day_from and b.day_to
    group by q.cell
  ),
  not_asked as (
    -- Of the days due above, those nobody asked for and nothing came on.
    select q.platform,
           sum(length(replace(substring(
             (q.days & ~ coalesce(a.days, b.no_days) & ~ coalesce(e.days, b.no_days))
             from w.start for greatest(b.complete_to - b.day_from + 2 - w.start, 0))::text, '0', '')))::bigint as days
    from quiet q
    cross join bounds b
    cross join lateral (
      select q.first_day - b.day_from + 1 + case when q.added_day is null then 0 else 1 end as start
    ) w
    left join answered a on a.cell = q.cell
    left join asked_empty e on e.cell = q.cell
    group by q.platform
  ),
  got as (
    select a.platform,
           sum(length(replace(a.days::text, '0', '')))::bigint as received,
           -- The days after the last finished one.
           sum(length(replace(substring(a.days from greatest(b.complete_to - b.day_from + 2, 1))::text, '0', '')))::bigint as today,
           max(a.last_at) as last_at
    from answered a
    cross join bounds b
    group by a.platform
  )
  select d.platform,
         d.days + coalesce(g.today, 0) + coalesce(fa.days, 0) + coalesce(ff.days, 0)
           - coalesce(na.days, 0) as expected,
         coalesce(g.received, 0) as received,
         g.last_at as last_answer_at,
         -- The same on every row: the prompts and prompt × location pairs
         -- the expected cells come from, so 233 prompts and 474 expected read
         -- as 233 prompts in 237 locations over two days.
         (select count(distinct c.prompt_id) from cells c)::bigint as prompts,
         (select count(distinct c.prompt_id::text || '|' || coalesce(c.region, ''))
            from cells c)::bigint as prompt_locations,
         coalesce(k.caught_up, 0) as caught_up
  from due d
  left join got g on g.platform = d.platform
  left join caught k on k.platform = d.platform
  left join first_answers fa on fa.platform = d.platform
  left join failed_first ff on ff.platform = d.platform
  left join not_asked na on na.platform = d.platform
  order by d.platform;
$function$;

create or replace function public.brand_repeat_gaps(
  p_brand_id uuid,
  p_region text default null,
  p_topic_id uuid default null,
  p_platform_models jsonb default null,
  p_known_cities text[] default null,
  p_intents text[] default null,
  p_days integer default 7,
  p_min_days integer default 2,
  p_limit integer default 50
)
returns table (
  prompt_id uuid,
  prompt_text text,
  platform text,
  empty_days integer,
  reason text,
  no_overview_days integer,
  last_day date
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  with bounds as (
    select (now() at time zone 'utc')::date - greatest(p_days, 1) as day_from,
           (now() at time zone 'utc')::date - 1 as day_to
  ),
  active as (
    select p.id, p.text, p.regions, p.platforms,
           (p.created_at at time zone 'utc')::date as added_day
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and p.is_active
      and coalesce(p.tracking_frequency, 'daily') <> 'weekly'
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (p_intents is null or p.id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  paused as (
    -- Each day of the window a pause touches; prompt_id null: the brand's.
    select distinct f.prompt_id, d::date as day
    from public.brand_paused_days(p_brand_id) f
    cross join bounds b
    cross join lateral generate_series(greatest(f.day_from, b.day_from), least(f.day_to, b.day_to),
                                       interval '1 day') as d
  ),
  listed as (
    select c.model, array_agg(c.country) as countries
    from public.cloro_countries c
    group by c.model
  ),
  cells as (
    -- One per prompt × platform × location, as brand_data_health counts them.
    select a.id as prompt_id, a.text as prompt_text, pl.platform,
           coalesce(loc.region, '') as region,
           greatest(a.added_day + 1, b.day_from) as first_day
    from active a
    cross join bounds b
    cross join lateral unnest(a.platforms) as pl(platform)
    cross join lateral (
      select r from unnest(a.regions) as r
      union all
      select null::text where coalesce(cardinality(a.regions), 0) = 0
    ) as loc(region)
    left join listed l on l.model = p_platform_models ->> pl.platform
    where pl.platform <> 'chatgpt-shopping'
      and (loc.region is null or strpos(loc.region, '~') = 0
           or pl.platform in ('google-aio', 'google-aimode'))
      and (loc.region is null or strpos(loc.region, '~') = 0
           or p_known_cities is null or upper(loc.region) = any (p_known_cities))
      and (loc.region is null or l.model is null
           or upper(split_part(split_part(loc.region, '~', 1), '-', 1)) = any (l.countries))
      and (p_region is null or loc.region = p_region)
  ),
  cell_days as (
    -- Each cell's whole days in the window, from the day after it was added
    -- (the day a prompt is added may be answered later than the run).
    select c.prompt_id, c.prompt_text, c.platform, c.region, d::date as day
    from cells c
    cross join bounds b
    cross join lateral generate_series(c.first_day, b.day_to, interval '1 day') as d
  ),
  answered as (
    select d.prompt_id, d.platform, coalesce(d.region, '') as region, d.day
    from public.insights_prompt_daily d
    cross join bounds b
    where d.brand_id = p_brand_id
      and d.day between b.day_from and b.day_to
      and d.answer_count > 0
    group by 1, 2, 3, 4
  ),
  empty as (
    select cd.prompt_id, cd.prompt_text, cd.platform, cd.day,
           coalesce(m.reason, 'no_answer') as reason
    from cell_days cd
    left join answered a
      on a.prompt_id = cd.prompt_id and a.platform = cd.platform
     and a.region = cd.region and a.day = cd.day
    left join public.tracking_cell_misses m
      on m.brand_id = p_brand_id and m.prompt_id = cd.prompt_id
     and m.platform = cd.platform and m.region = cd.region and m.day = cd.day
    left join paused pp on pp.prompt_id = cd.prompt_id and pp.day = cd.day
    left join paused pb on pb.prompt_id is null and pb.day = cd.day
    where a.prompt_id is null
      -- A day the prompt or the brand was paused is no gap, unless it was asked.
      and (m.prompt_id is not null or (pp.day is null and pb.day is null))
  ),
  per_pair as (
    select e.prompt_id, e.prompt_text, e.platform,
           count(distinct e.day) filter (where e.reason <> 'no_overview')::integer as empty_days,
           count(distinct e.day) filter (where e.reason = 'no_overview')::integer as no_overview_days,
           max(e.day) as last_day
    from empty e
    group by e.prompt_id, e.prompt_text, e.platform
  ),
  tracked as (
    -- A pair with no answer and nothing kept all week isn't being asked (a
    -- platform the plan or provider doesn't run): not a gap to list.
    select a.prompt_id, a.platform from answered a
    union
    select m.prompt_id, m.platform
    from public.tracking_cell_misses m
    cross join bounds b
    where m.brand_id = p_brand_id and m.day between b.day_from and b.day_to
  ),
  top_reason as (
    select distinct on (e.prompt_id, e.platform) e.prompt_id, e.platform, e.reason
    from empty e
    where e.reason <> 'no_overview'
    group by e.prompt_id, e.platform, e.reason
    order by e.prompt_id, e.platform, count(*) desc, e.reason
  )
  select p.prompt_id, p.prompt_text, p.platform, p.empty_days, r.reason,
         p.no_overview_days, p.last_day
  from per_pair p
  join tracked t on t.prompt_id = p.prompt_id and t.platform = p.platform
  left join top_reason r on r.prompt_id = p.prompt_id and r.platform = p.platform
  where p.empty_days >= p_min_days or p.no_overview_days >= p_min_days
  order by p.empty_days desc, p.no_overview_days desc, p.last_day desc, p.prompt_id, p.platform
  limit greatest(p_limit, 1);
$$;

notify pgrst, 'reload schema';
