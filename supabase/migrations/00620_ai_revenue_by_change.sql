-- ============================================================================
-- 00620: Revenue ledger: what AI visits brought each changed page, 30 days
-- before the change and 30 days after it
-- ============================================================================
-- The Revenue ledger (00612) ties each record to the last change shipped on
-- its page before it. The owner's ledger plan (12 Dec 2026, PR 3) puts the
-- change first: for each change the Proof Engine logged (ship_events, 00421),
-- the AI orders, forms and deals on its page in the 30 days before it went
-- live and in the 30 days after it, beside its proof. ai_revenue_ledger can't
-- answer that: it reads one date range, at most 2,000 records, and links a
-- record only to the change before it, so a change's 30 days before belong
-- to another change or to none. No new data and no model call: every
-- record is one the ledger already lists.
--
-- ai_revenue_by_change(brand, shipped_from, shipped_until, action, deals,
-- limit) returns one jsonb:
--   * changes: the changes with a page address shipped in
--     [shipped_from, shipped_until), or the action's when p_action_id is
--     given, the newest first, at most p_limit, only those whose page had a
--     record in one of the two windows. Each with its action's numbers (its
--     code, 00534), its measurement's outcome, confidence, effect and
--     checkpoint, its page (as the records' pages are keyed,
--     lower(normalize_page_path), 00209) and two windows:
--       - before: [shipped_at - 30 days, shipped_at);
--       - after: [shipped_at, shipped_at + 30 days), up to now while fewer
--         than 30 days have passed (the caller says the days so far).
--     Each window holds:
--       - orders: the count and the revenue per currency of the orders and
--         bookings the tracking snippet and the Shopify pixel credited to an
--         AI visit that landed on the page (first_key, as the ledger); or,
--         when the ledger reads Google Analytics' purchases instead (via
--         'ga4'), Analytics' AI purchases and purchase revenue with that page
--         as their landing page, by whole UTC days (the ship day is the
--         after window's first), without a currency;
--       - forms: the snippet's other conversions, counted;
--       - deals (with p_deals; null otherwise): HubSpot's AI-sourced deals
--         that landed on the page, won ones by their close date and open
--         ones by their create date, each status's count and amount per
--         currency. Lost deals aren't counted.
--   * via: 'ga4' when Analytics' purchases are the orders, 'snippet'
--     otherwise; as_of: the time the after windows run to.
--   Currencies are never added together, nor orders with deals.
--
-- An order is counted once, as the ledger counts it: Analytics' purchases
-- are read only when the snippet and the pixel credited no order with a
-- value from the first window's start to now, and the property has reported
-- a purchase.
--
-- Security definer, for a person who can access the brand (can_access_brand)
-- and for the service role, as ai_revenue_ledger; anyone else reads null.
-- The action, when given, is read within the brand.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is written and no
-- index is added. It reads ship_events by (brand_id, shipped_at desc), at
-- most 500 of them; ai_traffic_events by its conversions index (brand_id,
-- occurred_at desc); ga_ai_traffic_stats by (brand_id, date);
-- hubspot_ai_deals by its primary key's brand; impact_measurements by its
-- ship event and actions by their primary key.

create or replace function public.ai_revenue_by_change(
  p_brand_id uuid,
  p_shipped_from timestamptz default null,
  p_shipped_until timestamptz default null,
  p_action_id uuid default null,
  p_deals boolean default false,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_now timestamptz := now();
  v_shipped_from timestamptz := coalesce(p_shipped_from, '-infinity'::timestamptz);
  v_shipped_until timestamptz := least(coalesce(p_shipped_until, now()), now());
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_from timestamptz;
  v_day_from date;
  v_ga boolean := false;
  v_currency text;
  v_result jsonb;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  -- The first window's start: the oldest change read, 30 days before it.
  select min(c.shipped_at) - interval '30 days'
  into v_from
  from (
    select s.shipped_at
    from public.ship_events s
    where s.brand_id = p_brand_id
      and s.url is not null
      and (p_action_id is null or s.action_id = p_action_id)
      and s.shipped_at >= v_shipped_from
      and s.shipped_at < v_shipped_until
    order by s.shipped_at desc, s.id
    limit 500
  ) c;

  if v_from is null then
    return jsonb_build_object('changes', '[]'::jsonb, 'via', 'snippet', 'as_of', v_now);
  end if;
  v_day_from := (v_from at time zone 'UTC')::date;

  -- Analytics' purchases are the orders only when the snippet and the pixel
  -- credited no order with a value in the windows, and the property reports
  -- purchases at all, as ai_revenue_ledger decides.
  if not exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.goal in ('order', 'booking')
      and e.value is not null
      and e.currency is not null
      and e.occurred_at >= v_from
      and e.occurred_at < v_now
  ) then
    select exists (
      select 1
      from public.ga_channel_stats c
      where c.brand_id = p_brand_id
        and (c.purchase_revenue > 0 or c.transactions > 0)
    )
    into v_ga;
  end if;

  -- HubSpot's account currency, for deals without their own.
  if p_deals then
    select bi.settings -> 'portal' ->> 'currency'
    into v_currency
    from public.brand_integrations bi
    where bi.brand_id = p_brand_id
      and bi.provider = 'hubspot'
    limit 1;
  end if;

  with
  ships as materialized (
    select
      s.id,
      s.action_id,
      s.title,
      s.shipped_at,
      (s.shipped_at at time zone 'UTC')::date as ship_day,
      lower(public.normalize_page_path(s.url)) as page_key
    from public.ship_events s
    where s.brand_id = p_brand_id
      and s.url is not null
      and (p_action_id is null or s.action_id = p_action_id)
      and s.shipped_at >= v_shipped_from
      and s.shipped_at < v_shipped_until
    order by s.shipped_at desc, s.id
    limit 500
  ),
  -- The snippet's and the pixel's conversions on the changed pages. A value
  -- counts only with its currency.
  conversions as (
    select
      e.first_key,
      e.occurred_at,
      case when e.goal in ('order', 'booking') then 'order' else 'form' end as kind,
      case when e.currency is not null then e.value end as value,
      case when e.value is not null then e.currency end as currency
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.occurred_at >= v_from
      and e.occurred_at < v_now
      and e.first_key in (select s.page_key from ships s)
  ),
  conversion_windows as (
    select
      s.id as ship_id,
      case when c.occurred_at < s.shipped_at then 'before' else 'after' end as win,
      c.kind,
      c.value,
      c.currency
    from ships s
    join conversions c
      on c.first_key = s.page_key
     and c.occurred_at >= s.shipped_at - interval '30 days'
     and c.occurred_at < s.shipped_at + interval '30 days'
    -- With Analytics' purchases as the orders, the snippet's orders (none
    -- with a value) are left out: they may be the same purchases.
    where c.kind = 'form' or not v_ga
  ),
  -- Analytics' AI purchases on the changed pages, by whole UTC days.
  ga_rows as (
    select
      g.date,
      lower(public.normalize_page_path(g.landing_page)) as page_key,
      g.transactions,
      g.purchase_revenue
    from public.ga_ai_traffic_stats g
    where v_ga
      and g.brand_id = p_brand_id
      and g.date >= v_day_from
      and g.date <= (v_now at time zone 'UTC')::date
      and g.landing_page not in ('', '(not set)')
  ),
  ga_windows as (
    select
      x.ship_id,
      x.win,
      coalesce(sum(x.transactions), 0)::bigint as purchases,
      coalesce(sum(x.purchase_revenue), 0)::numeric as revenue
    from (
      select
        s.id as ship_id,
        case when g.date < s.ship_day then 'before' else 'after' end as win,
        g.transactions,
        g.purchase_revenue
      from ships s
      join ga_rows g
        on g.page_key = s.page_key
       and g.date >= s.ship_day - 30
       and g.date < s.ship_day + 30
    ) x
    group by x.ship_id, x.win
    having sum(x.transactions) > 0 or sum(x.purchase_revenue) > 0
  ),
  -- HubSpot's AI-sourced deals on the changed pages: won by their close
  -- date, open by their create date; lost ones aren't counted.
  deals as (
    select
      d.landing_key,
      case when d.is_won then 'won' else 'open' end as status,
      case when d.is_won then d.close_date else d.hs_created_at end as occurred_at,
      d.amount,
      case when d.amount is not null then coalesce(d.currency, v_currency) end as currency
    from public.hubspot_ai_deals d
    where p_deals
      and d.brand_id = p_brand_id
      and (d.is_won or not d.is_closed)
      and d.landing_key in (select s.page_key from ships s)
  ),
  deal_windows as (
    select
      s.id as ship_id,
      case when d.occurred_at < s.shipped_at then 'before' else 'after' end as win,
      d.status,
      d.amount,
      d.currency
    from ships s
    join deals d
      on d.landing_key = s.page_key
     and d.occurred_at >= s.shipped_at - interval '30 days'
     and d.occurred_at < s.shipped_at + interval '30 days'
     and d.occurred_at < v_now
  ),
  order_money as (
    select w.ship_id, w.win, w.currency, count(*)::bigint as n, sum(w.value)::numeric as amount
    from conversion_windows w
    where w.kind = 'order'
      and w.currency is not null
    group by w.ship_id, w.win, w.currency
  ),
  conversion_counts as (
    select
      w.ship_id,
      w.win,
      count(*) filter (where w.kind = 'order')::bigint as orders,
      count(*) filter (where w.kind = 'form')::bigint as forms
    from conversion_windows w
    group by w.ship_id, w.win
  ),
  deal_money as (
    select
      w.ship_id,
      w.win,
      w.status,
      w.currency,
      count(*)::bigint as n,
      coalesce(sum(w.amount), 0)::numeric as amount
    from deal_windows w
    group by w.ship_id, w.win, w.status, w.currency
  ),
  -- The changes with a record in either window, the newest first.
  listed as (
    select s.*
    from ships s
    where exists (select 1 from conversion_windows w where w.ship_id = s.id)
       or exists (select 1 from ga_windows w where w.ship_id = s.id)
       or exists (select 1 from deal_windows w where w.ship_id = s.id)
    order by s.shipped_at desc, s.id
    limit v_limit
  ),
  windows as (
    select
      l.id as ship_id,
      k.win,
      jsonb_build_object(
        'orders', case when v_ga then jsonb_build_object(
          'count', coalesce(g.purchases, 0),
          'revenue', case when coalesce(g.revenue, 0) > 0 then jsonb_build_array(
            jsonb_build_object('currency', null::text, 'count', g.purchases, 'amount', g.revenue)
          ) else '[]'::jsonb end
        ) else jsonb_build_object(
          'count', coalesce(c.orders, 0),
          'revenue', coalesce((
            select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
              order by m.n desc, m.amount desc, m.currency)
            from order_money m
            where m.ship_id = l.id
              and m.win = k.win
          ), '[]'::jsonb)
        ) end,
        'forms', coalesce(c.forms, 0),
        'deals', case when p_deals then jsonb_build_object(
          'won_count', (
            select coalesce(sum(m.n), 0) from deal_money m
            where m.ship_id = l.id and m.win = k.win and m.status = 'won'
          ),
          'open_count', (
            select coalesce(sum(m.n), 0) from deal_money m
            where m.ship_id = l.id and m.win = k.win and m.status = 'open'
          ),
          'won', coalesce((
            select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
              order by m.n desc, m.amount desc, m.currency)
            from deal_money m
            where m.ship_id = l.id and m.win = k.win and m.status = 'won'
          ), '[]'::jsonb),
          'open', coalesce((
            select jsonb_agg(jsonb_build_object('currency', m.currency, 'count', m.n, 'amount', m.amount)
              order by m.n desc, m.amount desc, m.currency)
            from deal_money m
            where m.ship_id = l.id and m.win = k.win and m.status = 'open'
          ), '[]'::jsonb)
        ) end
      ) as figures
    from listed l
    cross join (values ('before'), ('after')) as k(win)
    left join conversion_counts c on c.ship_id = l.id and c.win = k.win
    left join ga_windows g on g.ship_id = l.id and g.win = k.win
  )
  select jsonb_build_object(
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'action_id', a.id,
        'action_no', a.action_no,
        'brand_no', a.brand_no,
        'title', l.title,
        'shipped_at', l.shipped_at,
        'page', l.page_key,
        'outcome', m.outcome,
        'confidence', m.confidence,
        'effect', m.metrics -> 0 -> 'effect',
        'checkpoint', m.checkpoint,
        'before', (select w.figures from windows w where w.ship_id = l.id and w.win = 'before'),
        'after', (select w.figures from windows w where w.ship_id = l.id and w.win = 'after')
      ) order by l.shipped_at desc, l.id)
      from listed l
      left join public.impact_measurements m on m.ship_event_id = l.id
      left join public.actions a on a.id = l.action_id and a.brand_id = p_brand_id
    ), '[]'::jsonb),
    'via', case when v_ga then 'ga4' else 'snippet' end,
    'as_of', v_now
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.ai_revenue_by_change(uuid, timestamptz, timestamptz, uuid, boolean, integer)
  from public, anon;
grant execute on function public.ai_revenue_by_change(uuid, timestamptz, timestamptz, uuid, boolean, integer)
  to authenticated, service_role;

comment on function public.ai_revenue_by_change(uuid, timestamptz, timestamptz, uuid, boolean, integer) is
  'Revenue ledger › AI revenue on changed pages (00620): for each change with a page address the Proof Engine logged (ship_events, 00421) in the range, or the action''s, the AI orders (the snippet''s and the Shopify pixel''s per currency, or Google Analytics'' purchases when the ledger reads those, 00612), forms and, with p_deals, HubSpot''s won and open deals per currency on its page in the 30 days before it went live and the 30 days after it (to now while fewer have passed), with its action''s code and its measurement. Only changes whose page had a record, never added across currencies or between orders and deals. Security definer, for a person who can access the brand (can_access_brand) and for the service role. Anyone else reads null.';

notify pgrst, 'reload schema';
