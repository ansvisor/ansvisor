-- ============================================================================
-- 00783: Citations › Change › Rising: a platform that cites more is no rise
-- ============================================================================
-- An AI platform changes how many pages it cites in an answer: ChatGPT went
-- from about 3 to 12 in a day. Every page it cites then looked like rising.
-- A page's citations now are counted at the platform's level of the week
-- before ('level'): with three times the citations a platform's own, each
-- counts for a third. The rule reads 'level' (web/src/lib/citations/rise.ts);
-- the numbers shown stay the ones counted. The rest is as in 00782.
--
-- A function only, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.citation_url_rise(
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
  v_days jsonb;
  v_last date[];
  v_prev date;
  v_now  date;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'answers', d.answers) order by d.day), '[]'::jsonb),
         (array_agg(d.day order by d.day desc) filter (where d.answers > 0))[1:14]
    into v_days, v_last
  from (
    select r.day, sum(r.answers)::integer as answers
    from public.citation_result_daily r
    where r.brand_id = p_brand_id
      and r.day between p_day_from and p_day_to
      and (p_models    is null or r.model_used = any (p_models))
      and (p_regions   is null or r.region = any (p_regions))
      and (p_topic_ids is null or r.topic_id = any (p_topic_ids))
    group by r.day
  ) d;

  -- Two weeks of tracking days, apart.
  if coalesce(array_length(v_last, 1), 0) < 14 then
    return jsonb_build_object('days', v_days, 'prev_from', null, 'now_from', null,
                              'prev_answers', 0, 'now_answers', 0, 'urls', '[]'::jsonb);
  end if;
  v_now  := v_last[7];
  v_prev := v_last[14];

  return (
    with asked as (
      select pr.id, pr.platform, (pr.created_at at time zone 'utc')::date as day,
             bool_or((pr.created_at at time zone 'utc')::date >= v_now) over w as in_now,
             bool_or((pr.created_at at time zone 'utc')::date <  v_now) over w as in_prev
      from public.prompt_results pr
      where pr.brand_id = p_brand_id
        and pr.created_at >= v_prev::timestamp at time zone 'utc'
        and pr.created_at <  (p_day_to + 1)::timestamp at time zone 'utc'
        and pr.prompt_id is not null
        and pr.platform <> 'chatgpt-shopping'
        and (p_models    is null or pr.model_used = any (p_models))
        and (p_regions   is null or pr.region = any (p_regions))
        and (p_topic_ids is null or pr.prompt_id in (
              select p.id from public.prompts p where p.topic_id = any (p_topic_ids)))
      window w as (partition by pr.prompt_id, pr.platform, pr.region)
    ),
    same as materialized (
      select a.id, a.platform, a.day from asked a where a.in_now and a.in_prev
    ),
    recent as materialized (
      select c.url_id, s.day, s.platform, count(*)::integer as citations
      from public.prompt_result_citations c
      join same s on s.id = c.prompt_result_id
      where c.brand_id = p_brand_id
        and c.created_at >= v_prev::timestamp at time zone 'utc'
        and c.created_at <  (p_day_to + 1)::timestamp at time zone 'utc'
      group by c.url_id, s.day, s.platform
    ),
    -- How much of a platform's citations now it would have given the week
    -- before: 1, or less when it cites more pages an answer than it did.
    share as materialized (
      select r.platform,
             least(1, coalesce(sum(r.citations) filter (where r.day < v_now), 0)::numeric
                      / nullif(sum(r.citations) filter (where r.day >= v_now), 0)) as kept
      from recent r
      group by r.platform
    ),
    recent_urls as materialized (
      select r.url_id,
             coalesce(sum(r.citations) filter (where r.day >= v_now), 0)::integer as now,
             coalesce(sum(r.citations) filter (where r.day <  v_now), 0)::integer as prev,
             coalesce(sum(r.citations * sh.kept) filter (where r.day >= v_now), 0) as level
      from recent r
      join share sh on sh.platform = r.platform
      group by r.url_id
    ),
    earlier_urls as materialized (
      select u.url_id
      from public.citation_url_daily u
      where u.brand_id = p_brand_id
        and u.day >= p_day_from and u.day < v_prev
        and (p_models    is null or u.model_used = any (p_models))
        and (p_regions   is null or u.region = any (p_regions))
        and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
      group by u.url_id
    ),
    -- Every address with the page it names (00780).
    addresses as materialized (
      select cu.id, cu.url, cu.domain, cu.title,
             coalesce(ru.now, 0) as now, coalesce(ru.prev, 0) as prev,
             coalesce(ru.level, 0) as level,
             public.citation_page_key(cu.url) collate "C" as page_key
      from (select url_id from recent_urls union select url_id from earlier_urls) x
      join public.citation_urls cu on cu.id = x.url_id
      left join recent_urls ru on ru.url_id = x.url_id
    ),
    top_pages as materialized (
      select a.page_key, sum(a.now - a.prev) as gained, sum(a.level) as level
      from addresses a
      group by a.page_key
      having sum(a.level) >= greatest(p_min_citations, 1)
         and sum(a.level) >= 2 * sum(a.prev)
      order by sum(a.now - a.prev) desc, a.page_key
      limit greatest(least(p_limit, 5000), 1)
    ),
    page_urls as materialized (
      select a.*, tp.gained
      from top_pages tp
      join addresses a on a.page_key = tp.page_key
    ),
    per_day as (
      select x.page_key, x.day, sum(x.citations)::integer as citations
      from (
        select pu.page_key, r.day, r.citations
        from recent r
        join page_urls pu on pu.id = r.url_id
        union all
        select pu.page_key, u.day, u.citations
        from public.citation_url_daily u
        join page_urls pu on pu.id = u.url_id
        where u.brand_id = p_brand_id
          and u.day >= p_day_from and u.day < v_prev
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
      ) x
      group by x.page_key, x.day
    ),
    per_page as (
      select p.page_key,
             array_agg(p.day order by p.day) as days,
             array_agg(p.citations order by p.day) as counts
      from per_day p
      group by p.page_key
    ),
    -- The addresses cited in the two weeks, for the page's details.
    page_ids as (
      select r.page_key, jsonb_agg(r.id order by r.place) as ids
      from (
        select pu.page_key, pu.id,
               row_number() over (partition by pu.page_key
                                  order by pu.now + pu.prev desc, pu.id) as place
        from page_urls pu
        where pu.now + pu.prev > 0
      ) r
      where r.place <= 500
      group by r.page_key
    ),
    -- The page as it is shown: its most cited address, without a tag.
    shown as (
      select distinct on (a.page_key)
             a.page_key, a.gained, public.citation_page_url(a.url) as url, a.domain, a.title
      from page_urls a
      order by a.page_key, a.url ~ '#:~:|[?&]utm_', a.now + a.prev desc, a.id
    )
    select jsonb_build_object(
      'days', v_days,
      'prev_from', v_prev,
      'now_from', v_now,
      'prev_answers', (select count(*) from same s where s.day <  v_now),
      'now_answers',  (select count(*) from same s where s.day >= v_now),
      'urls', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'url', s.url,
                 'domain', s.domain,
                 'title', s.title,
                 'url_ids', pi.ids,
                 'days', to_jsonb(pp.days),
                 'counts', to_jsonb(pp.counts),
                 'level', round(tp.level, 1))
               order by s.gained desc, s.page_key)
        from per_page pp
        join shown s on s.page_key = pp.page_key
        join top_pages tp on tp.page_key = pp.page_key
        join page_ids pi on pi.page_key = pp.page_key
      ), '[]'::jsonb))
  );
end;
$$;

revoke execute on function public.citation_url_rise(uuid, date, date, text[], text[], uuid[], integer, integer)
  from public, anon;
grant execute on function public.citation_url_rise(uuid, date, date, text[], text[], uuid[], integer, integer)
  to authenticated, service_role;
