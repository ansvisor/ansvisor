-- ============================================================================
-- 00664: Citations › Social: channels and Reddit communities (#3647)
-- ============================================================================
-- Citations gets a Social tab: the social and community channels AI answers
-- cite (Reddit, LinkedIn, TikTok, Instagram, Quora, Medium, X, Facebook,
-- YouTube, other communities), with each channel's 30-day trend and its share
-- of answers that name the brand against each competitor, and Reddit split by
-- community. The page maps domains and addresses to channels (the channel
-- list lives in web/src/lib/citations/social-channels.ts), so it sends the
-- domains of each channel.
--
--   * citation_social_channels_daily(brand, day_from, day_to, trend_from,
--     trend_to, channels, models, regions, topics, reddit_domains): from the
--     daily rollups only. Each channel's citations per day over the trend
--     window (citation_domain_daily); over the range, the answers citing it
--     (citation_domain_daily.results), those where the brand is present
--     (citation_gap_domain_daily.present_answers) and those naming each
--     competitor (citation_gap_competitor_daily.answers). With Reddit's
--     domains, each Reddit community's citations per day too, the community
--     read from the stored address (`/r/<name>/`, citation_url_daily joined
--     to citation_urls).
--   * citation_reddit_communities(brand, domains, date_from, date_to,
--     models, regions, prompts): per Reddit community, the answers citing one
--     of its addresses, those naming the brand and those naming each
--     competitor, from the answers of the range (the gap rollups are kept per
--     domain, not per address). Read only when the Communities view opens.
--
-- Both are security definer because citation_urls has no select policy, and
-- read nothing unless the caller can access the brand (can_access_brand) or
-- is the service role, whose callers check the brand first (00541).
--
-- Schema and functions only (CLAUDE.md rule 2): nothing is stored or filled.

create or replace function public.citation_social_channels_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date,
  p_trend_from date,
  p_trend_to date,
  p_channels jsonb,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_reddit_domains text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
as $$
declare
  result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with ch as (
    select c.key as channel, d.value as domain
    from jsonb_each(coalesce(p_channels, '{}'::jsonb)) c,
    lateral jsonb_array_elements_text(
      case when jsonb_typeof(c.value) = 'array' then c.value else '[]'::jsonb end
    ) d
  ),
  trend as (
    select ch.channel, x.day, sum(x.citations)::bigint as citations
    from public.citation_domain_daily x
    join ch on ch.domain = x.domain
    where x.brand_id = p_brand_id
      and x.day between p_trend_from and p_trend_to
      and (p_models    is null or x.model_used = any (p_models))
      and (p_regions   is null or x.region = any (p_regions))
      and (p_topic_ids is null or x.topic_id = any (p_topic_ids))
    group by ch.channel, x.day
  ),
  answers as (
    select ch.channel, sum(x.results)::bigint as answers
    from public.citation_domain_daily x
    join ch on ch.domain = x.domain
    where x.brand_id = p_brand_id
      and (p_day_from  is null or x.day >= p_day_from)
      and (p_day_to    is null or x.day <= p_day_to)
      and (p_models    is null or x.model_used = any (p_models))
      and (p_regions   is null or x.region = any (p_regions))
      and (p_topic_ids is null or x.topic_id = any (p_topic_ids))
    group by ch.channel
  ),
  brand as (
    select ch.channel, sum(g.present_answers)::bigint as answers
    from public.citation_gap_domain_daily g
    join ch on ch.domain = g.domain
    where g.brand_id = p_brand_id
      and (p_day_from  is null or g.day >= p_day_from)
      and (p_day_to    is null or g.day <= p_day_to)
      and (p_models    is null or g.model_used = any (p_models))
      and (p_regions   is null or g.region = any (p_regions))
      and (p_topic_ids is null or g.topic_id = any (p_topic_ids))
    group by ch.channel
  ),
  competitors as (
    select ch.channel, g.competitor_id, sum(g.answers)::bigint as answers
    from public.citation_gap_competitor_daily g
    join ch on ch.domain = g.domain
    where g.brand_id = p_brand_id
      and g.competitor_id is not null
      and (p_day_from  is null or g.day >= p_day_from)
      and (p_day_to    is null or g.day <= p_day_to)
      and (p_models    is null or g.model_used = any (p_models))
      and (p_regions   is null or g.region = any (p_regions))
      and (p_topic_ids is null or g.topic_id = any (p_topic_ids))
    group by ch.channel, g.competitor_id
  ),
  community_trend as (
    select s.community, s.day, sum(s.citations)::bigint as citations
    from (
      select lower(substring(lower(cu.url) from '^https?://[^/]+/r/([^/?#]+)')) as community,
             u.day, u.citations
      from public.citation_url_daily u
      join public.citation_urls cu on cu.id = u.url_id
      where p_reddit_domains is not null
        and u.brand_id = p_brand_id
        and cu.domain = any (p_reddit_domains)
        and u.day between p_trend_from and p_trend_to
        and (p_models    is null or u.model_used = any (p_models))
        and (p_regions   is null or u.region = any (p_regions))
        and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
    ) s
    where s.community is not null
    group by s.community, s.day
  )
  select jsonb_build_object(
    'days', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', t.channel, 'day', t.day, 'citations', t.citations) order by t.day, t.channel)
      from trend t), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', a.channel, 'answers', a.answers)) from answers a), '[]'::jsonb),
    'brand', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', b.channel, 'answers', b.answers)) from brand b), '[]'::jsonb),
    'competitors', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', c.channel, 'competitor_id', c.competitor_id, 'answers', c.answers))
      from competitors c), '[]'::jsonb),
    'community_days', coalesce((select jsonb_agg(jsonb_build_object(
        'community', r.community, 'day', r.day, 'citations', r.citations) order by r.day)
      from community_trend r), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function public.citation_social_channels_daily(
  uuid, date, date, date, date, jsonb, text[], text[], uuid[], text[]) from public, anon;
grant execute on function public.citation_social_channels_daily(
  uuid, date, date, date, date, jsonb, text[], text[], uuid[], text[])
  to authenticated, service_role;

comment on function public.citation_social_channels_daily(
  uuid, date, date, date, date, jsonb, text[], text[], uuid[], text[]) is
  'Citations › Social (00664, #3647): per channel (the caller sends each channel''s domains), citations per day over the trend window, and over the range the answers citing it, those where the brand is present and those naming each competitor, from the daily rollups. With Reddit''s domains, each community''s citations per day (/r/<name>/ in the stored address). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first. Anyone else reads null.';

create or replace function public.citation_reddit_communities(
  p_brand_id uuid,
  p_domains text[],
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_prompt_ids uuid[] default null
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
  result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;
  -- An end bound at or after now() excludes nothing, but it makes the
  -- planner estimate ~1 row for recent windows (as citation_gap_domains).
  if p_date_to >= now() then
    p_date_to := null;
  end if;

  with answers as materialized (
    select pr.id as rid,
           coalesce(pr.mention_count, 0) > 0 as named,
           pr.competitor_mentions
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_date_from  is null or pr.created_at >= p_date_from)
      and (p_date_to    is null or pr.created_at <= p_date_to)
      and (p_models     is null or pr.model_used = any (p_models))
      and (p_regions    is null or pr.region = any (p_regions))
      and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
  ),
  cited as materialized (
    select distinct s.rid, s.community
    from (
      select c.prompt_result_id as rid,
             lower(substring(lower(cu.url) from '^https?://[^/]+/r/([^/?#]+)')) as community
      from public.prompt_result_citations c
      join public.citation_urls cu on cu.id = c.url_id
      where c.brand_id = p_brand_id
        and cu.domain = any (coalesce(p_domains, '{}'))
        and c.prompt_result_id in (select rid from answers)
    ) s
    where s.community is not null
  ),
  per_community as (
    select ci.community,
           count(*)::bigint as answers,
           (count(*) filter (where a.named))::bigint as brand
    from cited ci
    join answers a on a.rid = ci.rid
    group by ci.community
  ),
  per_competitor as (
    select ci.community, x.e ->> 'competitor_id' as competitor_id,
           count(distinct ci.rid)::bigint as answers
    from cited ci
    join answers a on a.rid = ci.rid,
    lateral jsonb_array_elements(
      case when jsonb_typeof(a.competitor_mentions) = 'array'
           then a.competitor_mentions else '[]'::jsonb end
    ) x(e)
    where coalesce((x.e ->> 'mention_count')::numeric, 0) > 0
      and x.e ->> 'competitor_id' is not null
    group by ci.community, x.e ->> 'competitor_id'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'community', p.community,
           'answers', p.answers,
           'brand', p.brand,
           'competitors', coalesce((
             select jsonb_object_agg(pc.competitor_id, pc.answers)
             from per_competitor pc where pc.community = p.community), '{}'::jsonb)
         ) order by p.answers desc, p.community), '[]'::jsonb)
  into result
  from per_community p;

  return result;
end;
$$;

revoke all on function public.citation_reddit_communities(
  uuid, text[], timestamptz, timestamptz, text[], text[], uuid[]) from public, anon;
grant execute on function public.citation_reddit_communities(
  uuid, text[], timestamptz, timestamptz, text[], text[], uuid[])
  to authenticated, service_role;

comment on function public.citation_reddit_communities(
  uuid, text[], timestamptz, timestamptz, text[], text[], uuid[]) is
  'Citations › Social › Reddit communities (00664, #3647): per community (/r/<name>/ in the stored address, on the given Reddit domains), the answers of the range citing it, those naming the brand and those naming each competitor (by competitor id). Security definer, for a person who can access the brand (can_access_brand), and for the service role, whose callers check the brand first. Anyone else reads null.';

notify pgrst, 'reload schema';
