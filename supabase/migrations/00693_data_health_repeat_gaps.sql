-- ============================================================================
-- 00693: Data health lists the prompts a platform keeps leaving empty
-- ============================================================================
-- Missing answers are caught up the same day (00692). A prompt × platform
-- still empty on 2 or more of the last 7 days after that is worth a look:
-- brand_repeat_gaps lists them for Data health on Insights, with why
-- (tracking_cell_misses.reason), and lists apart the days a platform showed
-- no answer at all (Google's "no AI Overview"): a result, not an error.
--
-- One row per prompt × platform, over the 7 whole UTC days before today
-- (today may still be catching up), for the active daily prompts there
-- were on each day, in the cells brand_data_health expects (the same engine
-- × country and city rules, region, topic and stage filters). A weekly
-- prompt (00659) is left out: it is asked one day a week.
--
--   empty_days        days with a cell that had no answer and wasn't "no
--                     answer shown"
--   reason            the commonest reason on those days: failed,
--                     wrong_location, or no_answer (nothing came back)
--   no_overview_days  days the platform showed no answer
--   last_day          the latest of either
--
-- A pair with neither an answer nor a kept reason all week isn't being
-- asked (a platform the plan or provider doesn't run): left out. Only rows
-- with 2 or more of either, at most p_limit. Function only, no
-- table or index; safe to run twice. Security invoker: RLS decides the brand.

set lock_timeout = '5s';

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
    where a.prompt_id is null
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

revoke all on function public.brand_repeat_gaps(uuid, text, uuid, jsonb, text[], text[], integer, integer, integer)
  from public, anon;
grant execute on function public.brand_repeat_gaps(uuid, text, uuid, jsonb, text[], text[], integer, integer, integer)
  to authenticated, service_role;

comment on function public.brand_repeat_gaps(uuid, text, uuid, jsonb, text[], text[], integer, integer, integer) is
  'Data health (00693): the prompt × platform pairs with no answer on p_min_days or more of the p_days whole UTC days before today, with the commonest reason (00692 tracking_cell_misses, or no_answer when none was kept), and apart the days the platform showed no answer (no_overview). Active daily prompts only. Security invoker: RLS decides the brand.';
