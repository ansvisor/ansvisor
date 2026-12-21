-- ============================================================================
-- 00651: Citations › Source classes, day by day
-- ============================================================================
-- Citations' Source classes card shows each class's share of the period's
-- citations (Yours, Earned, Social, Competitor, Gap). The owner's mockup
-- (21 Dec 2026) adds the same split as a 30-day stacked trend, so a brand
-- sees its own pages gain share week by week.
--
--   * citation_classes_by_day_daily(brand, day_from, day_to, models,
--     regions, topics, yours, competitor, gap, social): each day's citations
--     from citation_domain_daily, summed by class. The page classifies the
--     domains (classify.ts and Competitor Gaps decide, not SQL), so it sends
--     the domains of four classes; every other domain is Earned. Security
--     invoker: the rollup's row-level security decides what the caller sees,
--     as citations_domains_daily.
--
-- Schema and functions only (CLAUDE.md rule 2): nothing is stored or filled.

create or replace function public.citation_classes_by_day_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_yours text[] default null,
  p_competitor text[] default null,
  p_gap text[] default null,
  p_social text[] default null
)
returns jsonb
language sql
stable
set search_path to 'public'
set work_mem to '64MB'
as $$
  with per_day as (
    select d.day,
           case
             when d.domain = any (coalesce(p_yours, '{}')) then 'yours'
             when d.domain = any (coalesce(p_competitor, '{}')) then 'competitor'
             when d.domain = any (coalesce(p_gap, '{}')) then 'gap'
             when d.domain = any (coalesce(p_social, '{}')) then 'social'
             else 'earned'
           end as class,
           d.citations
    from public.citation_domain_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day_from and p_day_to
      and (p_models    is null or d.model_used = any (p_models))
      and (p_regions   is null or d.region = any (p_regions))
      and (p_topic_ids is null or d.topic_id = any (p_topic_ids))
  ),
  sums as (
    select day,
           coalesce(sum(citations) filter (where class = 'yours'), 0)::bigint as yours,
           coalesce(sum(citations) filter (where class = 'earned'), 0)::bigint as earned,
           coalesce(sum(citations) filter (where class = 'social'), 0)::bigint as social,
           coalesce(sum(citations) filter (where class = 'competitor'), 0)::bigint as competitor,
           coalesce(sum(citations) filter (where class = 'gap'), 0)::bigint as gap
    from per_day
    group by day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', s.day, 'yours', s.yours, 'earned', s.earned, 'social', s.social,
           'competitor', s.competitor, 'gap', s.gap) order by s.day), '[]'::jsonb)
  from sums s;
$$;

revoke all on function public.citation_classes_by_day_daily(
  uuid, date, date, text[], text[], uuid[], text[], text[], text[], text[]) from public, anon;
grant execute on function public.citation_classes_by_day_daily(
  uuid, date, date, text[], text[], uuid[], text[], text[], text[], text[])
  to authenticated, service_role;

comment on function public.citation_classes_by_day_daily(
  uuid, date, date, text[], text[], uuid[], text[], text[], text[], text[]) is
  'Citations › Source classes over time (00651): each day''s citations from citation_domain_daily summed by class; the caller sends the Yours, Competitor, Gap and Social domains, every other domain is Earned. Days without citations are left out.';
