-- ============================================================================
-- 00657: the sites AI cites per topic, for the Topics tab's Map (#3476)
-- ============================================================================
-- Prompts › Topics gets a Map view: topics, their prompts and the sites AI
-- cites for them. The citations per topic and site are already summed by day
-- in citation_domain_daily (00118), which carries topic_id. This function
-- reads that rollup for a day range and keeps each topic's top sites, so the
-- page gets at most p_per_topic rows a topic instead of one row per day,
-- model, region and site.
--
-- SECURITY INVOKER (the default): the rollup's own row rule limits it to the
-- caller's organization. STABLE: a read, which the web app's subscription
-- guard reads from here.
--
-- A function only; it fills nothing, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.topic_map_domains(
  p_brand_id  uuid,
  p_day_from  date default null,
  p_day_to    date default null,
  p_per_topic integer default 10
) returns table(topic_id uuid, domain text, citations bigint)
language sql
stable
set search_path to 'public'
as $$
  with sums as (
    select d.topic_id, d.domain, sum(d.citations)::bigint as citations
    from public.citation_domain_daily d
    where d.brand_id = p_brand_id
      and d.topic_id is not null
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to   is null or d.day <= p_day_to)
    group by d.topic_id, d.domain
  ), ranked as (
    select s.*, row_number() over (
      partition by s.topic_id order by s.citations desc, s.domain
    ) as rn
    from sums s
  )
  select r.topic_id, r.domain, r.citations
  from ranked r
  where r.rn <= greatest(1, least(coalesce(p_per_topic, 10), 50))
  order by r.topic_id, r.citations desc, r.domain;
$$;

revoke execute on function public.topic_map_domains(uuid, date, date, integer) from public, anon;
grant execute on function public.topic_map_domains(uuid, date, date, integer) to authenticated, service_role;

comment on function public.topic_map_domains(uuid, date, date, integer) is
  'Each topic''s top sites by citations over a day range, from citation_domain_daily (Topics › Map, #3476).';
