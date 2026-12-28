-- ============================================================================
-- 00759: a page seen from a Shopify web pixel is the page itself
-- ============================================================================
-- A Google tag that runs inside a Shopify customer-events pixel reports the
-- pixel's sandbox address as its page:
--   /web-pixels@<hash>/custom/web-pixel-<id>@<n>/sandbox/modern/pages/about
-- (older themes: /wpm@<hash>/..., an app's pixel: .../app/web-pixel-...). AI
-- Traffic & Revenue then showed that address as the top earning page, apart
-- from the row of /pages/about.
--
--   * normalize_page_path (00075) also drops the sandbox prefix, so every
--     read that names or matches pages with it (landing pages, converting
--     pages, the Revenue ledger, changed pages, citations) sees /pages/about.
--     Rows already stored read right too: they stay as Google sent them.
--   * ga_ai_value (00570) groups its landing pages by that same path, in any
--     letter case, instead of by the raw address. Nothing else in it changes.
--
-- Two functions, same signatures and security; no row is written. Generated
-- columns made with normalize_page_path hold the snippet's and citations'
-- addresses, never a sandbox's, so none needs rewriting. It applies in
-- seconds.

create or replace function public.normalize_page_path(p_url text)
returns text
language sql
immutable
parallel safe
set search_path to 'public'
as $$
  select coalesce(
    nullif(
      regexp_replace(
        rtrim(
          public.url_decode_safe(
            split_part(
              split_part(
                regexp_replace(coalesce(p_url, ''), '^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*', ''),
                '?', 1
              ),
              '#', 1
            )
          ),
          '/'
        ),
        '^/(?:web-pixels|wpm)@[^/]+/(?:custom|app)/web-pixel-[^/]+/sandbox(?:/(?:modern|legacy))?(?=/|$)',
        ''
      ),
      ''
    ),
    '/'
  );
$$;

comment on function public.normalize_page_path(text) is
  'A URL or path reduced to the page it names (#719): host, query, fragment and trailing slash removed, percent escapes decoded where possible, and a Shopify web pixel''s sandbox prefix dropped (00759). Case is preserved — callers lower() it to match, and keep this value to display.';

create or replace function public.ga_ai_value(
  p_brand_id uuid,
  p_since date,
  p_until date,
  p_limit integer default 10
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  with bounds as (
    select
      (
        select max(c.date)
        from public.ga_channel_stats c
        where c.brand_id = p_brand_id
      ) as through,
      (
        select min(c.date)
        from public.ga_channel_stats c
        where c.brand_id = p_brand_id
      ) as first_day,
      -- The same number of days, just before the range.
      case when p_since is null then null else p_since - (p_until - p_since + 1) end as prev_since,
      case when p_since is null then null else p_since - 1 end as prev_until
  ),
  ai_rows as (
    select
      gat.date,
      coalesce(gat.platform, gat.source) as platform,
      -- The page as every other read names it, so a page's addresses add up
      -- to one row; a session without a landing page stays one of its own.
      case
        when gat.landing_page in ('', '(not set)') then gat.landing_page
        else public.normalize_page_path(gat.landing_page)
      end as landing_page,
      gat.sessions,
      gat.key_events,
      gat.key_event_sessions,
      gat.transactions,
      gat.purchase_revenue
    from public.ga_ai_traffic_stats gat
    where gat.brand_id = p_brand_id
      and gat.date >= coalesce(p_since, '-infinity'::date)
      and gat.date <= p_until
  ),
  ai as (
    select
      coalesce(sum(r.sessions), 0)::bigint as sessions,
      coalesce(sum(r.key_events), 0)::bigint as key_events,
      coalesce(sum(r.key_event_sessions), 0)::bigint as key_event_sessions,
      coalesce(sum(r.transactions), 0)::bigint as transactions,
      coalesce(sum(r.purchase_revenue), 0)::double precision as revenue
    from ai_rows r
  ),
  prev as (
    select
      coalesce(sum(gat.sessions), 0)::bigint as sessions,
      coalesce(sum(gat.key_events), 0)::bigint as key_events,
      coalesce(sum(gat.transactions), 0)::bigint as transactions,
      coalesce(sum(gat.purchase_revenue), 0)::double precision as revenue
    from bounds b
    join public.ga_ai_traffic_stats gat
      on gat.brand_id = p_brand_id
     and gat.date >= b.prev_since
     and gat.date <= b.prev_until
  ),
  organic as (
    select
      coalesce(sum(gcs.sessions), 0)::bigint as sessions,
      coalesce(sum(gcs.key_events), 0)::bigint as key_events,
      coalesce(sum(gcs.key_event_sessions), 0)::bigint as key_event_sessions,
      coalesce(sum(gcs.transactions), 0)::bigint as transactions,
      coalesce(sum(gcs.purchase_revenue), 0)::double precision as revenue
    from public.ga_channel_stats gcs
    where gcs.brand_id = p_brand_id
      and gcs.channel = 'Organic Search'
      and gcs.date >= coalesce(p_since, '-infinity'::date)
      and gcs.date <= p_until
  ),
  days as (
    select
      r.date,
      r.platform,
      sum(r.sessions)::bigint as sessions,
      sum(r.key_events)::bigint as key_events,
      sum(r.key_event_sessions)::bigint as key_event_sessions,
      sum(r.transactions)::bigint as transactions,
      sum(r.purchase_revenue)::double precision as revenue
    from ai_rows r
    group by r.date, r.platform
  ),
  pages as (
    select
      min(r.landing_page) as page,
      sum(r.sessions)::bigint as sessions,
      sum(r.key_events)::bigint as key_events,
      sum(r.key_event_sessions)::bigint as key_event_sessions,
      sum(r.transactions)::bigint as transactions,
      sum(r.purchase_revenue)::double precision as revenue
    from ai_rows r
    group by lower(r.landing_page)
  ),
  -- The snippet's conversions are read with conversions on, or when the
  -- range holds some from while they were on, as Chat reads them.
  snippet_on as (
    select
      coalesce(
        (select b.conversions_enabled from public.brands b where b.id = p_brand_id),
        false
      )
      or exists (
        select 1
        from public.ai_traffic_events e
        where e.brand_id = p_brand_id
          and e.kind = 'conversion'
          and e.occurred_at >= coalesce(p_since::timestamp at time zone 'UTC', '-infinity'::timestamptz)
          and e.occurred_at < (p_until + 1)::timestamp at time zone 'UTC'
      ) as enabled
  ),
  conversions as (
    select
      (e.occurred_at at time zone 'UTC')::date as day,
      e.goal,
      e.first_source,
      e.first_key,
      e.origin,
      e.currency,
      e.value
    from snippet_on s
    join public.ai_traffic_events e
      on s.enabled
     and e.brand_id = p_brand_id
     and e.kind = 'conversion'
     and e.occurred_at >= coalesce(p_since::timestamp at time zone 'UTC', '-infinity'::timestamptz)
     and e.occurred_at < (p_until + 1)::timestamp at time zone 'UTC'
  ),
  -- Orders and bookings, as the Content Editor adds them up: a value counts
  -- only with its currency, and each currency stays apart. Shopify's pixel
  -- (origin 'shopify') apart from the site's own calls and forms.
  orders as (
    select
      c.day,
      c.first_source,
      c.first_key,
      case when c.origin = 'shopify' then 'shopify' else 'tracking' end as via,
      case when c.value is not null then c.currency end as currency,
      case when c.currency is not null then c.value end as value
    from conversions c
    where c.goal in ('order', 'booking')
  ),
  snippet_bounds as (
    select
      (
        select min(e.occurred_at)
        from public.ai_traffic_events e
        where e.brand_id = p_brand_id
          and e.kind = 'conversion'
      ) as first_at,
      (
        select max(e.occurred_at)
        from public.ai_traffic_events e
        where e.brand_id = p_brand_id
          and e.kind = 'conversion'
      ) as last_at,
      -- The latest order with a value, from each way orders arrive.
      (
        select max(e.occurred_at)
        from public.ai_traffic_events e
        where e.brand_id = p_brand_id
          and e.kind = 'conversion'
          and e.goal in ('order', 'booking')
          and e.value is not null
          and e.currency is not null
          and e.origin = 'shopify'
      ) as last_shopify_order_at,
      (
        select max(e.occurred_at)
        from public.ai_traffic_events e
        where e.brand_id = p_brand_id
          and e.kind = 'conversion'
          and e.goal in ('order', 'booking')
          and e.value is not null
          and e.currency is not null
          and e.origin is distinct from 'shopify'
      ) as last_tracking_order_at
    from snippet_on s
    where s.enabled
  )
  select jsonb_build_object(
    'through', b.through,
    'first_day', b.first_day,
    'has_purchases', exists (
      select 1
      from public.ga_channel_stats c
      where c.brand_id = p_brand_id
        and (c.purchase_revenue > 0 or c.transactions > 0)
    ),
    'ai', (select to_jsonb(ai) from ai),
    -- Only when Analytics covers the whole period before.
    'prev', case
      when b.prev_since is not null and b.first_day is not null and b.first_day <= b.prev_since
        then (select to_jsonb(prev) from prev)
    end,
    'organic', (select to_jsonb(organic) from organic),
    'days', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'day', d.date,
            'platform', d.platform,
            'sessions', d.sessions,
            'key_events', d.key_events,
            'key_event_sessions', d.key_event_sessions,
            'transactions', d.transactions,
            'revenue', d.revenue
          )
          order by d.date, d.platform
        )
        from days d
      ),
      '[]'::jsonb
    ),
    'page_count', (select count(*) from pages),
    'pages', coalesce(
      (
        select jsonb_agg(to_jsonb(p) order by p.revenue desc, p.transactions desc, p.key_events desc, p.sessions desc, p.page)
        from (
          select *
          from pages
          order by revenue desc, transactions desc, key_events desc, sessions desc, page
          limit greatest(coalesce(p_limit, 10), 0)
        ) p
      ),
      '[]'::jsonb
    ),
    'snippet', case
      when (select s.enabled from snippet_on s) then jsonb_build_object(
        'last_at', (select sb.last_at from snippet_bounds sb),
        'last_order_at', jsonb_build_object(
          'shopify', (select sb.last_shopify_order_at from snippet_bounds sb),
          'tracking', (select sb.last_tracking_order_at from snippet_bounds sb)
        ),
        'conversions', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'day', g.day,
                'goal', g.goal,
                'source', g.first_source,
                'conversions', g.n
              )
              order by g.day, g.goal, g.first_source
            )
            from (
              select c.day, c.goal, c.first_source, count(*)::bigint as n
              from conversions c
              group by c.day, c.goal, c.first_source
            ) g
          ),
          '[]'::jsonb
        ),
        'orders', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'day', g.day,
                'source', g.first_source,
                'via', g.via,
                'currency', g.currency,
                'orders', g.n,
                'revenue', g.revenue
              )
              order by g.day, g.first_source, g.via, g.currency
            )
            from (
              select o.day, o.first_source, o.via, o.currency, count(*)::bigint as n,
                coalesce(sum(o.value), 0)::double precision as revenue
              from orders o
              group by o.day, o.first_source, o.via, o.currency
            ) g
          ),
          '[]'::jsonb
        ),
        'pages', coalesce(
          (
            select jsonb_agg(jsonb_build_object('page', g.first_key, 'conversions', g.n) order by g.n desc, g.first_key)
            from (
              select c.first_key, count(*)::bigint as n
              from conversions c
              group by c.first_key
              order by n desc, c.first_key
              limit greatest(coalesce(p_limit, 10), 0)
            ) g
          ),
          '[]'::jsonb
        ),
        -- Orders' landing pages, the most revenue first, each currency apart.
        'order_pages', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object('page', g.first_key, 'currency', g.currency, 'orders', g.n, 'revenue', g.revenue)
              order by g.revenue desc, g.n desc, g.first_key
            )
            from (
              select o.first_key, o.currency, count(*)::bigint as n,
                coalesce(sum(o.value), 0)::double precision as revenue
              from orders o
              group by o.first_key, o.currency
              order by revenue desc, n desc, o.first_key
              limit greatest(coalesce(p_limit, 10), 0)
            ) g
          ),
          '[]'::jsonb
        ),
        -- The period before, when the snippet's first conversion is no later than its start.
        'prev', case
          when b.prev_since is not null
            and (select sb.first_at from snippet_bounds sb)
              <= b.prev_since::timestamp at time zone 'UTC'
          then (
            select count(*)
            from public.ai_traffic_events e
            where e.brand_id = p_brand_id
              and e.kind = 'conversion'
              and e.occurred_at >= b.prev_since::timestamp at time zone 'UTC'
              and e.occurred_at < p_since::timestamp at time zone 'UTC'
          )
        end,
        'orders_prev', case
          when b.prev_since is not null
            and (select sb.first_at from snippet_bounds sb)
              <= b.prev_since::timestamp at time zone 'UTC'
          then coalesce(
            (
              select jsonb_agg(
                jsonb_build_object('via', g.via, 'currency', g.currency, 'orders', g.n, 'revenue', g.revenue)
                order by g.via, g.currency
              )
              from (
                select
                  case when e.origin = 'shopify' then 'shopify' else 'tracking' end as via,
                  case when e.value is not null then e.currency end as currency,
                  count(*)::bigint as n,
                  coalesce(sum(case when e.currency is not null then e.value end), 0)::double precision
                    as revenue
                from public.ai_traffic_events e
                where e.brand_id = p_brand_id
                  and e.kind = 'conversion'
                  and e.goal in ('order', 'booking')
                  and e.occurred_at >= b.prev_since::timestamp at time zone 'UTC'
                  and e.occurred_at < p_since::timestamp at time zone 'UTC'
                group by 1, 2
              ) g
            ),
            '[]'::jsonb
          )
        end
      )
    end
  )
  from bounds b;
$$;

revoke all on function public.ga_ai_value(uuid, date, date, integer) from public, anon;
grant execute on function public.ga_ai_value(uuid, date, date, integer)
  to authenticated, service_role;

comment on function public.ga_ai_value(uuid, date, date, integer) is
  'AI Traffic''s first KPI card and the section under the cards: Google Analytics'' AI sessions, key events, transactions and purchase revenue (in the property''s currency) for one brand between two days, the period before when Analytics covers it, Google organic''s for comparison, by day and AI platform, by landing page; whether the property has ever reported a purchase; the latest synced day; and, with conversions from AI visits on, the snippet''s conversions by day, goal and source. Security invoker: RLS decides the brand.';

notify pgrst, 'reload schema';
