-- ============================================================================
-- 00667: citation decay, the cited pages AI answers stopped citing (#3648)
-- ============================================================================
-- Citations › Decay lists the pages whose citations fell over the period: the
-- day they peaked, the last day they were cited and how fast they declined.
-- Everything it needs is already stored a brand-day at a time (00118):
--
--   * citation_url_daily: each page's citations per day, platform, region
--     and topic;
--   * citation_result_daily: the answers per day in the same buckets, so a
--     day without a tracking run reads as "no run" rather than as zero.
--
-- citation_url_decay returns, for one brand over [p_day_from, p_day_to] and
-- the page's filters, the answers of each day and, for every page cited at
-- least p_min_citations times, the days it was cited and how often. The rule
-- that decides which pages decayed runs in the app (web/src/lib/citations/
-- decay.ts), where it is unit-tested; this only reads. One jsonb value, so
-- PostgREST's 1000-row cap never cuts a large brand's pages.
--
-- Function only: no table, column or index, and nothing is filled, so it
-- applies in seconds. Safe to run twice.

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
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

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
      with per_day as (
        select u.url_id, u.day, sum(u.citations)::integer as citations
        from public.citation_url_daily u
        where u.brand_id = p_brand_id
          and u.day between p_day_from and p_day_to
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
        group by u.url_id, u.day
      ),
      per_url as materialized (
        select p.url_id,
               sum(p.citations)::integer as total,
               array_agg(p.day order by p.day) as days,
               array_agg(p.citations order by p.day) as counts
        from per_day p
        group by p.url_id
        having sum(p.citations) >= greatest(p_min_citations, 1)
        order by sum(p.citations) desc, p.url_id
        limit greatest(least(p_limit, 5000), 1)
      )
      select jsonb_agg(jsonb_build_object(
               'url', cu.url,
               'domain', cu.domain,
               'title', cu.title,
               'days', to_jsonb(pu.days),
               'counts', to_jsonb(pu.counts))
             order by pu.total desc, pu.url_id)
      from per_url pu
      join public.citation_urls cu on cu.id = pu.url_id
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer) is
  'Citation decay (#3648): the answers per day over [p_day_from, p_day_to] and, for every page cited at least p_min_citations times (the top p_limit), its cited days and daily citations, from the daily rollups (00118), as one jsonb value. The decline rule runs in the app. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  from public, anon;
grant execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
