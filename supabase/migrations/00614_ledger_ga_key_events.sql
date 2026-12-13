-- ============================================================================
-- 00614: Revenue ledger: Google Analytics' key events from AI sessions
-- ============================================================================
-- The Revenue ledger (00612) is empty for a brand without conversions turned
-- on, though many brands have Google Analytics connected and its key events
-- from AI sessions are stored every day (ga_ai_traffic_stats.key_events,
-- 00177). The ledger now lists them too (owner, 13 Dec 2026), with nothing
-- to set up: one record per day and AI platform, as Analytics' purchases.
--
--   * A key-event record counts the day's key events from one AI platform
--     minus its purchases: GA4 marks a purchase as a key event by default,
--     and purchases have records of their own. A day and platform with none
--     left is left out. It carries no amount.
--   * No double counting (owner's decision): key events are listed only when
--     the tracking snippet and the Shopify pixel counted no conversion at all
--     in the range (no order, booking, form or call), as Analytics'
--     purchases are only without an order with a value. A form the snippet
--     counted may be the same key event.
--
-- ai_revenue_ledger keeps its signature, its security and everything 00612
-- returned; the records gain kind 'ga_key' with `key_events`, the counts
-- 'ga_key' and the totals 'ga_keys'. Its full description follows.
--
-- ai_revenue_ledger(brand, since, until, deals, limit) returns one jsonb:
--   * entries: at most p_limit records in [since, until), the newest first:
--       - order / form: one conversion from an AI visit (ai_traffic_events,
--         kind 'conversion'). Orders and bookings are orders, as ga_ai_value
--         and the Content Editor count them; signups, demos, newsletters and
--         custom goals are forms. The AI source and landing page are those
--         of the first AI visit it is credited to (first_source, first_key).
--         Source 'shopify' for the Shopify pixel, 'snippet' for the site's
--         own calls and forms. A value shows only with its currency.
--       - ga_day: Google Analytics' AI purchases on one day from one AI
--         platform ("GA4 · N purchases"), only when the snippet and the
--         pixel credited no order with a value in the range and the property
--         has reported a purchase. An order is never counted twice: the
--         record with the order's own id wins. Analytics stores no currency,
--         so its revenue has none.
--       - ga_key: Google Analytics' key events on one day from one AI
--         platform, less that day's purchases from it ("GA4 · N key
--         events"), only when the snippet and the pixel counted no
--         conversion at all in the range and the property has reported a
--         key event beyond its purchases. Never an amount.
--       - deal: a HubSpot deal of an AI-sourced contact, only with p_deals
--         (the plan's crm_integrations, decided by the caller): won or lost
--         by its close date, open by its create date, its amount in the
--         HubSpot account's currency.
--     `change`: the last change shipped on the record's landing page before
--     it (ship_events, by page key), with its action's numbers (its code,
--     00534) and its measurement's outcome, confidence and effect; null
--     without one. Analytics' records have no landing page, so no change.
--   * counts: each kind's records in the range, past p_limit too; sources:
--     the records per AI source.
--   * totals:
--       - orders: the count and the revenue per currency, and the same for
--         the period before, as long, when the snippet's first conversion is
--         no later than its start (as ga_ai_value compares); an order sent
--         without a value is counted, never summed;
--       - forms: the count, per goal, and the period before by that rule;
--       - deals (with p_deals; null otherwise): won and open, the count and
--         amount per currency, the lost count, and whether HubSpot is
--         connected;
--       - ga (when Analytics' days are listed): purchases and revenue, and
--         the period before when Analytics covers all of it;
--       - ga_keys (when Analytics' key events are listed): the key events
--         beyond purchases, and the period before, counted the same way,
--         when Analytics covers all of it;
--       - top_page: the landing page orders brought the most revenue to, in
--         the currency most orders came in.
--     Currencies are never added together, nor orders with deals.
--
-- Security definer, for a person who can access the brand (can_access_brand)
-- and for the service role, as brand_ai_pipeline (00520); anyone else reads
-- null.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is written and no
-- index is added. It reads ai_traffic_events by its conversions index
-- (brand_id, occurred_at desc), ga_ai_traffic_stats and ga_channel_stats by
-- (brand_id, date), hubspot_ai_deals by its primary key's brand, ship_events
-- by (brand_id, shipped_at desc), impact_measurements by its ship event and
-- actions by their primary key.

create or replace function public.ai_revenue_ledger(
  p_brand_id uuid,
  p_since timestamptz,
  p_until timestamptz,
  p_deals boolean default false,
  p_limit integer default 500
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_from timestamptz := coalesce(p_since, '-infinity'::timestamptz);
  v_until timestamptz := coalesce(p_until, now());
  v_limit integer := least(greatest(coalesce(p_limit, 500), 0), 2000);
  v_prev_from timestamptz;
  -- Analytics stores whole UTC days: the range's first and last.
  v_day_from date := (p_since at time zone 'UTC')::date;
  v_day_until date := (coalesce(p_until, now()) at time zone 'UTC')::date;
  v_prev_day_from date;
  v_snippet_from timestamptz;
  v_ga boolean := false;
  v_ga_keys boolean := false;
  v_ga_from date;
  v_currency text;
  v_connected boolean;
  v_result jsonb;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  -- The period before, as long, when the range has a start.
  if p_since is not null and v_until > p_since then
    v_prev_from := p_since - (v_until - p_since);
    v_prev_day_from := v_day_from - (v_day_until - v_day_from + 1);
  end if;

  -- The snippet's first conversion: the period before is compared only when
  -- the snippet was counting through all of it.
  select min(e.occurred_at)
  into v_snippet_from
  from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.kind = 'conversion';

  -- Analytics' purchases join the list only when the snippet and the pixel
  -- credited no order with a value in the range, and the property reports
  -- purchases at all (a range without one is then a real zero).
  if not exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.goal in ('order', 'booking')
      and e.value is not null
      and e.currency is not null
      and e.occurred_at >= v_from
      and e.occurred_at < v_until
  ) then
    select exists (
      select 1
      from public.ga_channel_stats c
      where c.brand_id = p_brand_id
        and (c.purchase_revenue > 0 or c.transactions > 0)
    )
    into v_ga;
  end if;

  -- Analytics' key events join it only when the snippet and the pixel
  -- counted no conversion at all in the range (a form it counted may be the
  -- same key event), and the property reports key events beyond purchases
  -- from AI sessions at all (a range without one is then a real zero).
  if not exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.occurred_at >= v_from
      and e.occurred_at < v_until
  ) then
    select exists (
      select 1
      from public.ga_ai_traffic_stats g
      where g.brand_id = p_brand_id
        and g.key_events > g.transactions
    )
    into v_ga_keys;
  end if;

  -- Analytics' first day: the period before is compared only when it covers
  -- all of it.
  if v_ga or v_ga_keys then
    select min(c.date)
    into v_ga_from
    from public.ga_channel_stats c
    where c.brand_id = p_brand_id;
  end if;

  -- HubSpot's connection and its account's currency, for the deals.
  if p_deals then
    select bi.settings -> 'portal' ->> 'currency', a.status = 'connected'
    into v_currency, v_connected
    from public.brand_integrations bi
    join public.integration_accounts a on a.id = bi.account_id
    where bi.brand_id = p_brand_id
      and bi.provider = 'hubspot'
    limit 1;
  end if;

  with
  conversions as (
    select
      e.id,
      e.occurred_at,
      case when e.goal in ('order', 'booking') then 'order' else 'form' end as kind,
      e.goal,
      e.label,
      case when e.origin = 'shopify' then 'shopify' else 'snippet' end as source,
      e.first_source,
      e.first_key,
      -- A value counts only with its currency.
      case when e.currency is not null then e.value end as value,
      case when e.value is not null then e.currency end as currency
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.occurred_at >= v_from
      and e.occurred_at < v_until
  ),
  prev_conversions as (
    select
      case when e.goal in ('order', 'booking') then 'order' else 'form' end as kind,
      case when e.currency is not null then e.value end as value,
      case when e.value is not null then e.currency end as currency
    from public.ai_traffic_events e
    where v_prev_from is not null
      and v_snippet_from <= v_prev_from
      and e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.occurred_at >= v_prev_from
      and e.occurred_at < p_since
  ),
  ga_rows as (
    select
      g.date,
      coalesce(g.platform, g.source) as platform,
      g.landing_page,
      g.transactions,
      g.purchase_revenue
    from public.ga_ai_traffic_stats g
    where v_ga
      and g.brand_id = p_brand_id
      and g.date >= coalesce(v_day_from, '-infinity'::date)
      and g.date <= v_day_until
  ),
  -- One record per day and AI platform with purchases or revenue.
  ga_days as (
    select
      r.date,
      r.platform,
      sum(r.transactions)::bigint as purchases,
      sum(r.purchase_revenue)::numeric as revenue
    from ga_rows r
    group by r.date, r.platform
    having sum(r.transactions) > 0 or sum(r.purchase_revenue) > 0
  ),
  ga_prev as (
    select
      coalesce(sum(g.transactions), 0)::bigint as purchases,
      coalesce(sum(g.purchase_revenue), 0)::numeric as revenue
    from public.ga_ai_traffic_stats g
    where v_ga
      and g.brand_id = p_brand_id
      and g.date >= v_prev_day_from
      and g.date < v_day_from
  ),
  -- One record per day and AI platform, as the purchases: its key events
  -- less its purchases (a purchase is a key event in GA4 by default, and
  -- has its own record), only where some are left.
  ga_keys as (
    select
      g.date,
      coalesce(g.platform, g.source) as platform,
      (sum(g.key_events) - sum(g.transactions))::bigint as key_events
    from public.ga_ai_traffic_stats g
    where v_ga_keys
      and g.brand_id = p_brand_id
      and g.date >= coalesce(v_day_from, '-infinity'::date)
      and g.date <= v_day_until
    group by g.date, coalesce(g.platform, g.source)
    having sum(g.key_events) > sum(g.transactions)
  ),
  -- The period before's, counted the same way.
  ga_keys_prev as (
    select coalesce(sum(d.key_events), 0)::bigint as key_events
    from (
      select sum(g.key_events) - sum(g.transactions) as key_events
      from public.ga_ai_traffic_stats g
      where v_ga_keys
        and g.brand_id = p_brand_id
        and g.date >= v_prev_day_from
        and g.date < v_day_from
      group by g.date, coalesce(g.platform, g.source)
      having sum(g.key_events) > sum(g.transactions)
    ) d
  ),
  deals as (
    select
      d.deal_id,
      d.ai_source,
      d.landing_key,
      case when d.is_won then 'won' when d.is_closed then 'lost' else 'open' end as status,
      case when d.is_won or d.is_closed then d.close_date else d.hs_created_at end as occurred_at,
      d.amount,
      case when d.amount is not null then coalesce(d.currency, v_currency) end as currency
    from public.hubspot_ai_deals d
    where p_deals
      and d.brand_id = p_brand_id
  ),
  deals_in as (
    select *
    from deals d
    where d.occurred_at >= v_from
      and d.occurred_at < v_until
  ),
  entries as (
    select
      c.id::text as id,
      c.occurred_at,
      c.kind,
      null::text as status,
      c.first_source as ai_source,
      c.first_key as landing,
      c.value::numeric as value,
      c.currency,
      c.source,
      c.goal,
      c.label,
      null::bigint as purchases,
      null::bigint as key_events
    from conversions c
    union all
    select
      'ga4:' || g.date::text || ':' || g.platform,
      g.date::timestamp at time zone 'UTC',
      'ga_day',
      null,
      g.platform,
      null,
      g.revenue,
      null,
      'ga4',
      null,
      null,
      g.purchases,
      null
    from ga_days g
    union all
    select
      'ga4-key:' || k.date::text || ':' || k.platform,
      k.date::timestamp at time zone 'UTC',
      'ga_key',
      null,
      k.platform,
      null,
      null,
      null,
      'ga4',
      null,
      null,
      null,
      k.key_events
    from ga_keys k
    union all
    select
      'hubspot:' || d.deal_id,
      d.occurred_at,
      'deal',
      d.status,
      d.ai_source,
      d.landing_key,
      d.amount::numeric,
      d.currency,
      'hubspot',
      null,
      null,
      null,
      null
    from deals_in d
  ),
  shown as (
    select *
    from entries x
    order by x.occurred_at desc, x.id
    limit v_limit
  ),
  -- The changes shipped on the brand's pages, keyed as the records' pages
  -- are (lower(normalize_page_path), 00209), once.
  ships as materialized (
    select
      s.id,
      s.action_id,
      s.title,
      s.shipped_at,
      lower(public.normalize_page_path(s.url)) as page_key
    from public.ship_events s
    where s.brand_id = p_brand_id
      and s.url is not null
      and s.shipped_at < v_until
  ),
  -- Each record's last change on its page before it: joined by page key
  -- rather than looked up per record.
  linked as (
    select distinct on (x.id)
      x.id,
      s.id as ship_id,
      s.action_id,
      s.title,
      s.shipped_at
    from shown x
    join ships s
      on s.page_key = x.landing
     and s.shipped_at <= x.occurred_at
    order by x.id, s.shipped_at desc, s.id
  ),
  listed as (
    select
      x.*,
      case when k.ship_id is not null then jsonb_build_object(
        'id', k.ship_id,
        'action_id', a.id,
        'action_no', a.action_no,
        'brand_no', a.brand_no,
        'title', k.title,
        'shipped_at', k.shipped_at,
        'outcome', m.outcome,
        'confidence', m.confidence,
        'effect', m.metrics -> 0 -> 'effect'
      ) end as change
    from shown x
    left join linked k on k.id = x.id
    left join public.impact_measurements m on m.ship_event_id = k.ship_id
    left join public.actions a on a.id = k.action_id and a.brand_id = p_brand_id
  ),
  -- The currency most orders came in, for the top page.
  main_currency as (
    select c.currency
    from conversions c
    where c.kind = 'order'
      and c.currency is not null
    group by c.currency
    order by count(*) desc, sum(c.value) desc, c.currency
    limit 1
  ),
  top_page as (
    select t.page, t.currency, t.revenue, t.orders
    from (
      select
        c.first_key as page,
        c.currency,
        sum(c.value)::numeric as revenue,
        count(*)::bigint as orders
      from conversions c
      join main_currency mc on mc.currency = c.currency
      where c.kind = 'order'
      group by c.first_key, c.currency
      union all
      select
        lower(public.normalize_page_path(r.landing_page)),
        null,
        sum(r.purchase_revenue)::numeric,
        sum(r.transactions)::bigint
      from ga_rows r
      where r.landing_page not in ('', '(not set)')
      group by 1
    ) t
    where t.revenue > 0
    order by t.revenue desc, t.orders desc, t.page
    limit 1
  )
  select jsonb_build_object(
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'occurred_at', l.occurred_at,
        'kind', l.kind,
        'status', l.status,
        'ai_source', l.ai_source,
        'landing', l.landing,
        'value', l.value,
        'currency', l.currency,
        'source', l.source,
        'goal', l.goal,
        'label', l.label,
        'purchases', l.purchases,
        'key_events', l.key_events,
        'change', l.change
      ) order by l.occurred_at desc, l.id)
      from listed l
    ), '[]'::jsonb),
    'counts', jsonb_build_object(
      'order', (select count(*) from conversions c where c.kind = 'order'),
      'form', (select count(*) from conversions c where c.kind = 'form'),
      'deal', (select count(*) from deals_in),
      'ga_day', (select count(*) from ga_days),
      'ga_key', (select count(*) from ga_keys)
    ),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', s.ai_source, 'count', s.n)
        order by s.n desc, s.ai_source)
      from (
        select x.ai_source, count(*)::bigint as n
        from (
          select c.first_source as ai_source from conversions c
          union all
          select g.platform from ga_days g
          union all
          select k.platform from ga_keys k
          union all
          select d.ai_source from deals_in d
        ) x
        where x.ai_source is not null
        group by x.ai_source
      ) s
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'orders', jsonb_build_object(
        'count', (select count(*) from conversions c where c.kind = 'order'),
        'revenue', coalesce((
          select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
            order by m.n desc, m.amount desc, m.currency)
          from (
            select c.currency, count(*)::bigint as n, sum(c.value)::numeric as amount
            from conversions c
            where c.kind = 'order'
              and c.currency is not null
            group by c.currency
          ) m
        ), '[]'::jsonb),
        'prev', case
          when v_prev_from is not null and v_snippet_from <= v_prev_from then jsonb_build_object(
            'count', (select count(*) from prev_conversions p where p.kind = 'order'),
            'revenue', coalesce((
              select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
                order by m.n desc, m.amount desc, m.currency)
              from (
                select p.currency, count(*)::bigint as n, sum(p.value)::numeric as amount
                from prev_conversions p
                where p.kind = 'order'
                  and p.currency is not null
                group by p.currency
              ) m
            ), '[]'::jsonb)
          )
        end
      ),
      'forms', jsonb_build_object(
        'count', (select count(*) from conversions c where c.kind = 'form'),
        'goals', coalesce((
          select jsonb_agg(jsonb_build_object('goal', g.goal, 'count', g.n) order by g.n desc, g.goal)
          from (
            select c.goal, count(*)::bigint as n
            from conversions c
            where c.kind = 'form'
            group by c.goal
          ) g
        ), '[]'::jsonb),
        'prev', case
          when v_prev_from is not null and v_snippet_from <= v_prev_from
            then (select count(*) from prev_conversions p where p.kind = 'form')
        end
      ),
      'deals', case when p_deals then jsonb_build_object(
        'connected', coalesce(v_connected, false),
        'won_count', (select count(*) from deals_in d where d.status = 'won'),
        'open_count', (select count(*) from deals_in d where d.status = 'open'),
        'lost_count', (select count(*) from deals_in d where d.status = 'lost'),
        'won', coalesce((
          select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
            order by m.n desc, m.amount desc, m.currency)
          from (
            select d.currency, count(*)::bigint as n, coalesce(sum(d.amount), 0)::numeric as amount
            from deals_in d
            where d.status = 'won'
            group by d.currency
          ) m
        ), '[]'::jsonb),
        'open', coalesce((
          select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
            order by m.n desc, m.amount desc, m.currency)
          from (
            select d.currency, count(*)::bigint as n, coalesce(sum(d.amount), 0)::numeric as amount
            from deals_in d
            where d.status = 'open'
            group by d.currency
          ) m
        ), '[]'::jsonb)
      ) end,
      'ga', case when v_ga then jsonb_build_object(
        'purchases', (select coalesce(sum(g.purchases), 0) from ga_days g),
        'revenue', (select coalesce(sum(g.revenue), 0) from ga_days g),
        'prev', case
          when v_prev_day_from is not null and v_ga_from <= v_prev_day_from
            then (select to_jsonb(p) from ga_prev p)
        end
      ) end,
      'ga_keys', case when v_ga_keys then jsonb_build_object(
        'key_events', (select coalesce(sum(k.key_events), 0) from ga_keys k),
        'prev', case
          when v_prev_day_from is not null and v_ga_from <= v_prev_day_from
            then (select p.key_events from ga_keys_prev p)
        end
      ) end,
      'top_page', (select to_jsonb(t) from top_page t)
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.ai_revenue_ledger(uuid, timestamptz, timestamptz, boolean, integer)
  from public, anon;
grant execute on function public.ai_revenue_ledger(uuid, timestamptz, timestamptz, boolean, integer)
  to authenticated, service_role;

comment on function public.ai_revenue_ledger(uuid, timestamptz, timestamptz, boolean, integer) is
  'AI Traffic › Revenue ledger (00612, 00614): the orders and forms the tracking snippet and the Shopify pixel credited to AI visits (00286), Google Analytics'' AI purchases by day and platform only when no order with a value came from those in the range (00570), Google Analytics'' other key events from AI sessions by day and platform (key events less purchases) only when those counted no conversion at all in the range, and with p_deals HubSpot''s AI-sourced deals (00520), the newest first up to p_limit, each with the last change shipped on its landing page (ship_events, 00421) and its measurement, counts per kind and AI source, and totals per currency against the period before, never added across currencies or between orders and deals. Security definer, for a person who can access the brand (can_access_brand) and for the service role. Anyone else reads null.';

notify pgrst, 'reload schema';
