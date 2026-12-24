-- ============================================================================
-- 00573: Data health counts the last run on the 24-hour view
-- ============================================================================
-- The owner (30 Nov 2026): Insights showed 233 tracked prompts while Data
-- health expected 474 answers per platform over "Last 24 hours". The card
-- read the two UTC days a rolling 24 hours touches, so one daily run was
-- expected twice, while every other number on the 24-hour view counts the
-- last finished run alone.
--
--   * p_complete_to: the last day whose cells count as due. Without it, as
--     before: up to yesterday, today's cells only once answered. The card
--     passes a finished run's last day, so what that run didn't answer is
--     missing even when the run was today.
--   * p_asked_before: only prompts there were by then (a finished run's
--     end), so a prompt added after the run isn't expected from it.
--   * prompts, prompt_locations: the prompts and prompt × location pairs
--     behind the expected cells, the same on every row, so the card can say
--     "233 prompts in 237 locations".
--
-- Function only: no table, no index, nothing backfilled. The old seven-
-- argument function is dropped, never kept beside it; a caller that names
-- only the old arguments still matches, as the new ones have defaults.

drop function if exists public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[]);

create or replace function public.brand_data_health(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_region text default null,
  p_topic_id uuid default null,
  p_platform_models jsonb default null,
  p_known_cities text[] default null,
  p_complete_to date default null,
  p_asked_before timestamptz default null
)
returns table (
  platform text,
  expected bigint,
  received bigint,
  last_answer_at timestamptz,
  prompts bigint,
  prompt_locations bigint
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
      -- A run's window: only the prompts there were when it ended.
      and (p_asked_before is null or p.created_at <= p_asked_before)
  ),
  bounds as (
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
         g.last_at as last_answer_at,
         -- The same on every row: the prompts and prompt × location pairs
         -- the expected cells come from, so 233 prompts and 474 expected read
         -- as 233 prompts in 237 locations over two days.
         (select count(distinct c.prompt_id) from cells c)::bigint as prompts,
         (select count(distinct c.prompt_id::text || '|' || coalesce(c.region, ''))
            from cells c)::bigint as prompt_locations
  from due d
  left join got g on g.platform = d.platform
  order by d.platform;
$$;

revoke all on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[], date, timestamptz) from public, anon;
grant execute on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[], date, timestamptz)
  to authenticated, service_role;

comment on function public.brand_data_health(uuid, date, date, text, uuid, jsonb, text[], date, timestamptz) is
  'Data health on Insights (00568, 00573): per platform, the answers the active prompts should have brought in over the window (prompt × platform × location × UTC day on or after the day the prompt was added, less the engine × country pairs and unknown cities the worker skips; days after p_complete_to, by default today, only once answered; with p_asked_before, only prompts there were by then), how many of those cells were answered, the last answer, and the prompts and prompt × location pairs behind them. Security invoker: RLS decides the brand.';

notify pgrst, 'reload schema';
