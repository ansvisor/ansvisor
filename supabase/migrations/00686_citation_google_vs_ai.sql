-- ============================================================================
-- 00686: Google vs AI, a page's Search Console figures beside its citations (#3481)
-- ============================================================================
-- "We rank on Google, so why doesn't ChatGPT cite us?" Citations › Google vs
-- AI answers it per page: Google's average position and clicks over 28 days,
-- and the tracked AI answers citing the page over the same days. Both sides
-- are already stored:
--
--   * gsc_page_stats (00181): Search Console by page and day, keyed by
--     lower(normalize_page_path(page)) in its page_key column;
--   * citation_url_daily (00118): each cited address's citations and citing
--     answers per day, platform, region and topic (ChatGPT Shopping left out).
--
-- citation_google_vs_ai returns one jsonb value for one brand:
--
--   * connected: whether a Search Console property is mapped to the brand;
--   * dayFrom / dayTo: 28 days ending on the latest day Search Console has
--     reported for the brand (Google reports about two days late), or null
--     before its first page rows arrive;
--   * google: per page key over the window, the address shown (the one with
--     the most impressions), clicks, impressions and the impression-weighted
--     average position, most clicks first (at most p_limit);
--   * cited: every address on the brand's own domains cited over the same
--     days under the page's filters, with its title, citations, citing
--     answers and platforms.
--
-- Checkout, login, legal and similar pages are left out on both sides, as
-- the AI Traffic Pages section (00178) and the nightly page detection leave
-- them out (server/src/lib/page-paths.js; a server test keeps the lists
-- equal).
--
-- The app keys the cited addresses as page_key is keyed, puts the two sides
-- together and labels each page (web/src/lib/citations/google-vs-ai.ts),
-- where it is unit-tested; this only reads. Security definer, as its
-- neighbours (00667): citation_urls has no member select policy.
--
-- Function only: no table, column or index, and nothing is filled, so it
-- applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.citation_google_vs_ai(
  p_brand_id  uuid,
  p_models    text[] default null,
  p_regions   text[] default null,
  p_topic_ids uuid[] default null,
  p_limit     integer default 2000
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
  v_connected boolean;
  v_day_to    date;
  v_day_from  date;
  -- The nightly detection's excluded segments (page-paths.js).
  v_excluded  text[] := array[
    'checkout', 'cart', 'basket', 'order', 'orders', 'order-confirmation',
    'confirmation', 'thank-you', 'thanks', 'payment', 'pay', 'login', 'signin',
    'sign-in', 'signup', 'sign-up', 'register', 'logout', 'account', 'my-account',
    'profile', 'dashboard', 'admin', 'wishlist', 'favorites', 'search', 'career',
    'careers', 'jobs', 'job', 'cookie-policy', 'privacy', 'privacy-policy', 'terms',
    'terms-of-service', 'legal', 'unsubscribe'
  ];
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select b.gsc_property is not null into v_connected
  from public.brands b
  where b.id = p_brand_id;

  select max(g.date) into v_day_to
  from public.gsc_page_stats g
  where g.brand_id = p_brand_id;

  if not coalesce(v_connected, false) or v_day_to is null then
    return jsonb_build_object(
      'connected', coalesce(v_connected, false),
      'dayFrom', null,
      'dayTo', null,
      'google', '[]'::jsonb,
      'cited', '[]'::jsonb
    );
  end if;

  v_day_from := v_day_to - 27;

  return jsonb_build_object(
    'connected', true,
    'dayFrom', v_day_from,
    'dayTo', v_day_to,
    'google', coalesce((
      with per_page as (
        select g.page_key,
               sum(g.clicks)::integer as clicks,
               sum(g.impressions)::integer as impressions,
               case when sum(g.impressions) > 0
                    then round((sum(g.position * g.impressions) / sum(g.impressions))::numeric, 1)
               end as position,
               (array_agg(g.page order by g.impressions desc, g.page))[1] as page
        from public.gsc_page_stats g
        where g.brand_id = p_brand_id
          and g.date between v_day_from and v_day_to
          and not (string_to_array(g.page_key, '/') && v_excluded)
        group by g.page_key
        having sum(g.impressions) > 0
        order by sum(g.clicks) desc, sum(g.impressions) desc, g.page_key
        limit greatest(least(p_limit, 5000), 1)
      )
      select jsonb_agg(jsonb_build_object(
               'key', p.page_key,
               'page', p.page,
               'clicks', p.clicks,
               'impressions', p.impressions,
               'position', p.position)
             order by p.clicks desc, p.impressions desc, p.page_key)
      from per_page p
    ), '[]'::jsonb),
    'cited', coalesce((
      with own as (
        select distinct lower(regexp_replace(regexp_replace(trim(bd.domain),
                 '^[a-z][a-z0-9+.-]*://', '', 'i'), '^www\.|[/:].*$', '', 'g')) as domain
        from public.brand_domains bd
        where bd.brand_id = p_brand_id
      ),
      per_url as (
        select u.url_id,
               sum(u.citations)::integer as citations,
               sum(u.results)::integer as answers,
               count(distinct u.platform) filter (where u.citations > 0)::integer as platforms
        from public.citation_url_daily u
        where u.brand_id = p_brand_id
          and u.day between v_day_from and v_day_to
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
        group by u.url_id
        having sum(u.citations) > 0
      )
      select jsonb_agg(jsonb_build_object(
               'url', cu.url,
               'title', cu.title,
               'citations', pu.citations,
               'answers', pu.answers,
               'platforms', pu.platforms)
             order by pu.citations desc, cu.url)
      from per_url pu
      join public.citation_urls cu on cu.id = pu.url_id
      where exists (
        select 1 from own o
        where o.domain <> ''
          and (cu.domain = o.domain or cu.domain like '%.' || o.domain)
      )
        and not (string_to_array(lower(public.normalize_page_path(cu.url)), '/') && v_excluded)
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.citation_google_vs_ai(uuid, text[], text[], uuid[], integer) is
  'Google vs AI (#3481): over the 28 days ending on the brand''s latest Search Console day, each page''s Google clicks, impressions and impression-weighted position (gsc_page_stats, by page_key) and every own-domain address cited in tracked answers (citation_url_daily), as one jsonb value. The app matches and labels the pages. Security definer, for a person who can access the brand (can_access_brand) and the service role. Anyone else reads null.';

revoke execute on function public.citation_google_vs_ai(uuid, text[], text[], uuid[], integer)
  from public, anon;
grant execute on function public.citation_google_vs_ai(uuid, text[], text[], uuid[], integer)
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
