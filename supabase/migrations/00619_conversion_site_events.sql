-- ============================================================================
-- 00619: the site's own purchase and lead events, and embedded forms
-- ============================================================================
-- Conversion setup, part 6 (owner, 13 Dec 2026). Two gaps were left: a store
-- without Shopify (ikas, Ticimax, WooCommerce, IdeaSoft…) whose order amount
-- is only in its Google Analytics or Tag Manager events, and forms embedded
-- from another site (Typeform, Calendly, HubSpot) that never open a
-- thank-you page. With conversions on, the tracking snippet now also counts,
-- for a visitor it follows and with the same consent:
--
--   * 'analytics': the page's own GA4 `purchase` (an order, with its value
--     and currency, only with its transaction_id, kept as order_ref's hash)
--     and `generate_lead` (a form), pushed to dataLayer or sent with gtag.
--     Never its items or anything about the customer.
--   * 'embed': a Typeform submitted, a Calendly meeting booked, a HubSpot
--     form sent, from each vendor's own message to the page. Never what was
--     typed.
--
-- They are real ai_traffic_events conversions, so every reader of
-- conversions (the Revenue ledger, the Content Editor, impact, the
-- pipeline, MCP, Chat, conversion_setup_facts) has them with nothing to
-- change. The origin check gains both, NOT VALID, so no row is read to add
-- it.
--
-- One customer is counted once (owner's decision, 00614). The server writes
-- them through record_site_event_conversion, under the visitor's lock that
-- the thank-you pages' functions take (00616):
--   * an order counts once by its id: none with the same order_ref in the
--     brand in the last 30 days (the attribution window), or ever for the
--     visitor (00286's unique index);
--   * without an id, the snippet's analytics and embedded forms tell a
--     conversion of a class once in 30 minutes: an embedded form and a
--     generate_lead pushed for it are one lead;
--   * the site's own count wins: never when a call, a form or a Shopify
--     order of the same class (orders and bookings are orders, the rest
--     forms, as the Revenue ledger splits them, 00612) came from the visitor
--     in the 30 minutes before. GA4's events don't carry the site's goals,
--     so it is the class, not the goal, that says two are one;
--   * within the visitor's conversions a day, as the server's
--     VISITOR_LIMITS.conversion.
-- A call, a form or a Shopify order stored after takes the visitor's
-- analytics and embedded conversions of its class from the 30 minutes
-- before away (drop_site_event_conversions), as it does a thank-you page's.
-- And thank-you pages now give way to analytics and embedded conversions
-- too: record_thank_you_conversion and apply_thank_you_page are 00616's,
-- with the two origins added to the site's own counts; the server drops a
-- page's conversions of the goal after one is stored, as after a call.
--
-- Schema and functions only (CLAUDE.md rule 2): a NOT VALID check and
-- functions. Nothing is filled, and nothing is indexed on ai_traffic_events:
-- the brand's order_ref is read through its conversions index (00287,
-- brand_id, occurred_at desc) for 30 days, a visitor's rows through the
-- journey index (00286, brand_id, visitor_id, occurred_at).

alter table public.ai_traffic_events
  drop constraint if exists ai_traffic_events_origin_check,
  add constraint ai_traffic_events_origin_check
    check (origin in ('call', 'form', 'shopify', 'page', 'analytics', 'embed')) not valid;

-- ── The snippet's analytics and embedded forms ──────────────────────────────

-- An analytics or embedded conversion the server read for a visitor the
-- snippet follows: stored unless the rules above say it is one already
-- counted. True when stored. The service role only (the API server, for the
-- brand its tracking code names).
create or replace function public.record_site_event_conversion(
  p_brand_id uuid,
  p_visitor_id text,
  p_origin text,
  p_goal text,
  p_label text,
  p_url text,
  p_value numeric,
  p_currency text,
  p_order_ref text,
  p_first_source text,
  p_first_url text,
  p_first_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order boolean := p_goal in ('order', 'booking');
begin
  if p_origin is null or p_origin not in ('analytics', 'embed') then
    return false;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('ai_traffic_events:' || p_brand_id::text || ':' || p_visitor_id, 0)
  );

  if p_order_ref is not null then
    -- An order counts once by its id.
    if exists (
      select 1
      from public.ai_traffic_events e
      where e.brand_id = p_brand_id
        and e.kind = 'conversion'
        and e.occurred_at >= now() - interval '30 days'
        and e.order_ref = p_order_ref
    ) then
      return false;
    end if;
  elsif exists (
    -- Without one, once a class in 30 minutes.
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.visitor_id = p_visitor_id
      and e.occurred_at >= now() - interval '30 minutes'
      and e.kind = 'conversion'
      and e.origin in ('analytics', 'embed')
      and (e.goal in ('order', 'booking')) = v_order
  ) then
    return false;
  end if;

  -- The site's own count wins.
  if exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.visitor_id = p_visitor_id
      and e.occurred_at >= now() - interval '30 minutes'
      and e.kind = 'conversion'
      and e.origin in ('call', 'form', 'shopify')
      and (e.goal in ('order', 'booking')) = v_order
  ) then
    return false;
  end if;

  -- The visitor's conversions a day (the server's VISITOR_LIMITS.conversion).
  if (
    select count(*)
    from (
      select 1
      from public.ai_traffic_events e
      where e.brand_id = p_brand_id
        and e.visitor_id = p_visitor_id
        and e.occurred_at >= now() - interval '1 day'
        and e.kind = 'conversion'
      limit 10
    ) recent
  ) >= 10 then
    return false;
  end if;

  begin
    insert into public.ai_traffic_events (
      brand_id, visitor_id, kind, url, goal, label, origin, value, currency, order_ref,
      first_source, first_url, first_at
    ) values (
      p_brand_id, p_visitor_id, 'conversion', p_url, p_goal, p_label, p_origin, p_value,
      p_currency, p_order_ref, p_first_source, p_first_url, p_first_at
    );
  exception
    -- The visitor's order, counted more than 30 days ago (00286's unique index).
    when unique_violation then
      return false;
  end;
  return true;
end;
$$;

revoke all on function public.record_site_event_conversion(
  uuid, text, text, text, text, text, numeric, text, text, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.record_site_event_conversion(
  uuid, text, text, text, text, text, numeric, text, text, text, text, timestamptz
) to service_role;

comment on function public.record_site_event_conversion(
  uuid, text, text, text, text, text, numeric, text, text, text, text, timestamptz
) is
  '00619: a conversion from the page''s own analytics events or an embedded form (origin ''analytics'' or ''embed''), stored unless already counted: an order once by its id in the brand in 30 days, otherwise once a class (orders, forms) in 30 minutes, never after a call, form or Shopify order of the class in the 30 minutes before, within the visitor''s conversions a day. Service role only.';

-- A call, a form or a Shopify order the server stored for a visitor: the
-- analytics and embedded conversions of its class in the 30 minutes before
-- go, so the site's own count wins. The service role only.
create or replace function public.drop_site_event_conversions(
  p_brand_id uuid,
  p_visitor_id text,
  p_goal text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dropped integer;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('ai_traffic_events:' || p_brand_id::text || ':' || p_visitor_id, 0)
  );
  delete from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.visitor_id = p_visitor_id
    and e.occurred_at >= now() - interval '30 minutes'
    and e.kind = 'conversion'
    and e.origin in ('analytics', 'embed')
    and (e.goal in ('order', 'booking')) = (p_goal in ('order', 'booking'));
  get diagnostics v_dropped = row_count;
  return v_dropped;
end;
$$;

revoke all on function public.drop_site_event_conversions(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.drop_site_event_conversions(uuid, text, text) to service_role;

comment on function public.drop_site_event_conversions(uuid, text, text) is
  '00619: after a call, form or Shopify order, the visitor''s analytics and embedded-form conversions of the same class (orders, forms) in the 30 minutes before are removed: the site''s own count wins. Service role only.';

-- ── Thank-you pages give way to them (00616's, two origins added) ────────────

create or replace function public.record_thank_you_conversion(
  p_brand_id uuid,
  p_rule_id uuid,
  p_target text,
  p_visitor_id text,
  p_url text,
  p_first_source text,
  p_first_url text,
  p_first_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.brand_thank_you_pages%rowtype;
begin
  select * into v_rule
  from public.brand_thank_you_pages r
  where r.id = p_rule_id
    and r.brand_id = p_brand_id;
  if not found
    or coalesce(v_rule.match_key, '') = ''
    or strpos(lower(coalesce(p_target, '')), v_rule.match_key) = 0
  then
    return false;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('ai_traffic_events:' || p_brand_id::text || ':' || p_visitor_id, 0)
  );

  -- Once per visitor per page a day.
  if exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.visitor_id = p_visitor_id
      and e.occurred_at >= date_trunc('day', now(), 'UTC')
      and e.kind = 'conversion'
      and e.page_rule_id = p_rule_id
  ) then
    return false;
  end if;

  -- The site's own count wins.
  if exists (
    select 1
    from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.visitor_id = p_visitor_id
      and e.occurred_at >= now() - interval '30 minutes'
      and e.kind = 'conversion'
      and e.origin in ('call', 'form', 'shopify', 'analytics', 'embed')
      and e.goal = v_rule.goal
  ) then
    return false;
  end if;

  -- The visitor's conversions a day (the server's VISITOR_LIMITS.conversion).
  if (
    select count(*)
    from (
      select 1
      from public.ai_traffic_events e
      where e.brand_id = p_brand_id
        and e.visitor_id = p_visitor_id
        and e.occurred_at >= now() - interval '1 day'
        and e.kind = 'conversion'
      limit 10
    ) recent
  ) >= 10 then
    return false;
  end if;

  insert into public.ai_traffic_events (
    brand_id, visitor_id, kind, url, goal, origin, value, currency,
    first_source, first_url, first_at, page_rule_id
  ) values (
    p_brand_id, p_visitor_id, 'conversion', p_url, v_rule.goal, 'page', v_rule.value,
    v_rule.currency, p_first_source, p_first_url, p_first_at, p_rule_id
  );
  return true;
end;
$$;

create or replace function public.apply_thank_you_page(
  p_brand_id uuid,
  p_rule_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.brand_thank_you_pages%rowtype;
  v_since timestamptz := now() - interval '30 days';
  v_cap constant integer := 20000;
  v_count integer;
begin
  -- can_access_brand: the brand is the caller's organization's and theirs to
  -- see; then the caller's role.
  if auth.uid() is null
    or not public.can_access_brand(p_brand_id)
    or not exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
    )
  then
    raise exception 'only the brand''s admins and managers apply its thank-you pages'
      using errcode = '42501';
  end if;

  select * into v_rule
  from public.brand_thank_you_pages r
  where r.id = p_rule_id
    and r.brand_id = p_brand_id;

  if not found then
    delete from public.ai_traffic_events e
    where e.brand_id = p_brand_id
      and e.kind = 'conversion'
      and e.page_rule_id = p_rule_id;
    return 0;
  end if;

  -- 1.
  delete from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.kind = 'conversion'
    and e.page_rule_id = p_rule_id
    and (
      (e.occurred_at >= v_since and strpos(e.page_key, v_rule.match_key) > 0)
      or (e.occurred_at < v_rule.matched_since and strpos(e.page_key, v_rule.match_key) = 0)
    );

  -- 2.
  update public.ai_traffic_events e
  set goal = v_rule.goal,
      value = v_rule.value,
      currency = v_rule.currency
  where e.brand_id = p_brand_id
    and e.kind = 'conversion'
    and e.page_rule_id = p_rule_id
    and (e.goal, e.value, e.currency) is distinct from (v_rule.goal, v_rule.value, v_rule.currency);

  -- 3.
  delete from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.kind = 'conversion'
    and e.page_rule_id = p_rule_id
    and exists (
      select 1
      from public.ai_traffic_events c
      where c.brand_id = p_brand_id
        and c.visitor_id = e.visitor_id
        and c.occurred_at between e.occurred_at - interval '30 minutes'
          and e.occurred_at + interval '30 minutes'
        and c.kind = 'conversion'
        and c.origin in ('call', 'form', 'shopify', 'analytics', 'embed')
        and c.goal = e.goal
    );

  -- 4.
  insert into public.ai_traffic_events (
    brand_id, visitor_id, kind, url, goal, origin, value, currency,
    first_source, first_url, first_at, occurred_at, page_rule_id
  )
  select
    p_brand_id, f.visitor_id, 'conversion', f.url, v_rule.goal, 'page', v_rule.value,
    v_rule.currency, f.first_source, f.first_url, f.first_at, f.occurred_at, p_rule_id
  from (
    select distinct on (m.visitor_id, m.day)
      m.visitor_id, m.day, m.url, m.first_source, m.first_url, m.first_at, m.occurred_at
    from (
      select
        e.visitor_id,
        (e.occurred_at at time zone 'UTC')::date as day,
        e.url,
        e.first_source,
        e.first_url,
        e.first_at,
        e.occurred_at
      from public.ai_traffic_events e
      where e.brand_id = p_brand_id
        and e.kind = 'page'
        and e.occurred_at >= v_since
        and strpos(e.page_key, v_rule.match_key) > 0
      order by e.occurred_at desc
      limit v_cap
    ) m
    order by m.visitor_id, m.day, m.occurred_at
  ) f
  where not exists (
      select 1
      from public.ai_traffic_events k
      where k.brand_id = p_brand_id
        and k.visitor_id = f.visitor_id
        and k.occurred_at >= f.day::timestamp at time zone 'UTC'
        and k.occurred_at < (f.day + 1)::timestamp at time zone 'UTC'
        and k.kind = 'conversion'
        and k.page_rule_id = p_rule_id
    )
    and not exists (
      select 1
      from public.ai_traffic_events c
      where c.brand_id = p_brand_id
        and c.visitor_id = f.visitor_id
        and c.occurred_at between f.occurred_at - interval '30 minutes'
          and f.occurred_at + interval '30 minutes'
        and c.kind = 'conversion'
        and c.origin in ('call', 'form', 'shopify', 'analytics', 'embed')
        and c.goal = v_rule.goal
    );

  select count(*)::integer into v_count
  from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.kind = 'conversion'
    and e.occurred_at >= v_since
    and e.page_rule_id = p_rule_id;
  return v_count;
end;
$$;

comment on function public.record_thank_you_conversion(
  uuid, uuid, text, text, text, text, text, timestamptz
) is
  '00616, 00619: a stored pageview on a thank-you page counts as its conversion (origin ''page''): once per visitor per page a UTC day, never after a call, form, Shopify order, analytics event or embedded form of the goal in the 30 minutes before, within the visitor''s conversions a day. Service role only.';

comment on function public.apply_thank_you_page(uuid, uuid) is
  '00616, 00619: a thank-you page saved or changed counts on the brand''s stored pageviews of the last 30 days (at most 20,000), idempotently, by the ingest rules (a call, form, Shopify order, analytics event or embedded form of its goal within 30 minutes wins); rows counted from a query string under its current address are kept and take its goal and value. Returns its conversions of the last 30 days. The brand''s Admins and Managers only.';

notify pgrst, 'reload schema';
