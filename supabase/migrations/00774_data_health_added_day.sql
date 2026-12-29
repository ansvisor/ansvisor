-- Data health doesn't call a prompt that wasn't asked yet missing.
--
-- It counted a prompt as due from the UTC day it was added. Prompts added in
-- the afternoon and left for the night's run read as missing answers on that
-- day, though nobody had asked them.
--
-- The day a prompt is added now counts only where it was asked: its answers
-- that came in, and those asked for and still empty (tracking_cell_misses,
-- 00692), which stay missing. From the next day on, every day is due as
-- before. 00724's function otherwise, with the same arguments and columns.
--
-- Function only: no table, index or data is touched.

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
           (p.created_at at time zone 'utc')::date as added_day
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
    select row_number() over () as cell, a.id as prompt_id, pl.platform, loc.region,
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
         d.days + coalesce(g.today, 0) + coalesce(fa.days, 0) + coalesce(ff.days, 0) as expected,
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
  order by d.platform;
$function$;
