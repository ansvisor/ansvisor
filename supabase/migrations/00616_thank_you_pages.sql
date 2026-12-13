-- ============================================================================
-- 00616: thank-you pages count conversions without code
-- ============================================================================
-- Conversions from AI visits (CE-017, 00286) needed a call in the site's own
-- code for anything but a form with an email field. A brand now lists its
-- thank-you pages instead (Settings › Brands › Tracking › Conversions from
-- AI visits, owner, 13 Dec 2026): a part of the address and a goal. When a
-- visitor the snippet follows (an AI visitor, with conversions on) reaches a
-- page whose address contains it, that is a conversion of the goal. All
-- plans.
--
--   * brand_thank_you_pages: at most 20 a brand. `url_contains` is matched
--     without regard to case against the page's path and query string, never
--     its host: `match_key` is how it is compared, decoded and lowercased,
--     without a trailing slash (thank_you_page_key), as the journeys' page
--     keys are (page_key, 00286). An optional fixed value with its currency
--     ("50 USD a demo") is written on each conversion. Members who may see
--     the brand read them; its Admins and Managers add, change and remove
--     them.
--   * A conversion is a real ai_traffic_events row (kind 'conversion',
--     origin 'page', page_rule_id its page), so every reader of conversions
--     (the Revenue ledger, the Content Editor, impact, the pipeline, MCP,
--     Chat) has it with nothing to change. The origin check gains 'page', NOT
--     VALID, so no row is read to add it. page_rule_id has no foreign key and
--     no index: a page's rows are found through the brand's conversions index
--     (00287, brand_id, occurred_at) and removed with the page (the delete
--     trigger below).
--   * The server counts them as the pageviews come (record_thank_you_
--     conversion, service role only): once per visitor per page a UTC day,
--     never when a call, a form or a Shopify order of the same goal from the
--     same visitor came in the 30 minutes before, and within the visitor's
--     conversions a day. A call, a form or an order that comes after takes
--     the page's conversions of its goal from the 30 minutes before away
--     (drop_thank_you_conversions): the site's own count wins. Both take the
--     visitor's lock, so the two orders can't both count.
--   * apply_thank_you_page(brand, page) counts the page on the brand's stored
--     pageviews of the last 30 days when it is saved or changed, by the same
--     rules, at most 20,000 pageviews, run by the brand's Admins and Managers
--     for one brand on save. Rows it can't explain from a stored pageview
--     (the stored address has no query string) are kept when they were
--     counted under the page's current address, and take its goal and value.
--     Idempotent: it removes the page's rows it re-derives, then adds them.
--   * thank_you_page_counts(brand, days): each page's conversions, for its
--     row in Settings, read under the caller's own policies.
--
-- Schema and functions only (CLAUDE.md rule 2): a new, empty table with its
-- index, one nullable column, two NOT VALID checks and functions. Nothing is
-- filled; nothing is indexed on ai_traffic_events.

-- ── How an address is compared ──────────────────────────────────────────────

-- The part of an address a thank-you page is compared by: decoded where it
-- can be (url_decode_safe), lowercased, any #fragment and surrounding space
-- dropped, and the path's trailing slash too ("/thank-you/" and "/thank-you"
-- are one), its query string kept. Compared against a page's path as
-- page_key keeps it, then its decoded, lowercased query string.
create or replace function public.thank_you_page_key(p_url_contains text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when strpos(s.f, '?') > 0
      then rtrim(split_part(s.f, '?', 1), '/') || substr(s.f, strpos(s.f, '?'))
    else rtrim(s.f, '/')
  end
  from (
    select lower(
      public.url_decode_safe(split_part(btrim(coalesce(p_url_contains, '')), '#', 1))
    ) as f
  ) s;
$$;

comment on function public.thank_you_page_key(text) is
  '00616: how a thank-you page''s address part is compared: decoded, lowercased, without a #fragment or the path''s trailing slash, its query string kept.';

-- ── The pages ───────────────────────────────────────────────────────────────

create table if not exists public.brand_thank_you_pages (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  url_contains text not null
    constraint brand_thank_you_pages_url_contains check (
      char_length(url_contains) between 2 and 200
      and url_contains = btrim(url_contains)
      and public.thank_you_page_key(url_contains) ~ '[[:alnum:]]'
    ),
  match_key text generated always as (public.thank_you_page_key(url_contains)) stored,
  goal text not null
    constraint brand_thank_you_pages_goal
      check (goal in ('signup', 'demo', 'order', 'booking', 'newsletter', 'custom')),
  value numeric(14, 2)
    constraint brand_thank_you_pages_value check (value is null or value between 0 and 1000000000),
  currency text
    constraint brand_thank_you_pages_currency check (currency is null or currency ~ '^[A-Z]{3}$'),
  -- When the address was saved as it is now: a conversion counted earlier
  -- under another address goes on the next apply_thank_you_page.
  matched_since timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brand_thank_you_pages_value_currency check ((value is null) = (currency is null))
);

-- One page per address a brand; the server and Settings read a brand's pages by it.
create unique index if not exists brand_thank_you_pages_brand_key
  on public.brand_thank_you_pages (brand_id, match_key);

drop trigger if exists trg_brand_thank_you_pages_updated_at on public.brand_thank_you_pages;
create trigger trg_brand_thank_you_pages_updated_at
  before update on public.brand_thank_you_pages
  for each row execute function public.handle_updated_at();

-- At most 20 a brand, added one at a time per brand so two can't pass
-- together; a page stays with its brand; who added it and since when its
-- address counts are the database's, never the client's.
create or replace function public.guard_brand_thank_you_pages()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.brand_id is distinct from old.brand_id then
      raise exception 'a thank-you page stays with its brand' using errcode = '42501';
    end if;
    new.created_by := old.created_by;
    new.matched_since := case
      when public.thank_you_page_key(new.url_contains) is distinct from old.match_key then now()
      else old.matched_since
    end;
    return new;
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('brand_thank_you_pages:' || new.brand_id::text, 0)
  );
  if (
    select count(*) from public.brand_thank_you_pages t where t.brand_id = new.brand_id
  ) >= 20 then
    raise exception 'a brand has at most 20 thank-you pages' using errcode = 'check_violation';
  end if;
  new.created_by := auth.uid();
  new.matched_since := now();
  return new;
end;
$$;

drop trigger if exists brand_thank_you_pages_guard on public.brand_thank_you_pages;
create trigger brand_thank_you_pages_guard
  before insert or update on public.brand_thank_you_pages
  for each row execute function public.guard_brand_thank_you_pages();

-- A page removed takes its conversions with it, however it is removed.
create or replace function public.forget_thank_you_page_conversions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ai_traffic_events e
  where e.brand_id = old.brand_id
    and e.kind = 'conversion'
    and e.page_rule_id = old.id;
  return old;
end;
$$;

drop trigger if exists brand_thank_you_pages_forget_conversions on public.brand_thank_you_pages;
create trigger brand_thank_you_pages_forget_conversions
  after delete on public.brand_thank_you_pages
  for each row execute function public.forget_thank_you_page_conversions();

alter table public.brand_thank_you_pages enable row level security;
revoke all on table public.brand_thank_you_pages from anon, authenticated;
grant select, insert, update, delete on table public.brand_thank_you_pages to authenticated;
grant all on table public.brand_thank_you_pages to service_role;

drop policy if exists "brand_thank_you_pages: member read" on public.brand_thank_you_pages;
create policy "brand_thank_you_pages: member read"
  on public.brand_thank_you_pages
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_thank_you_pages: admin/manager insert" on public.brand_thank_you_pages;
create policy "brand_thank_you_pages: admin/manager insert"
  on public.brand_thank_you_pages
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_thank_you_pages: admin/manager update" on public.brand_thank_you_pages;
create policy "brand_thank_you_pages: admin/manager update"
  on public.brand_thank_you_pages
  for update
  to authenticated
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  )
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_thank_you_pages: admin/manager delete" on public.brand_thank_you_pages;
create policy "brand_thank_you_pages: admin/manager delete"
  on public.brand_thank_you_pages
  for delete
  to authenticated
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

-- A demo brand's pages are refused, as every brand table people write (00381).
create or replace trigger brand_thank_you_pages_refuse_demo_brand_writes
  before insert or update or delete on public.brand_thank_you_pages
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_thank_you_pages is
  'Thank-you pages (00616): a part of an address and a goal; an AI visitor the snippet follows who reaches a page whose path and query string contain it converts (ai_traffic_events, origin ''page''). At most 20 a brand; members read, Admins and Managers write.';
comment on column public.brand_thank_you_pages.url_contains is
  'The part of the address as the person typed it ("/thank-you"), matched without regard to case against the path and query string, never the host.';
comment on column public.brand_thank_you_pages.match_key is
  'url_contains as it is compared (thank_you_page_key): decoded, lowercased, without the path''s trailing slash.';
comment on column public.brand_thank_you_pages.value is
  'An optional fixed value written on each conversion, with currency; the page itself never says an amount.';

-- ── Their conversions ───────────────────────────────────────────────────────

alter table public.ai_traffic_events
  add column if not exists page_rule_id uuid;

comment on column public.ai_traffic_events.page_rule_id is
  '00616: the thank-you page (brand_thank_you_pages) a conversion with origin ''page'' was counted by; null otherwise. No foreign key and no index: found through the brand''s conversions index.';

alter table public.ai_traffic_events
  drop constraint if exists ai_traffic_events_origin_check,
  add constraint ai_traffic_events_origin_check
    check (origin in ('call', 'form', 'shopify', 'page')) not valid;

alter table public.ai_traffic_events
  drop constraint if exists ai_traffic_events_page_rule,
  add constraint ai_traffic_events_page_rule
    check (page_rule_id is null or (kind = 'conversion' and origin = 'page')) not valid;

-- A pageview the server stored, on one of the brand's thank-you pages: its
-- conversion, unless the visitor has one from this page today (UTC), a
-- call, a form or a Shopify order of the page's goal came in the 30 minutes
-- before, or the visitor has its day's conversions already. The page is read
-- here, by its brand, so a page changed or removed since the server read it
-- counts as it is now. The visitor's lock is drop_thank_you_conversions'
-- too. The service role only (the API server, for the brand its tracking
-- code names).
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
      and e.origin in ('call', 'form', 'shopify')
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

revoke all on function public.record_thank_you_conversion(
  uuid, uuid, text, text, text, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.record_thank_you_conversion(
  uuid, uuid, text, text, text, text, text, timestamptz
) to service_role;

comment on function public.record_thank_you_conversion(
  uuid, uuid, text, text, text, text, text, timestamptz
) is
  '00616: a stored pageview on a thank-you page counts as its conversion (origin ''page''): once per visitor per page a UTC day, never after a call, form or Shopify order of the goal in the 30 minutes before, within the visitor''s conversions a day. Service role only.';

-- A call, a form or a Shopify order the server stored for a visitor: the
-- conversions thank-you pages counted for the same goal in the 30 minutes
-- before go, so the site's own count wins. The service role only.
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
    and e.goal = p_goal;
  get diagnostics v_dropped = row_count;
  return v_dropped;
end;
$$;

revoke all on function public.drop_thank_you_conversions(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.drop_thank_you_conversions(uuid, text, text) to service_role;

comment on function public.drop_thank_you_conversions(uuid, text, text) is
  '00616: after a call, form or Shopify order, the visitor''s thank-you page conversions of the same goal in the 30 minutes before are removed: the site''s own count wins. Service role only.';

-- A thank-you page saved or changed counts on the brand's stored pageviews
-- of the last 30 days (the attribution window), by the rules above, at most
-- 20,000 of them, the latest first:
--   1. the page's rows a stored pageview explains in the window go (they
--      are added again in 4), and so do those it doesn't explain that were
--      counted before the address last changed;
--   2. the rows kept (counted from the query string, which isn't stored, or
--      older than the window) take the page's goal and fixed value;
--   3. a row a call, a form or a Shopify order of its goal from the visitor
--      is within 30 minutes of goes;
--   4. each visitor's first pageview of the page a day becomes a conversion,
--      unless the page has one for that visitor that day or a call, a form
--      or an order of the goal is within 30 minutes.
-- Idempotent, for one brand, through the journey (brand_id, visitor_id,
-- occurred_at) and conversions (brand_id, occurred_at) indexes. A page that
-- no longer exists has its rows removed. Returns the page's conversions of
-- the last 30 days. For the brand's Admins and Managers who can access it.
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
        and c.origin in ('call', 'form', 'shopify')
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
        and c.origin in ('call', 'form', 'shopify')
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

revoke all on function public.apply_thank_you_page(uuid, uuid) from public, anon;
grant execute on function public.apply_thank_you_page(uuid, uuid) to authenticated;

comment on function public.apply_thank_you_page(uuid, uuid) is
  '00616: a thank-you page saved or changed counts on the brand''s stored pageviews of the last 30 days (at most 20,000), idempotently, by the ingest rules; rows counted from a query string under its current address are kept and take its goal and value. Returns its conversions of the last 30 days. The brand''s Admins and Managers only.';

-- Each thank-you page's conversions in the last p_days days (1–365), for
-- its row in Settings. Read under the caller's own policies (security
-- invoker): a brand they can't see reads as none.
create or replace function public.thank_you_page_counts(
  p_brand_id uuid,
  p_days integer default 30
)
returns table (rule_id uuid, conversions bigint)
language sql
stable
set search_path = ''
as $$
  select e.page_rule_id, count(*)
  from public.ai_traffic_events e
  where e.brand_id = p_brand_id
    and e.kind = 'conversion'
    and e.occurred_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
    and e.page_rule_id is not null
  group by e.page_rule_id;
$$;

revoke all on function public.thank_you_page_counts(uuid, integer) from public, anon;
grant execute on function public.thank_you_page_counts(uuid, integer) to authenticated, service_role;

comment on function public.thank_you_page_counts(uuid, integer) is
  '00616: each thank-you page''s conversions in the last p_days days, read under the caller''s own policies.';

notify pgrst, 'reload schema';
