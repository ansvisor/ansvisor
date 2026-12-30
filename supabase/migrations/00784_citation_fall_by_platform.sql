-- ============================================================================
-- 00784: Citations › Change › Falling: a platform that cites less is no fall
-- ============================================================================
-- An AI platform changes how many pages it cites in an answer: Gemini halved
-- them in a day, and Google's AI answers began to name the site in place of
-- the page. Every page they cite then looked like falling, here and in the
-- Action Center's "stopped being cited". Next to a page's citations a day
-- ('counts') the read now gives them at the platform's level of the latest 7
-- tracking days ('levels'): with half the links a platform's own, each earlier
-- citation counts for half. Links to a site and to a page are compared apart.
-- The rule reads 'levels' (web/src/lib/citations/decay.ts and its copy in
-- server/src/lib/citations/decay.js); the numbers shown stay the ones counted.
-- The rest is as in 00781. The opposite case, rising, is 00783.
--
-- A function only, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.citation_url_decay(
  p_brand_id      uuid,
  p_day_from      date,
  p_day_to        date,
  p_models        text[] default null,
  p_regions       text[] default null,
  p_topic_ids     uuid[] default null,
  p_min_citations integer default 5,
  p_limit         integer default 1000
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_now date;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- The first of the latest 7 tracking days (days with an answer).
  select min(d.day) into v_now
  from (
    select r.day
    from public.citation_result_daily r
    where r.brand_id = p_brand_id
      and r.day between p_day_from and p_day_to
      and (p_models    is null or r.model_used = any (p_models))
      and (p_regions   is null or r.region = any (p_regions))
      and (p_topic_ids is null or r.topic_id = any (p_topic_ids))
    group by r.day
    having sum(r.answers) > 0
    order by r.day desc
    limit 7
  ) d;

  return jsonb_build_object(
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'answers', d.answers) order by d.day)
      from (
        select r.day, sum(r.answers)::integer as answers
        from public.citation_result_daily r
        where r.brand_id = p_brand_id
          and r.day between p_day_from and p_day_to
          and (p_models    is null or r.model_used = any (p_models))
          and (p_regions   is null or r.region = any (p_regions))
          and (p_topic_ids is null or r.topic_id = any (p_topic_ids))
        group by r.day
      ) d
    ), '[]'::jsonb),
    'urls', coalesce((
      with cited as materialized (
        select u.url_id, u.day, coalesce(u.platform, '') as platform,
               sum(u.citations)::integer as citations
        from public.citation_url_daily u
        where u.brand_id = p_brand_id
          and u.day between p_day_from and p_day_to
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
        group by u.url_id, u.day, coalesce(u.platform, '')
      ),
      per_url as materialized (
        select c.url_id, sum(c.citations)::integer as citations
        from cited c
        group by c.url_id
      ),
      -- Every address with the page it names.
      addresses as materialized (
        select cu.id, cu.url, cu.domain, cu.title, t.citations,
               k.page_key, k.page_key !~ '[/?]' as site
        from per_url t
        join public.citation_urls cu on cu.id = t.url_id
        cross join lateral (select public.citation_page_key(cu.url) collate "C" as page_key) k
      ),
      -- What each platform cites in a day: its answers, and its links to sites
      -- (a bare address) and to pages, apart.
      answered as materialized (
        select r.day, coalesce(r.platform, '') as platform, sum(r.answers)::numeric as answers
        from public.citation_result_daily r
        where r.brand_id = p_brand_id
          and r.day between p_day_from and p_day_to
          and (p_models    is null or r.model_used = any (p_models))
          and (p_regions   is null or r.region = any (p_regions))
          and (p_topic_ids is null or r.topic_id = any (p_topic_ids))
        group by r.day, coalesce(r.platform, '')
      ),
      linked as materialized (
        select c.day, c.platform, a.site, sum(c.citations)::numeric as links
        from cited c
        join addresses a on a.id = c.url_id
        group by c.day, c.platform, a.site
      ),
      -- The platform in the latest 7 tracking days: links per answer, null
      -- when it gave no answer. Judged once it gave 100 links before them.
      latest as (
        select l.platform, l.site,
               (select sum(w.answers) from answered w
                where w.platform = l.platform and w.day >= v_now) as answers,
               coalesce(sum(l.links) filter (where l.day >= v_now), 0) as links,
               coalesce(sum(l.links) filter (where l.day < v_now), 0) >= 100 as judged
        from linked l
        group by l.platform, l.site
      ),
      -- How much of a day's citations the platform would give now: 1, or less
      -- when it cites fewer sites or pages an answer than it did that day.
      share as materialized (
        select l.day, l.platform, l.site,
               case
                 when l.day >= v_now then 1
                 when n.answers is null then 0
                 when not n.judged or w.answers is null then 1
                 else least(1, (n.links / nullif(n.answers, 0)) / nullif(l.links / nullif(w.answers, 0), 0))
               end as kept
        from linked l
        join latest n on n.platform = l.platform and n.site = l.site
        left join answered w on w.day = l.day and w.platform = l.platform
      ),
      top_pages as materialized (
        select a.page_key, sum(a.citations)::integer as total
        from addresses a
        group by a.page_key
        having sum(a.citations) >= greatest(p_min_citations, 1)
        order by sum(a.citations) desc, a.page_key
        limit greatest(least(p_limit, 5000), 1)
      ),
      page_urls as materialized (
        select a.*, tp.total
        from top_pages tp
        join addresses a on a.page_key = tp.page_key
      ),
      -- The days of the listed pages only.
      per_day as (
        select pu.page_key, c.day, sum(c.citations)::integer as citations,
               round(sum(c.citations * coalesce(s.kept, 1)), 2) as level
        from cited c
        join page_urls pu on pu.id = c.url_id
        join share s on s.day = c.day and s.platform = c.platform and s.site = pu.site
        group by pu.page_key, c.day
      ),
      per_page as (
        select p.page_key,
               array_agg(p.day order by p.day) as days,
               array_agg(p.citations order by p.day) as counts,
               array_agg(p.level order by p.day) as levels
        from per_day p
        group by p.page_key
      ),
      -- Its addresses, for the page's details (citation_url_decay_detail): the
      -- most cited ones, as platforms can add hundreds of tags to a page.
      page_ids as (
        select r.page_key, jsonb_agg(r.id order by r.place) as ids
        from (
          select pu.page_key, pu.id,
                 row_number() over (partition by pu.page_key
                                    order by pu.citations desc, pu.id) as place
          from page_urls pu
        ) r
        where r.place <= 500
        group by r.page_key
      ),
      -- The page as it is shown: its most cited address, without a tag.
      shown as (
        select distinct on (a.page_key)
               a.page_key, a.total, public.citation_page_url(a.url) as url, a.domain, a.title
        from page_urls a
        order by a.page_key, a.url ~ '#:~:|[?&]utm_', a.citations desc, a.id
      )
      select jsonb_agg(jsonb_build_object(
               'url', s.url,
               'domain', s.domain,
               'title', s.title,
               'url_ids', pi.ids,
               'days', to_jsonb(pp.days),
               'counts', to_jsonb(pp.counts),
               'levels', to_jsonb(pp.levels))
             order by s.total desc, s.page_key)
      from per_page pp
      join shown s on s.page_key = pp.page_key
      join page_ids pi on pi.page_key = pp.page_key
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  from public, anon;
grant execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
