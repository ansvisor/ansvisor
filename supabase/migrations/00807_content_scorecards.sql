-- What a published page earned 30, 60 and 90 days after it went live (#4263).
--
-- Content > Library's Published tab says for each page whether it gained
-- since it was published, and opens its scorecard. Unlike the editor's Live
-- page tab (content_page_impact 00209, content_page_results 00210,
-- content_page_conversions 00287, last defined in 00435), whose windows end
-- yesterday, these are counted from the day the page went live, D, in whole
-- UTC days:
--
--   before: D-30 … D-1     30: D+1 … D+30     60: D+31 … D+60     90: D+61 … D+90
--
-- D itself is in none of them. A window is read once its last day is over.
--
--   * content_scorecards(brand): one row per published page for the list, with
--     its citations in its latest finished window and before. One call for all
--     of them: the pages' own citations are found from their addresses
--     (prompt_result_citations_url_brand_idx), so it costs what those pages
--     were cited, not what the brand tracks.
--   * content_draft_scorecard(draft): one page's figures in every finished
--     window, by the Live page tab's own rules (own domains, page key,
--     ChatGPT Shopping left out, the snippet or Analytics for a day's visits
--     but never both), with its orders, revenue and conversions.
--
-- Both say how many answers were tracked in each window (citation_result_daily)
-- and since when each source has data, so the app never reads a window without
-- data as zero. Neither gives a verdict: web/src/lib/content/scorecard.ts does.
--
-- No parallel workers: normalize_page_path can't run in one (00705).
--
-- Security definer with brand access, as the functions above. Functions only:
-- nothing is stored or filled, so it applies in seconds.

set lock_timeout = '5s';

create or replace function public.content_scorecards(p_brand_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
set max_parallel_workers_per_gather to 0
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_domains text[];
  v_result jsonb;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  select coalesce(array_agg(distinct lower(regexp_replace(bd.domain, '^www\.', ''))), '{}')
  into v_domains
  from public.brand_domains bd
  where bd.brand_id = p_brand_id;

  with pages as materialized (
    select
      p.*,
      case
        when p.day is null or not p.on_domain then null
        when v_today > p.day + 90 then 90
        when v_today > p.day + 60 then 60
        when v_today > p.day + 30 then 30
      end as stage
    from (
      select
        d.id,
        d.method,
        case when d.published_url is not null
          then (d.published_at at time zone 'utc')::date end as day,
        lower(public.normalize_page_path(d.published_url)) as page_key,
        coalesce(regexp_replace(
          lower(substring(d.published_url from '^[a-zA-Z]+://([^/:?#]+)')), '^www\.', ''
        ) = any (v_domains), false) as on_domain
      from public.content_drafts d
      where d.brand_id = p_brand_id
        and d.status = 'published'
        and d.archived_at is null
      order by d.updated_at desc
      -- As many as the Library lists.
      limit 500
    ) p
  ),
  bounds as (
    select min(day) - 30 as first_day, max(day + stage) as last_day
    from pages where stage is not null
  ),
  urls as materialized (
    select cu.id, lower(public.normalize_page_path(cu.url)) as page_key
    from public.citation_urls cu
    where cu.domain = any (v_domains)
      and lower(public.normalize_page_path(cu.url)) in (
        select page_key from pages where stage is not null
      )
  ),
  cited as materialized (
    select u.page_key, (c.created_at at time zone 'utc')::date as day, count(*) as n
    from bounds b
    cross join urls u
    -- Each address on its own (offset 0): left to choose, the planner reads
    -- every citation the brand has in the range instead.
    cross join lateral (
      select prc.prompt_result_id, prc.created_at
      from public.prompt_result_citations prc
      where prc.url_id = u.id
        and prc.brand_id = p_brand_id
        and prc.created_at >= b.first_day::timestamp at time zone 'utc'
        and prc.created_at < (b.last_day + 1)::timestamp at time zone 'utc'
      offset 0
    ) c
    join public.prompt_results pr
      on pr.id = c.prompt_result_id
     and pr.platform is distinct from 'chatgpt-shopping'
    group by 1, 2
  ),
  cites as (
    select p.id,
      coalesce(sum(c.n) filter (where c.day > p.day), 0) as cur,
      coalesce(sum(c.n) filter (where c.day < p.day), 0) as prev
    from pages p
    join cited c on c.page_key = p.page_key
     and (c.day between p.day - 30 and p.day - 1
       or c.day between p.day + p.stage - 29 and p.day + p.stage)
    where p.stage is not null
    group by p.id
  ),
  tracked as materialized (
    select r.day, sum(r.answers) as answers
    from bounds b
    join public.citation_result_daily r
      on r.brand_id = p_brand_id and r.day between b.first_day and b.last_day
    group by r.day
  ),
  answers as (
    select p.id,
      coalesce(sum(t.answers) filter (where t.day > p.day), 0) as cur,
      coalesce(sum(t.answers) filter (where t.day < p.day), 0) as prev
    from pages p
    join tracked t
      on t.day between p.day - 30 and p.day - 1
      or t.day between p.day + p.stage - 29 and p.day + p.stage
    where p.stage is not null
    group by p.id
  )
  select jsonb_build_object(
    'trackedSince', (
      select min(r.day) from public.citation_result_daily r where r.brand_id = p_brand_id
    ),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'draftId', p.id,
        'method', p.method,
        'publishedOn', p.day,
        'onDomain', p.on_domain,
        'stage', p.stage,
        'citations', jsonb_build_object('cur', coalesce(c.cur, 0), 'prev', coalesce(c.prev, 0)),
        'answers', jsonb_build_object('cur', coalesce(a.cur, 0), 'prev', coalesce(a.prev, 0))
      ))
      from pages p
      left join cites c on c.id = p.id
      left join answers a on a.id = p.id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.content_draft_scorecard(p_draft_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
set max_parallel_workers_per_gather to 0
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_brand uuid;
  v_method text;
  v_url text;
  v_key text;
  v_day date;
  v_domains text[];
  v_on_domain boolean;
  v_last_day date;
  v_from timestamptz;
  v_until timestamptz;
  v_base jsonb;
  v_result jsonb;
begin
  select d.brand_id, d.method, d.published_url, (d.published_at at time zone 'utc')::date
  into v_brand, v_method, v_url, v_day
  from public.content_drafts d
  where d.id = p_draft_id and d.status = 'published';
  if v_brand is null or (
    not public.can_access_brand(v_brand) and auth.role() is distinct from 'service_role'
  ) then
    return null;
  end if;

  select coalesce(array_agg(distinct lower(regexp_replace(bd.domain, '^www\.', ''))), '{}')
  into v_domains
  from public.brand_domains bd
  where bd.brand_id = v_brand;

  if v_url is null then
    v_day := null;
  end if;
  v_key := lower(public.normalize_page_path(v_url));
  v_on_domain := coalesce(regexp_replace(
    lower(substring(v_url from '^[a-zA-Z]+://([^/:?#]+)')), '^www\.', ''
  ) = any (v_domains), false);
  v_base := jsonb_build_object(
    'draftId', p_draft_id, 'method', v_method, 'url', v_url,
    'publishedOn', v_day, 'onDomain', v_on_domain
  );
  -- Nothing to read: no address, not on the brand's domains, or no finished window.
  if v_day is null or not v_on_domain or v_today <= v_day + 30 then
    return v_base || jsonb_build_object('windows', '[]'::jsonb);
  end if;

  v_last_day := case
    when v_today > v_day + 90 then v_day + 90
    when v_today > v_day + 60 then v_day + 60
    else v_day + 30
  end;
  v_from := (v_day - 30)::timestamp at time zone 'utc';
  v_until := (v_last_day + 1)::timestamp at time zone 'utc';

  with windows as materialized (
    select w.stage, w.first_day, w.last_day
    from (values
      (0, v_day - 30, v_day - 1),
      (30, v_day + 1, v_day + 30),
      (60, v_day + 31, v_day + 60),
      (90, v_day + 61, v_day + 90)
    ) as w (stage, first_day, last_day)
    where w.last_day <= v_last_day
  ),
  urls as materialized (
    select cu.id
    from public.citation_urls cu
    where cu.domain = any (v_domains)
      and lower(public.normalize_page_path(cu.url)) = v_key
  ),
  cites as (
    select w.stage, count(*) as citations, count(distinct pr.prompt_id) as prompts
    from urls u
    cross join lateral (
      select prc.prompt_result_id, prc.created_at
      from public.prompt_result_citations prc
      where prc.url_id = u.id
        and prc.brand_id = v_brand
        and prc.created_at >= v_from
        and prc.created_at < v_until
      offset 0
    ) c
    join public.prompt_results pr
      on pr.id = c.prompt_result_id
     and pr.platform is distinct from 'chatgpt-shopping'
    join windows w
      on (c.created_at at time zone 'utc')::date between w.first_day and w.last_day
    group by w.stage
  ),
  answers as (
    select w.stage, sum(r.answers) as n
    from windows w
    join public.citation_result_daily r
      on r.brand_id = v_brand and r.day between w.first_day and w.last_day
    group by w.stage
  ),
  snippet_days as (
    select distinct (l.created_at at time zone 'utc')::date as day
    from public.ai_traffic_logs l
    where l.brand_id = v_brand
      and l.visit_of is null
      and l.created_at >= v_from
      and l.created_at < v_until
  ),
  visit_days as (
    select (l.created_at at time zone 'utc')::date as day, 1::bigint as n
    from public.ai_traffic_logs l
    where l.brand_id = v_brand
      and l.visit_of is null
      and l.created_at >= v_from
      and l.created_at < v_until
      and lower(public.normalize_page_path(l.url)) = v_key
    union all
    select g.date, g.sessions::bigint
    from public.ga_ai_traffic_stats g
    where g.brand_id = v_brand
      and g.sessions > 0
      and g.landing_page <> ''
      and g.date between v_day - 30 and v_last_day
      and lower(public.normalize_page_path(g.landing_page)) = v_key
      and not exists (select 1 from snippet_days s where s.day = g.date)
  ),
  visits as (
    select w.stage, sum(v.n) as n
    from visit_days v
    join windows w on v.day between w.first_day and w.last_day
    group by w.stage
  ),
  clicks as (
    select w.stage, sum(g.clicks) as n
    from public.gsc_page_stats g
    join windows w on g.date between w.first_day and w.last_day
    where g.brand_id = v_brand
      and g.page_key = v_key
      and g.date between v_day - 30 and v_last_day
    group by w.stage
  ),
  analytics as (
    select w.stage,
      sum(g.key_events)::bigint as key_events,
      sum(g.transactions)::bigint as transactions,
      coalesce(sum(g.purchase_revenue), 0)::numeric as revenue
    from public.ga_ai_traffic_stats g
    join windows w on g.date between w.first_day and w.last_day
    where g.brand_id = v_brand
      and g.landing_page <> ''
      and g.date between v_day - 30 and v_last_day
      and lower(public.normalize_page_path(g.landing_page)) = v_key
    group by w.stage
  ),
  -- Conversions of AI journeys through the page, as content_page_conversions:
  -- landed on it, went through it before, or converted on it.
  conversions as (
    select c.*
    from public.ai_traffic_events c
    where c.brand_id = v_brand
      and c.kind = 'conversion'
      and c.occurred_at >= v_from
      and c.occurred_at < v_until
  ),
  seen as (
    select v.visitor_id, (
      select min(e.occurred_at)
      from public.ai_traffic_events e
      where e.brand_id = v_brand
        and e.visitor_id = v.visitor_id
        and e.kind = 'page'
        and e.page_key = v_key
        and e.occurred_at >= v.since
        and e.occurred_at <= v.last_at
    ) as at
    from (
      select visitor_id, min(first_at) - interval '1 day' as since, max(occurred_at) as last_at
      from conversions
      group by visitor_id
    ) v
  ),
  through as (
    select w.stage, c.goal, c.units, c.value, c.currency
    from conversions c
    left join seen s on s.visitor_id = c.visitor_id
    join windows w
      on (c.occurred_at at time zone 'utc')::date between w.first_day and w.last_day
    where c.first_key = v_key
      or c.page_key = v_key
      or (s.at is not null and s.at <= c.occurred_at and s.at >= c.first_at - interval '1 day')
  ),
  goals as (
    select g.stage, jsonb_object_agg(g.goal, g.n) as goals
    from (select stage, goal, count(*) as n from through group by stage, goal) g
    group by g.stage
  ),
  money as (
    select m.stage, jsonb_agg(
      jsonb_build_object('currency', m.currency, 'value', m.value) order by m.value desc, m.currency
    ) as revenue
    from (
      select stage, currency, sum(value)::numeric as value
      from through
      where goal in ('order', 'booking') and value is not null and currency is not null
      group by stage, currency
    ) m
    group by m.stage
  )
  select v_base || jsonb_build_object(
    'windows', (
      select jsonb_agg(jsonb_build_object(
        'stage', w.stage,
        'answers', coalesce(a.n, 0),
        'citations', coalesce(c.citations, 0),
        'prompts', coalesce(c.prompts, 0),
        'aiVisits', coalesce(v.n, 0),
        'gscClicks', coalesce(k.n, 0),
        'keyEvents', coalesce(g.key_events, 0),
        'transactions', coalesce(g.transactions, 0),
        'revenue', coalesce(g.revenue, 0),
        'goals', coalesce(o.goals, '{}'::jsonb),
        'goalRevenue', coalesce(m.revenue, '[]'::jsonb)
      ) order by w.stage)
      from windows w
      left join answers a on a.stage = w.stage
      left join cites c on c.stage = w.stage
      left join visits v on v.stage = w.stage
      left join clicks k on k.stage = w.stage
      left join analytics g on g.stage = w.stage
      left join goals o on o.stage = w.stage
      left join money m on m.stage = w.stage
    ),
    'trackedSince', (
      select min(r.day) from public.citation_result_daily r where r.brand_id = v_brand
    ),
    'visitsSince', least(
      (select (min(l.created_at) at time zone 'utc')::date
       from public.ai_traffic_logs l where l.brand_id = v_brand and l.visit_of is null),
      (select min(g.date) from public.ga_ai_traffic_stats g where g.brand_id = v_brand)
    ),
    'gscSince', (select min(g.date) from public.gsc_page_stats g where g.brand_id = v_brand),
    'gscUntil', (select max(g.date) from public.gsc_page_stats g where g.brand_id = v_brand),
    -- Results come from Analytics only while a property is mapped, and as
    -- orders only when it reported purchases, on any page or channel.
    'analyticsSince', (
      select min(g.date)
      from public.brands b
      join public.ga_ai_traffic_stats g on g.brand_id = b.id
      where b.id = v_brand and nullif(b.ga_property_id, '') is not null
    ),
    'purchases', exists (
      select 1 from public.ga_ai_traffic_stats g
      where g.brand_id = v_brand
        and g.date between v_day - 30 and v_last_day
        and (g.transactions > 0 or g.purchase_revenue > 0)
    ) or exists (
      select 1 from public.ga_channel_stats c
      where c.brand_id = v_brand
        and c.date between v_day - 30 and v_last_day
        and (c.transactions > 0 or c.purchase_revenue > 0)
    ),
    -- The first conversion the snippet ever sent; null with conversions off.
    'conversionsSince', (
      select (min(e.occurred_at) at time zone 'utc')::date
      from public.brands b
      join public.ai_traffic_events e on e.brand_id = b.id and e.kind = 'conversion'
      where b.id = v_brand and b.conversions_enabled
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.content_scorecards(uuid) from public, anon;
grant execute on function public.content_scorecards(uuid) to authenticated, service_role;
revoke all on function public.content_draft_scorecard(uuid) from public, anon;
grant execute on function public.content_draft_scorecard(uuid) to authenticated, service_role;

comment on function public.content_scorecards(uuid) is
  'Content > Library (#4263, 00807): each published page''s citations in its latest finished 30-day window after going live (day 30, 60 or 90) and in the 30 days before, with the answers tracked in each. Security definer with brand access.';
comment on function public.content_draft_scorecard(uuid) is
  'Content > Library (#4263, 00807): one published page''s citations, citing prompts, AI visits, Google clicks, orders and conversions in the 30 days before it went live and in each finished 30-day window after, with since when each is measured. Security definer with the draft''s brand access.';

notify pgrst, 'reload schema';
