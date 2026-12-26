-- ============================================================================
-- 00704: where AI bots get stuck on the brand's site (#3834)
-- ============================================================================
-- AI Traffic's AI bots tab counts hits, not the ones that failed. This reads
-- the pages a verified AI bot got an error on, from the status each request
-- was stored with (ai_bot_events.status, 00183), kept 90 days.
--
-- One row per page, bot type and kind of error:
--   * blocked: 401, 403, 429 (a firewall, a login or a rate limit);
--   * missing: 404, 410;
--   * server: 5xx.
-- A row leaves the list once a bot of the same type reads the page after its
-- last error: a 2xx or a 304, and for a missing page a redirect too, which is
-- its fix. A file bots ask for by habit (robots.txt, llms.txt, a sitemap at
-- the usual address, /.well-known/) that isn't there is no page to bring back,
-- so only its other errors count.
--
-- Schema and functions only: nothing is backfilled. Both indexes read all of
-- ai_bot_events once. On a large table, build them by hand first with
-- `create index concurrently`, which doesn't hold back the ingest's writes;
-- these statements then find them in place.

-- The errors, and the requests sent without a status, of a brand's range.
create index if not exists ai_bot_events_error_idx
  on public.ai_bot_events (brand_id, occurred_at desc)
  where status is null or status >= 400;

-- A page's last read by a type of bot.
create index if not exists ai_bot_events_page_idx
  on public.ai_bot_events (brand_id, page, bot_type, occurred_at desc);

create or replace function public.ai_bot_errors(
  p_brand_id uuid,
  p_since date,
  p_until date,
  p_limit integer default 100,
  p_page text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  -- Rows are kept 90 days (bot-ingest.js EVENT_RETENTION_DAYS), by UTC day.
  v_since date := greatest(
    coalesce(p_since, (now() at time zone 'utc')::date - 89),
    (now() at time zone 'utc')::date - 89
  );
  v_until date := coalesce(p_until, (now() at time zone 'utc')::date);
  v_from timestamptz := v_since::timestamp at time zone 'utc';
  v_to timestamptz := (v_until + 1)::timestamp at time zone 'utc';
  v_requests bigint;
  v_unkept_days integer;
  v_no_status bigint;
  v_result jsonb;
begin
  if not public.can_access_brand(p_brand_id)
    and auth.role() is distinct from 'service_role' then
    return null;
  end if;

  -- The day counters hold a page for each request kept in detail, and
  -- '(other)' for those past the month's cap: no status was kept for them.
  select
    coalesce(sum(d.hits) filter (where d.page <> '(other)'), 0),
    count(distinct d.day) filter (where d.page = '(other)')
  into v_requests, v_unkept_days
  from public.ai_bot_daily d
  where d.brand_id = p_brand_id and d.day between v_since and v_until;

  select count(*) into v_no_status
  from public.ai_bot_events e
  where e.brand_id = p_brand_id
    and e.occurred_at >= v_from and e.occurred_at < v_to
    and e.status is null;

  with failed as (
    select
      e.page,
      e.bot_type,
      e.bot,
      e.status,
      e.occurred_at,
      case
        when e.status in (401, 403, 429) then 'blocked'
        when e.status in (404, 410) then 'missing'
        when e.status >= 500 then 'server'
      end as kind
    from public.ai_bot_events e
    where e.brand_id = p_brand_id
      and e.occurred_at >= v_from and e.occurred_at < v_to
      and e.status >= 400
      and (p_page is null or e.page = p_page)
  ),
  grouped as (
    select
      f.page,
      f.bot_type,
      f.kind,
      count(*)::bigint as hits,
      max(f.occurred_at) as last_at,
      (array_agg(f.status order by f.occurred_at desc))[1] as status,
      array_agg(distinct f.bot order by f.bot) as bots
    from failed f
    where f.kind is not null
      and not (
        f.kind = 'missing'
        and (
          f.page in ('/robots.txt', '/llms.txt', '/llms-full.txt', '/ads.txt',
                     '/favicon.ico', '/sitemap.xml', '/sitemap_index.xml')
          or f.page like '/.well-known/%'
        )
      )
    group by f.page, f.bot_type, f.kind
  ),
  stuck as (
    select g.*, ok.last_ok_at
    from grouped g
    left join lateral (
      select e.occurred_at as last_ok_at
      from public.ai_bot_events e
      where e.brand_id = p_brand_id
        and e.page = g.page
        and e.bot_type = g.bot_type
        and (
          e.status between 200 and 299
          or e.status = 304
          or (g.kind = 'missing' and e.status between 300 and 399)
        )
      order by e.occurred_at desc
      limit 1
    ) ok on true
    where ok.last_ok_at is null or ok.last_ok_at <= g.last_at
  )
  select jsonb_build_object(
    'since', v_since,
    'until', v_until,
    'requests', v_requests,
    'no_status', v_no_status,
    'unkept_days', v_unkept_days,
    'pages', (select count(distinct s.page) from stuck s),
    'hits', (select coalesce(sum(s.hits), 0) from stuck s),
    'user_hits', (select coalesce(sum(s.hits), 0) from stuck s where s.bot_type = 'user'),
    'counts', (
      select jsonb_build_object(
        'blocked', count(*) filter (where s.kind = 'blocked'),
        'missing', count(*) filter (where s.kind = 'missing'),
        'server', count(*) filter (where s.kind = 'server')
      )
      from stuck s
    ),
    -- User fetch first: a person was asking an AI at that moment.
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'page', r.page, 'type', r.bot_type, 'kind', r.kind, 'status', r.status,
          'hits', r.hits, 'last_at', r.last_at, 'last_ok_at', r.last_ok_at,
          'bots', to_jsonb(r.bots)
        )
        order by r.rank, r.hits desc, r.page, r.kind
      )
      from (
        select s.*, array_position(array['user', 'search', 'training'], s.bot_type) as rank
        from stuck s
        order by rank, s.hits desc, s.page, s.kind
        limit greatest(0, least(p_limit, 500))
      ) r
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.ai_bot_errors(uuid, date, date, integer, text) from public, anon;
grant execute on function public.ai_bot_errors(uuid, date, date, integer, text)
  to authenticated, service_role;

comment on function public.ai_bot_errors(uuid, date, date, integer, text) is
  'AI Traffic (#3834): the pages verified AI bots got an error on between two UTC days (at most the last 90), one row per page, bot type and kind (blocked 401/403/429, missing 404/410, server 5xx), user fetch first, without those the same bot type has read since; with how many requests were kept, how many came without a status and the days past the month''s cap. p_page reads one page. Security definer, for a person who can access the brand (can_access_brand) and for the service role; anyone else reads null.';

notify pgrst, 'reload schema';
