-- ============================================================================
-- 00568: Data health on Brand Visibility
-- ============================================================================
-- Insights gains a "Data health" card: per AI platform, how many answers the
-- brand's tracked prompts should have brought in over the page's window, how
-- many came in, how many are missing and when the last one landed. It shows
-- the data is complete, and that a missing day is a day not tracked, never a
-- day the brand wasn't mentioned. One read function only: no table, no index,
-- nothing backfilled.
--
--   * Expected: today's active prompts × each platform they run on
--     (prompts.platforms, the unit tracking slots are counted in, 00564) ×
--     their locations (one per region, one untargeted run when there are
--     none) × the window's days on or after the day the prompt was added
--     (UTC days). Waiting platforms (prompts.waiting_platforms) are never in
--     platforms, so they don't count; paused prompts don't either. A city
--     counts only on Google's engines, the only ones the worker asks from a
--     city (CITY_SCRAPERS in server/src/lib/locations.js). ChatGPT Shopping
--     is left out, as Insights leaves it out.
--   * Only cells the worker actually asks count (tracking-worker.js skips
--     the rest, so they could never be answered):
--       - not an engine in a country it doesn't answer from: read here from
--         cloro_countries (00364), the same lists the worker reads before a
--         run, with the caller's engine → provider list map
--         (p_platform_models, the web's PLATFORM_MODELS, which mirrors the
--         API's CLORO_COUNTRY_MODELS). As in the worker, an engine with no
--         map entry or no list read, and an untargeted run, are never
--         skipped;
--       - not a city no city list names (isUnknownCity): the caller passes
--         the city codes it knows (p_known_cities, web/src/config/cities.ts,
--         kept in step with server/src/lib/cities.js). Null skips neither
--         check, so an older caller only over-counts.
--     Today's lists decide every day of the window, so a country an engine
--     dropped reads as never asked there.
--   * Received: the expected prompt × platform × location × day cells that
--     have at least one answer, from the Insights rollup
--     (insights_prompt_daily). The unit is the expected one, so a run that
--     answered a cell twice still counts once and received never passes
--     expected.
--   * Today is still being tracked: its cells count once answered and never
--     as missing.
--   * Last answer: the newest answer of those cells in the window.
--
-- Security invoker, like the Insights reads beside it: RLS on prompts,
-- prompt_sets and the rollup decides whose brand this is. It reads the
-- rollup through its (brand_id, day) index; cloro_countries is a few
-- hundred rows every member may read.

-- The first draft of this function took five arguments; never keep both.
drop function if exists public.brand_data_health(uuid, date, date, text, uuid);

create or replace function public.brand_data_health(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_region text default null,
  p_topic_id uuid default null,
  p_platform_models jsonb default null,
  p_known_cities text[] default null
)
returns table (
  platform text,
  expected bigint,
  received bigint,
  last_answer_at timestamptz
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  with active as (
    select p.id, p.regions, p.platforms,
           (p.created_at at time zone 'utc')::date as added_day
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and p.is_active
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  bounds as (
    -- All time starts on the day the oldest active prompt was added. The
    -- window never runs past today; complete_to is the last finished day.
    select coalesce(p_day_from, (select min(added_day) from active)) as day_from,
           least(coalesce(p_day_to, today), today) as day_to,
           least(coalesce(p_day_to, today), today - 1) as complete_to
    from (select (now() at time zone 'utc')::date as today) t
  ),
  listed as (
    -- The countries each provider list names (the worker's supportsCountry).
    select c.model, array_agg(c.country) as countries
    from public.cloro_countries c
    group by c.model
  ),
  cells as (
    -- One per prompt × platform × location, as the worker runs them.
    select a.id as prompt_id, pl.platform, loc.region,
           greatest(a.added_day, b.day_from) as first_day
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
    -- One per prompt × platform × location × day with an answer.
    select d.prompt_id, d.platform, coalesce(d.region, '') as region, d.day,
           max(d.max_created_at) as last_at
    from public.insights_prompt_daily d
    cross join bounds b
    where d.brand_id = p_brand_id
      and d.day between b.day_from and b.day_to
      and (p_region is null or d.region = p_region)
      and d.answer_count > 0
    group by d.prompt_id, d.platform, coalesce(d.region, ''), d.day
  ),
  hits as (
    select c.platform, h.day, h.last_at
    from cells c
    join answered h
      on h.prompt_id = c.prompt_id
     and h.platform = c.platform
     and h.region = coalesce(c.region, '')
     and h.day >= c.first_day
  ),
  due as (
    -- Whole days due per platform, up to the last finished day.
    select c.platform,
           sum(greatest((select complete_to from bounds) - c.first_day + 1, 0))::bigint as days
    from cells c
    group by c.platform
  ),
  got as (
    select h.platform,
           count(*)::bigint as received,
           count(*) filter (where h.day > (select complete_to from bounds))::bigint as today,
           max(h.last_at) as last_at
    from hits h
    group by h.platform
  )
  select d.platform,
         d.days + coalesce(g.today, 0) as expected,
         coalesce(g.received, 0) as received,
         g.last_at as last_answer_at
  from due d
  left join got g on g.platform = d.platform
  order by d.platform;
$$;

revoke all on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[]) from public, anon;
grant execute on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[])
  to authenticated, service_role;

comment on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[]) is
  'Data health on Insights (00568): per platform, the answers the active prompts should have brought in over the window (prompt × platform × location × UTC day on or after the day the prompt was added, less the engine × country pairs and unknown cities the worker skips; today only once answered), how many of those cells were answered, and the last answer. Security invoker: RLS decides the brand.';

notify pgrst, 'reload schema';
