-- ============================================================================
-- 00761: a form and the thank-you page after it are one lead
-- ============================================================================
-- A thank-you page (00616, 00619) gave way to the site's own count of the same
-- conversion only when both had the same goal. A form the snippet catches is
-- a sign-up unless the site says otherwise, so a page kept as "demo" behind
-- that form counted the same person twice: one sign-up and one demo.
--
-- The three functions now compare what kind of conversion it is, as
-- record_site_event_conversion already does (00619): orders and bookings are
-- orders, every other goal is a form, the Revenue ledger's own split (00612).
--
--   * record_thank_you_conversion: a page isn't counted when the site counted
--     one of its kind from the visitor in the 30 minutes before;
--   * drop_thank_you_conversions: one the site counts after takes the page's
--     of its kind from the 30 minutes before away;
--   * apply_thank_you_page: the same, when a page is saved.
--
-- An order and a form stay two. Everything else in the bodies is 00619's and
-- 00616's, as are the signatures and the grants.
--
-- Functions only: no row is changed here. A page's last 30 days follow the
-- new rule the next time it is saved.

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
      and (e.goal in ('order', 'booking')) = (v_rule.goal in ('order', 'booking'))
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

create or replace function public.drop_thank_you_conversions(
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
    and e.origin = 'page'
    and (e.goal in ('order', 'booking')) = (p_goal in ('order', 'booking'));
  get diagnostics v_dropped = row_count;
  return v_dropped;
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
        and (c.goal in ('order', 'booking')) = (e.goal in ('order', 'booking'))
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
        and (c.goal in ('order', 'booking')) = (v_rule.goal in ('order', 'booking'))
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
  '00616, 00619, 00761: a stored pageview on a thank-you page counts as its conversion (origin ''page''): once per visitor per page a UTC day, never after a call, form, Shopify order, analytics event or embedded form of its kind (orders and bookings, or forms) in the 30 minutes before, within the visitor''s conversions a day. Service role only.';

comment on function public.drop_thank_you_conversions(uuid, text, text) is
  '00616, 00761: after the site''s own count of a conversion, the visitor''s thank-you page conversions of its kind (orders and bookings, or forms) in the 30 minutes before are removed: the site''s own count wins. Service role only.';

comment on function public.apply_thank_you_page(uuid, uuid) is
  '00616, 00619, 00761: a thank-you page saved or changed counts on the brand''s stored pageviews of the last 30 days (at most 20,000), idempotently, by the ingest rules (a call, form, Shopify order, analytics event or embedded form of its kind within 30 minutes wins); rows counted from a query string under its current address are kept and take its goal and value. Returns its conversions of the last 30 days. The brand''s Admins and Managers only.';

notify pgrst, 'reload schema';
