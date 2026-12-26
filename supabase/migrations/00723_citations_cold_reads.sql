-- Citations' opening read and Competitor Gaps, for a brand cited from thousands
-- of sites.
--
-- citations_domains_daily (00118) and citations_urls_daily (00426) listed each
-- site's and URL's platforms with array_agg(distinct …), which sorts every
-- rollup row of the window, by the site's name for the domains. They now add
-- the rows up per site (or URL) and platform first, by hashing, and list the
-- platforms from those few rows. The arguments and the answers are unchanged.
--
-- Competitor Gaps read citation_gap_competitor_daily twice, once for the gap
-- list's competitor names and once for each competitor's sources, compared
-- every site with every one of the brand's and its competitors' domains, and
-- sent a row for every site, which PostgREST cuts at 1,000: a brand with more
-- third-party sites got its gap list from whichever 1,000 came first.
-- citation_gaps_daily_json reads the table once, finds the excluded sites
-- through a join, and returns only what the tab shows, as one value. The app
-- reads the row functions as before until it is there; they stay.
--
-- Functions only: no table, index or data changes.

create or replace function public.citations_domains_daily(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null
) returns table(domain text, total_citations bigint, results_citing bigint, models text[])
language plpgsql
stable
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
#variable_conflict use_column
begin
  return query
  with per_model as (
    -- Sorted by byte, which is quicker than by the language's rules; nothing
    -- shows this order.
    select d.domain collate "C" as dm,
           coalesce(d.model_used, d.platform) as m,
           sum(d.citations) as tc,
           sum(d.results) as rc
    from public.citation_domain_daily d
    where d.brand_id = p_brand_id
      and (p_day_from  is null or d.day >= p_day_from)
      and (p_day_to    is null or d.day <= p_day_to)
      and (p_models    is null or d.model_used = any(p_models))
      and (p_regions   is null or d.region = any(p_regions))
      and (p_topic_ids is null or d.topic_id = any(p_topic_ids))
    group by 1, 2
  )
  select p.dm, sum(p.tc)::bigint, sum(p.rc)::bigint, array_agg(p.m order by p.m)
  from per_model p
  group by p.dm
  order by 2 desc;
end;
$$;

create or replace function public.citations_urls_daily(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_limit integer default 2000,
  p_domains text[] default null,
  p_exclude_domains text[] default null
) returns table(url text, domain text, title text, total_citations bigint,
                results_citing bigint, models text[], total_urls bigint)
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
#variable_conflict use_column
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return;
  end if;

  return query
  with agg as (
    select u.url_id as uid,
           sum(u.citations)::bigint as tc,
           sum(u.results)::bigint as rc
    from public.citation_url_daily u
    where u.brand_id = p_brand_id
      and (p_day_from  is null or u.day >= p_day_from)
      and (p_day_to    is null or u.day <= p_day_to)
      and (p_models    is null or u.model_used = any(p_models))
      and (p_regions   is null or u.region = any(p_regions))
      and (p_topic_ids is null or u.topic_id = any(p_topic_ids))
    group by u.url_id
  ),
  include_ids as (
    select cu.id from public.citation_urls cu
    where p_domains is not null and cu.domain = any(p_domains)
  ),
  exclude_ids as (
    select cu.id from public.citation_urls cu
    where p_exclude_domains is not null and cu.domain = any(p_exclude_domains)
  ),
  scoped as materialized (
    select a.*
    from agg a
    where (p_domains is null
           or exists (select 1 from include_ids i where i.id = a.uid))
      and (p_exclude_domains is null
           or not exists (select 1 from exclude_ids e where e.id = a.uid))
  ),
  top as materialized (
    select * from scoped order by tc desc, uid limit p_limit
  ),
  -- The platforms of the URLs listed, not of every URL in the window.
  top_models as (
    select x.uid, array_agg(x.m order by x.m) as ms
    from (
      select distinct u.url_id as uid, coalesce(u.model_used, u.platform) as m
      from public.citation_url_daily u
      where u.brand_id = p_brand_id
        and (p_day_from  is null or u.day >= p_day_from)
        and (p_day_to    is null or u.day <= p_day_to)
        and (p_models    is null or u.model_used = any(p_models))
        and (p_regions   is null or u.region = any(p_regions))
        and (p_topic_ids is null or u.topic_id = any(p_topic_ids))
        and u.url_id in (select t.uid from top t)
    ) x
    group by x.uid
  )
  select cu.url, cu.domain, cu.title, t.tc, t.rc, tm.ms,
         (select count(*)::bigint from scoped)
  from top t
  join top_models tm on tm.uid = t.uid
  join public.citation_urls cu on cu.id = t.uid
  order by t.tc desc;
end;
$$;

create or replace function public.citation_gaps_daily_json(
  p_brand_id uuid,
  p_brand_domains text[],
  p_competitor_domains text[],
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_min_answers integer default 2,
  p_limit integer default 100,
  p_names integer default 6
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
#variable_conflict use_column
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return (
  with sums as materialized (
    select d.domain collate "C" as dm,
           sum(d.gap_answers)::bigint as ga,
           sum(d.gap_strength) as gs,
           sum(d.present_answers)::bigint as pa
    from public.citation_gap_domain_daily d
    where d.brand_id = p_brand_id
      and (p_day_from  is null or d.day >= p_day_from)
      and (p_day_to    is null or d.day <= p_day_to)
      and (p_models    is null or d.model_used = any(p_models))
      and (p_regions   is null or d.region = any(p_regions))
      and (p_topic_ids is null or d.topic_id = any(p_topic_ids))
    group by d.domain
  ),
  -- The brand's and its competitors' own sites, with their subdomains: each
  -- site's name, and what follows each of its dots, looked up in the lists.
  own as materialized (
    select unnest(p_brand_domains) as dm
    union
    select unnest(p_competitor_domains)
  ),
  excluded as materialized (
    select s.dm
    from sums s
    cross join lateral (select string_to_array(s.dm, '.') as parts) l
    cross join lateral generate_series(1, cardinality(l.parts)) i
    where array_to_string(l.parts[i:], '.') in (select o.dm from own o where o.dm is not null)
    group by s.dm
  ),
  -- Third-party sites, numbered: the numbers group faster than the names.
  sites as materialized (
    select (row_number() over ())::int as sid, s.*
    from sums s
    where not exists (select 1 from excluded e where e.dm = s.dm)
  ),
  rivals as materialized (
    select (row_number() over ())::int as rid, co.id::text as cid,
           coalesce(nullif(trim(co.name), ''), 'Competitor') as cname
    from public.competitors co
    where co.brand_id = p_brand_id
  ),
  -- Each competitor's answers per site, read once for both lists below. An
  -- answer that names a competitor is a gap or has the brand, so each of
  -- these sites is among the ones above.
  feeds as materialized (
    select s.sid, r.rid,
           -- As the answer gave it, for a competitor no longer the brand's.
           case when r.rid is null then c.competitor_name end as old_name,
           sum(c.answers)::bigint as af,
           sum(c.strength) as st,
           bool_or(c.gap_answers > 0) as in_gap
    from public.citation_gap_competitor_daily c
    -- distinct on tells the planner a name comes once, so it hashes this
    -- short list and not the rollup.
    join (select distinct on (t.dm) t.dm, t.sid from sites t) s on s.dm = c.domain
    left join rivals r on r.cid = c.competitor_id
    where c.brand_id = p_brand_id
      and (p_day_from  is null or c.day >= p_day_from)
      and (p_day_to    is null or c.day <= p_day_to)
      and (p_models    is null or c.model_used = any(p_models))
      and (p_regions   is null or c.region = any(p_regions))
      and (p_topic_ids is null or c.topic_id = any(p_topic_ids))
    group by 1, 2, 3
  ),
  gap_sites as materialized (
    select s.sid, s.dm, s.ga, floor(s.gs * 1000 + 0.5) / 1000 as strength
    from sites s
    where s.pa = 0 and s.ga >= p_min_answers
    order by 4 desc, 3 desc, 2
    limit p_limit
  ),
  -- The competitors named in the gap answers citing each listed site.
  gap_names as (
    select n.sid, array_agg(n.cname order by n.cname) as names
    from (
      select distinct f.sid, coalesce(r.cname, f.old_name) as cname
      from feeds f
      left join rivals r on r.rid = f.rid
      where f.in_gap and f.sid in (select g.sid from gap_sites g)
    ) n
    group by n.sid
  ),
  -- Each current competitor's strongest sites.
  sources as (
    select x.*
    from (
      select f.rid, f.sid, f.af, floor(f.st * 1000 + 0.5) / 1000 as strength,
             rank() over (partition by f.rid
                          order by floor(f.st * 1000 + 0.5) desc, f.af desc) as place
      from feeds f
      where f.rid is not null
    ) x
    where x.place <= p_limit
  ),
  named_sources as (
    select r.cid, s.dm, s.pa > 0 as in_ours, x.af, x.strength,
           row_number() over (partition by x.rid order by x.place, s.dm) as place
    from sources x
    join rivals r on r.rid = x.rid
    join sites s on s.sid = x.sid
  ),
  totals as (
    select coalesce(sum(r.answers), 0)::bigint as total_answers,
           coalesce(sum(r.present_answers), 0)::bigint as our_answer_count
    from public.citation_result_daily r
    where r.brand_id = p_brand_id
      and (p_day_from  is null or r.day >= p_day_from)
      and (p_day_to    is null or r.day <= p_day_to)
      and (p_models    is null or r.model_used = any(p_models))
      and (p_regions   is null or r.region = any(p_regions))
      and (p_topic_ids is null or r.topic_id = any(p_topic_ids))
  )
  select jsonb_build_object(
    'total_answers', t.total_answers,
    'our_answer_count', t.our_answer_count,
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'domain', g.dm, 'competitor_answers', g.ga, 'strength', g.strength,
               'competitor_names', coalesce(to_jsonb(n.names[1:p_names]), '[]'::jsonb))
             order by g.strength desc, g.ga desc, g.dm)
      from gap_sites g
      left join gap_names n on n.sid = g.sid), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
               'competitor_id', s.cid, 'domain', s.dm, 'answers_feeding', s.af,
               'strength', s.strength, 'appears_in_ours', s.in_ours)
             order by s.cid, s.place)
      from named_sources s
      where s.place <= p_limit), '[]'::jsonb))
  from totals t
  );
end;
$$;

revoke execute on function public.citation_gaps_daily_json(
  uuid, text[], text[], date, date, text[], text[], uuid[], integer, integer, integer) from public, anon;
grant execute on function public.citation_gaps_daily_json(
  uuid, text[], text[], date, date, text[], text[], uuid[], integer, integer, integer) to authenticated, service_role;

comment on function public.citation_gaps_daily_json(
  uuid, text[], text[], date, date, text[], text[], uuid[], integer, integer, integer) is
  'Citations'' Competitor Gaps from the daily rollups as one JSON value (00723): the answers scanned, the strongest gap sites with the competitors named there, and each current competitor''s strongest sources. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

notify pgrst, 'reload schema';
