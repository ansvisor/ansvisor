-- ============================================================================
-- 00685: Search Console's fresh clicks for the Google clicks card
-- ============================================================================
-- The AI Traffic page's Google clicks card summed gsc_query_stats, which the
-- nightly sync reads with Search Console's final data only. Two things kept
-- it below Search Console's own report:
--
--   * Final data lags about two days, so the 24-hour range showed a day two
--     days back, while Search Console's "24 hours" view shows fresh hourly
--     data.
--   * Rows by query leave out the queries Google keeps private; a property's
--     totals by date count them.
--
-- Two small tables now hold the property's totals, read with
-- dataState "all" (days) and "hourly_all" (hours), so days Google is still
-- collecting come in too:
--
--   * gsc_daily_clicks: a row per brand per day. is_final is false on days
--     Google hasn't finished (its first_incomplete_date and after); every
--     sync rewrites the recent days, so a provisional day becomes final once
--     Google says it is.
--   * gsc_hourly_clicks: a row per brand per hour (Pacific Time, as Google
--     reports it), the last few days only, for the 24-hour range.
--
-- gsc_click_totals reads gsc_daily_clicks for a brand that has rows there
-- and gsc_query_stats otherwise, so a brand reads as before until its first
-- sync with this change; it also says the first provisional day in the
-- window. gsc_hourly_totals gives the latest 24 hours and the 24 before.
-- Schema and functions only: the sync fills the tables.

-- ─── Tables ────────────────────────────────────────────────────────────────

create table if not exists public.gsc_daily_clicks (
  brand_id uuid not null references public.brands(id) on delete cascade,
  date date not null,
  clicks integer not null default 0,
  impressions integer not null default 0,
  is_final boolean not null default true,
  synced_at timestamptz not null default now(),
  primary key (brand_id, date)
);

create table if not exists public.gsc_hourly_clicks (
  brand_id uuid not null references public.brands(id) on delete cascade,
  hour timestamptz not null,
  clicks integer not null default 0,
  impressions integer not null default 0,
  synced_at timestamptz not null default now(),
  primary key (brand_id, hour)
);

alter table public.gsc_daily_clicks enable row level security;
alter table public.gsc_hourly_clicks enable row level security;

drop policy if exists "gsc_daily_clicks: member select" on public.gsc_daily_clicks;
create policy "gsc_daily_clicks: member select" on public.gsc_daily_clicks
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "gsc_hourly_clicks: member select" on public.gsc_hourly_clicks;
create policy "gsc_hourly_clicks: member select" on public.gsc_hourly_clicks
  for select to authenticated
  using (brand_id in (select public.user_brand_ids()));

grant select on public.gsc_daily_clicks to authenticated;
grant select on public.gsc_hourly_clicks to authenticated;

comment on table public.gsc_daily_clicks is
  'Search Console clicks and impressions for a brand''s property by day (00685), all queries included. is_final false = Google is still collecting that day; the next sync rewrites it.';
comment on table public.gsc_hourly_clicks is
  'Search Console clicks and impressions for a brand''s property by hour (00685), the last few days only: the Google clicks card''s 24-hour range.';

-- ─── Totals by day ─────────────────────────────────────────────────────────

-- The return type gains provisional_from, so the function is dropped first.
drop function if exists public.gsc_click_totals(uuid, date, date, boolean);

create function public.gsc_click_totals(
  p_brand_id uuid,
  p_since date,
  p_until date,
  p_latest boolean default false
)
returns table (
  since date,
  until date,
  clicks bigint,
  prev_clicks bigint,
  last_date date,
  provisional_from date
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  with src as (
    -- The property's totals once the brand has them; its query rows before.
    select exists (
      select 1 from public.gsc_daily_clicks d where d.brand_id = p_brand_id
    ) as daily
  ),
  days as (
    select d.date, d.clicks, d.is_final
    from public.gsc_daily_clicks d, src
    where src.daily and d.brand_id = p_brand_id
    union all
    select g.date, g.clicks, true
    from public.gsc_query_stats g, src
    where not src.daily and g.brand_id = p_brand_id
  ),
  latest as (
    select max(days.date) as d from days
  ),
  w as (
    select
      case
        when p_latest and l.d < p_until then l.d - (p_until - p_since)
        else p_since
      end as since,
      case when p_latest and l.d < p_until then l.d else p_until end as until,
      l.d as last_date
    from latest l
  )
  select
    w.since,
    w.until,
    (
      select coalesce(sum(days.clicks), 0)::bigint
      from days
      where days.date >= coalesce(w.since, '-infinity'::date)
        and days.date <= w.until
    ),
    case
      when w.since is null then null
      else (
        select coalesce(sum(days.clicks), 0)::bigint
        from days
        where days.date >= w.since - (w.until - w.since) - 1
          and days.date < w.since
      )
    end,
    w.last_date,
    (
      select min(days.date)
      from days
      where not days.is_final
        and days.date >= coalesce(w.since, '-infinity'::date)
        and days.date <= w.until
    )
  from w;
$$;

revoke all on function public.gsc_click_totals(uuid, date, date, boolean) from public, anon;
grant execute on function public.gsc_click_totals(uuid, date, date, boolean)
  to authenticated, service_role;

comment on function public.gsc_click_totals(uuid, date, date, boolean) is
  'AI Traffic KPIs (AT-017, 00685): Search Console clicks for one brand and the same-length period before, from gsc_daily_clicks once the brand has rows there (gsc_query_stats before). p_latest ends the window on the latest reported day; provisional_from is the window''s first day Google is still collecting. Security invoker: RLS decides the brand.';

-- ─── The latest 24 hours ───────────────────────────────────────────────────

create or replace function public.gsc_hourly_totals(p_brand_id uuid)
returns table (
  since timestamptz,
  until timestamptz,
  clicks bigint,
  prev_clicks bigint
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  with hours as (
    select h.hour, h.clicks
    from public.gsc_hourly_clicks h
    where h.brand_id = p_brand_id
  ),
  w as (
    -- The latest 24 hours Google has reported, as Search Console's
    -- "24 hours" view shows them: hours start on the hour.
    select max(hours.hour) - interval '23 hours' as since, max(hours.hour) as until,
      min(hours.hour) as first_hour
    from hours
  )
  select
    w.since,
    w.until,
    (
      select coalesce(sum(hours.clicks), 0)::bigint
      from hours
      where hours.hour >= w.since and hours.hour <= w.until
    ),
    case
      -- Only when the 24 hours before are all within what was read.
      when w.first_hour > w.since - interval '24 hours' then null
      else (
        select coalesce(sum(hours.clicks), 0)::bigint
        from hours
        where hours.hour >= w.since - interval '24 hours' and hours.hour < w.since
      )
    end
  from w
  where w.until is not null;
$$;

revoke all on function public.gsc_hourly_totals(uuid) from public, anon;
grant execute on function public.gsc_hourly_totals(uuid) to authenticated, service_role;

comment on function public.gsc_hourly_totals(uuid) is
  'AI Traffic KPIs (00685): Search Console clicks in the latest 24 hours Google has reported for one brand, and in the 24 before (null when those weren''t read). No row without hourly data. Security invoker: RLS decides the brand.';

notify pgrst, 'reload schema';
