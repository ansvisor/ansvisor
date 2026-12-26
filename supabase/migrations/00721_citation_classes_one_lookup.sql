-- Citations' Source classes over time, for a brand cited from thousands of sites.
--
-- citation_classes_by_day_daily (00651) looked each rollup row's site up in
-- up to four lists of sites, reading each list from its start for every row:
-- rows times sites. With 5,000 sites in the lists, 30 days took 57 seconds on
-- synthetic data, past the statement timeout.
--
-- It now adds a day's citations up per site first, and finds each site's
-- class once, through a join. The classes keep their order: a site in two
-- lists is yours, then a competitor's, then a gap, then social. The
-- arguments and the answer are unchanged.
--
-- A function only: no table, index or data changes.

create or replace function public.citation_classes_by_day_daily(
  p_brand_id   uuid,
  p_day_from   date,
  p_day_to     date,
  p_models     text[] default null,
  p_regions    text[] default null,
  p_topic_ids  uuid[] default null,
  p_yours      text[] default null,
  p_competitor text[] default null,
  p_gap        text[] default null,
  p_social     text[] default null
)
returns jsonb
language sql
stable
set search_path to 'public'
set work_mem to '64MB'
set jit to 'off'
as $function$
  with classes as materialized (
    select x.domain, min(x.rank) as rank
    from (
      select unnest(p_yours) as domain, 1 as rank
      union all
      select unnest(p_competitor), 2
      union all
      select unnest(p_gap), 3
      union all
      select unnest(p_social), 4
    ) x
    group by x.domain
  ),
  per_site as materialized (
    select d.day, d.domain, sum(d.citations)::bigint as citations
    from public.citation_domain_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day_from and p_day_to
      and (p_models    is null or d.model_used = any (p_models))
      and (p_regions   is null or d.region = any (p_regions))
      and (p_topic_ids is null or d.topic_id = any (p_topic_ids))
    group by d.day, d.domain
  ),
  sums as (
    select s.day,
           coalesce(sum(s.citations) filter (where c.rank = 1), 0)::bigint     as yours,
           coalesce(sum(s.citations) filter (where c.rank is null), 0)::bigint as earned,
           coalesce(sum(s.citations) filter (where c.rank = 4), 0)::bigint     as social,
           coalesce(sum(s.citations) filter (where c.rank = 2), 0)::bigint     as competitor,
           coalesce(sum(s.citations) filter (where c.rank = 3), 0)::bigint     as gap
    from per_site s
    left join classes c on c.domain = s.domain
    group by s.day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', s.day, 'yours', s.yours, 'earned', s.earned, 'social', s.social,
           'competitor', s.competitor, 'gap', s.gap) order by s.day), '[]'::jsonb)
  from sums s;
$function$;
