-- ============================================================================
-- 00598: Visibility › Lost, by period: today, 7 days or 30 days
-- ============================================================================
-- The Lost tab compared the last 7 days with the 7 before them only
-- (00591), and called them "this week" and "last week". It now offers three
-- pairs, each named with its dates in the app:
--
--   day    the brand's latest tracked day against the day before
--   week   the last 7 days against the 7 before (00591, as before)
--   month  the last 30 days against the 30 before
--
-- The read's cost grows with the days of prompt-grain rollups it reads: 3
-- for a day, 21 for the week, 90 for 30 days. Measured on a copy of the
-- tables (Postgres 14, synthetic rows: 5 engines, 1 region, 90 days; index
-- plans, as production's; warm, a cold first read in brackets):
--
--   prompts   day, live           30 days, live      30 days, stored   storing 30 days
--       250   0.07-0.25 s         0.1 s              0.004-0.02 s      0.3 s
--     2,000   0.15 s (3.3 cold)   2.0 s (3.1 cold)   0.004-0.02 s      1.9 s
--     3,000   0.2-0.6 s (2.2)     7.0 s              0.004-0.02 s      7.0 s
--
-- A country on 30 days took 5.0 s at 2,000 prompts. The week is stored
-- already (00595). So a day is read live, and 30 days live only up to 1,000
-- prompts; past that the tab reads the stored 30 days.
--
--   * visibility_lost_window_live(brand, days, ...): 00591's read, word for
--     word, over windows of p_days days instead of 7, without the access
--     check; only this file's functions call it.
--   * visibility_lost_period(brand, period, region, topic): the access
--     check, then the pair's view, with how many days of each window hold
--     answers and the brand's first tracked day, so the app can say when a
--     window holds too little to compare:
--       - week: visibility_lost_prompts (00595: stored, or live);
--       - day: read live;
--       - month: the stored view (below) when it is for the latest day, or
--         for a brand with more than 1,000 prompts whatever is stored, with
--         the time it was stored; otherwise read live. A country or topic
--         is read live, except for those large brands, which get
--         'too_large' instead.
--   * visibility_lost_month_snapshots and
--     refresh_visibility_lost_month_snapshot(brand): the 30-day view of
--     every country and topic, stored by the server after a completed run
--     and in the nightly sweep. Not set aside by each rollup refresh as the
--     week's is, since storing it reads 90 days: it is stored again for a
--     new latest day, or after 6 hours.
--
-- The weekly e-mail, Slack Pulse and the Portfolio keep reading
-- visibility_lost_prompts (the week).
--
-- Schema and functions only (CLAUDE.md rule 2): no row is filled here. A
-- brand has no stored 30-day view until the server stores one (its next run,
-- or the nightly sweep); until then it is read live, or for a large brand
-- the tab says it is being prepared.

-- The new table refers to brands: give up rather than queue behind a long
-- transaction.
set lock_timeout = '5s';

create table if not exists public.visibility_lost_month_snapshots (
  brand_id    uuid primary key references public.brands(id) on delete cascade,
  -- The last day the 30 days were counted to (its as_of); null when the
  -- brand had no rollups.
  as_of       date,
  payload     jsonb not null,
  computed_at timestamptz not null default now()
);

comment on table public.visibility_lost_month_snapshots is
  'Visibility › Lost''s 30-day view per brand (every country and topic), as visibility_lost_window_live returns it for 30 days (00598). Written by refresh_visibility_lost_month_snapshot.';

alter table public.visibility_lost_month_snapshots enable row level security;
revoke all on table public.visibility_lost_month_snapshots from anon, authenticated;
grant all on table public.visibility_lost_month_snapshots to service_role;

-- 00591's read over windows of p_days days: this window ends on p_to or the
-- latest rollup day, the one before it and the one before that.
create or replace function public.visibility_lost_window_live(
  p_brand_id uuid,
  p_days integer,
  p_region text default null,
  p_topic_id uuid default null,
  p_to date default null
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
  v_to date;
  v_result jsonb;
begin
  -- Each window is p_days days long: 1 (a day), 7 (00591's week) or 30.
  if p_days is null or p_days < 1 then
    return null;
  end if;

  v_to := p_to;
  if v_to is null then
    select max(d.day) into v_to
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id;
  end if;

  if v_to is null then
    return jsonb_build_object(
      'complete', true, 'as_of', null, 'cells', '[]'::jsonb,
      'last_week_lost', 0, 'regained', 0);
  end if;

  with brand_prompts as (
    select p.id as prompt_id, p.text
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  brand_rows as (
    select d.prompt_id, d.platform,
           -- 0: this window, 1: the one before, 2: the one before that.
           ((v_to - d.day) / p_days) as week,
           d.answer_count,
           coalesce(d.mention_answers, 0) as mention_answers,
           coalesce(d.sum_position, 0) as sum_position,
           coalesce(d.position_count, 0) as position_count,
           -- A row the daily refresh hasn't rewritten since 00130/00131, as
           -- chat_why_cells (00423) tells one.
           (d.mention_answers is null or d.negative_count is null) as stale
    from public.insights_prompt_daily d
    join brand_prompts bp on bp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and d.day between v_to - (3 * p_days - 1) and v_to
      and d.platform is not null
      and (p_region is null or d.region = p_region)
  ),
  cells as (
    select r.prompt_id, r.platform,
           sum(r.answer_count) filter (where r.week = 0)::integer as answers0,
           sum(r.mention_answers) filter (where r.week = 0)::integer as mentions0,
           sum(r.sum_position) filter (where r.week = 0)
             / nullif(sum(r.position_count) filter (where r.week = 0), 0) as position0,
           sum(r.answer_count) filter (where r.week = 1)::integer as answers1,
           sum(r.mention_answers) filter (where r.week = 1)::integer as mentions1,
           sum(r.sum_position) filter (where r.week = 1)
             / nullif(sum(r.position_count) filter (where r.week = 1), 0) as position1,
           sum(r.answer_count) filter (where r.week = 2)::integer as answers2,
           sum(r.mention_answers) filter (where r.week = 2)::integer as mentions2,
           sum(r.sum_position) filter (where r.week = 2)
             / nullif(sum(r.position_count) filter (where r.week = 2), 0) as position2
    from brand_rows r
    group by r.prompt_id, r.platform
  ),
  judged as (
    select c.*,
           case
             when coalesce(c.answers1, 0) > 0 and coalesce(c.mentions1, 0) > 0
                  and coalesce(c.answers0, 0) > 0 then
               case
                 when coalesce(c.mentions0, 0) = 0 then 'gone'
                 when round(c.position0) - round(c.position1) >= 2 then 'dropped'
               end
           end as lost_now,
           case
             when coalesce(c.answers2, 0) > 0 and coalesce(c.mentions2, 0) > 0
                  and coalesce(c.answers1, 0) > 0
                  and (coalesce(c.mentions1, 0) = 0
                       or round(c.position1) - round(c.position2) >= 2) then true
             else false
           end as lost_last_week
    from cells c
  ),
  lost as (
    select j.* from judged j where j.lost_now is not null
  ),
  competitor_rows as (
    select cpd.prompt_id, cpd.platform, cpd.competitor_id,
           ((v_to - cpd.day) / p_days) as week,
           coalesce(cpd.mention_answers, cpd.mention_count, 0) as mention_answers
    from public.insights_competitor_prompt_daily cpd
    join lost l on l.prompt_id = cpd.prompt_id and l.platform = cpd.platform
    where cpd.brand_id = p_brand_id
      and cpd.day between v_to - (2 * p_days - 1) and v_to
      and (p_region is null or cpd.region = p_region)
  ),
  competitor_cells as (
    select r.prompt_id, r.platform, r.competitor_id, c.name,
           coalesce(sum(r.mention_answers) filter (where r.week = 0), 0)::integer as mentions0,
           coalesce(sum(r.mention_answers) filter (where r.week = 1), 0)::integer as mentions1
    from competitor_rows r
    -- Live competitors only.
    join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id
    group by r.prompt_id, r.platform, r.competitor_id, c.name
  ),
  rivals as (
    select distinct on (cc.prompt_id, cc.platform)
           cc.prompt_id, cc.platform, cc.competitor_id, cc.name, cc.mentions0, cc.mentions1
    from competitor_cells cc
    where cc.mentions0 > 0
    order by cc.prompt_id, cc.platform,
             (cc.mentions0 - cc.mentions1) desc, cc.mentions0 desc, cc.name, cc.competitor_id
  )
  select jsonb_build_object(
    -- As insights_kpi_series: false while a row read predates 00130/00131's columns.
    'complete', not exists (select 1 from brand_rows r where r.stale),
    'as_of', v_to,
    'cells', coalesce((
      select jsonb_agg(x.cell order by x.gone desc, x.rate desc, x.text, x.platform)
      from (
        select l.lost_now = 'gone' as gone,
               l.mentions1::numeric / l.answers1 as rate,
               bp.text, l.platform,
               jsonb_build_object(
                 'prompt_id', l.prompt_id,
                 'text', bp.text,
                 'platform', l.platform,
                 'kind', l.lost_now,
                 'before', jsonb_build_object(
                   'answers', l.answers1, 'mentions', l.mentions1,
                   'position', round(l.position1, 1)),
                 'now', jsonb_build_object(
                   'answers', l.answers0, 'mentions', coalesce(l.mentions0, 0),
                   'position', round(l.position0, 1)),
                 'rival', case when rv.competitor_id is null then null else jsonb_build_object(
                   'competitor_id', rv.competitor_id, 'name', rv.name,
                   'mentions', rv.mentions0, 'before_mentions', rv.mentions1) end
               ) as cell
        from lost l
        join brand_prompts bp on bp.prompt_id = l.prompt_id
        left join rivals rv on rv.prompt_id = l.prompt_id and rv.platform = l.platform
        order by gone desc, rate desc, bp.text, l.platform
        limit 200
      ) x
    ), '[]'::jsonb),
    'last_week_lost', (select count(*) from judged j where j.lost_last_week),
    'regained', (
      select count(*) from judged j
      where j.lost_last_week
        and coalesce(j.answers0, 0) > 0
        and coalesce(j.mentions0, 0) > 0
        and (j.position0 is null or j.position2 is null
             or round(j.position0) - round(j.position2) < 2))
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.visibility_lost_window_live(uuid, integer, text, uuid, date)
  from public, anon, authenticated;
grant execute on function public.visibility_lost_window_live(uuid, integer, text, uuid, date)
  to service_role;

comment on function public.visibility_lost_window_live(uuid, integer, text, uuid, date) is
  'Visibility › Lost over windows of p_days days, worked out from the prompt-grain rollups (00598: 00591''s read with p_days for its 7, without the access check). Called by visibility_lost_period and refresh_visibility_lost_month_snapshot only.';

-- The Lost tab's read: the access check, then the pair's view with how much
-- of each window holds answers.
create or replace function public.visibility_lost_period(
  p_brand_id uuid,
  p_period text default 'week',
  p_region text default null,
  p_topic_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_days        integer;
  v_to          date;
  v_end         date;
  v_large       boolean;
  v_as_of       date;
  v_computed_at timestamptz;
  v_payload     jsonb;
  v_extra       jsonb := '{}'::jsonb;
  v_now_days    integer;
  v_before_days integer;
  v_first       date;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  v_days := case p_period when 'day' then 1 when 'week' then 7 when 'month' then 30 end;
  if v_days is null then
    return null;
  end if;

  select max(d.day) into v_to
  from public.insights_prompt_daily d
  where d.brand_id = p_brand_id;

  if p_period = 'week' then
    v_payload := public.visibility_lost_prompts(p_brand_id, p_region, p_topic_id, null);
  elsif p_period = 'day' then
    v_payload := public.visibility_lost_window_live(p_brand_id, 1, p_region, p_topic_id, v_to);
  else
    -- 30 days read live take seconds past a thousand prompts or so.
    select count(*) > 1000 into v_large
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id;

    if p_region is null and p_topic_id is null then
      select s.as_of, s.payload, s.computed_at into v_as_of, v_payload, v_computed_at
      from public.visibility_lost_month_snapshots s
      where s.brand_id = p_brand_id;

      if v_payload is not null and (v_as_of is not distinct from v_to or v_large) then
        -- The stored view, without a prompt deleted or reworded since, and
        -- without a rival deleted, merged or renamed since.
        v_payload := v_payload || jsonb_build_object('cells', (
          select coalesce(jsonb_agg(
                   case
                     when jsonb_typeof(c->'rival') = 'object'
                          and (co.id is null or co.name is distinct from c->'rival'->>'name')
                       then jsonb_set(c, '{rival}', 'null'::jsonb)
                     else c
                   end order by e.n), '[]'::jsonb)
          from jsonb_array_elements(v_payload->'cells') with ordinality e(c, n)
          join public.prompts p
            on p.id = (c->>'prompt_id')::uuid and p.text = c->>'text'
          left join public.competitors co
            on co.id::text = c->'rival'->>'competitor_id' and co.brand_id = p_brand_id
        ));
        v_extra := jsonb_build_object('stored_at', v_computed_at);
      elsif v_large then
        v_payload := null;
        v_extra := jsonb_build_object('preparing', true);
      else
        v_payload := public.visibility_lost_window_live(p_brand_id, 30, null, null, v_to);
      end if;
    elsif v_large then
      v_payload := null;
      v_extra := jsonb_build_object('too_large', true);
    else
      v_payload := public.visibility_lost_window_live(p_brand_id, 30, p_region, p_topic_id, v_to);
    end if;
  end if;

  -- How many days of each window hold answers, counted to the day the view
  -- ends on, and the brand's first tracked day.
  v_end := coalesce((v_payload->>'as_of')::date, v_to);
  if v_end is not null then
    select count(distinct b.day) filter (where b.day > v_end - v_days),
           count(distinct b.day) filter (where b.day <= v_end - v_days)
      into v_now_days, v_before_days
    from public.insights_brand_daily b
    where b.brand_id = p_brand_id
      and b.day between v_end - (2 * v_days - 1) and v_end
      and b.answer_count > 0
      and (p_region is null or b.region = p_region);

    select min(b.day) into v_first
    from public.insights_brand_daily b
    where b.brand_id = p_brand_id;
  end if;

  return coalesce(v_payload, jsonb_build_object(
           'complete', true, 'as_of', null, 'cells', '[]'::jsonb,
           'last_week_lost', 0, 'regained', 0))
    || v_extra
    || jsonb_build_object(
         'period', p_period,
         'days', v_days,
         'latest_day', v_to,
         'coverage', jsonb_build_object(
           'now_days', coalesce(v_now_days, 0),
           'before_days', coalesce(v_before_days, 0),
           'first_day', v_first));
end;
$$;

revoke all on function public.visibility_lost_period(uuid, text, text, uuid) from public, anon;
grant execute on function public.visibility_lost_period(uuid, text, text, uuid)
  to authenticated, service_role;

comment on function public.visibility_lost_period(uuid, text, text, uuid) is
  'Visibility › Lost by period (00598): day (the latest tracked day against the one before), week (the last 7 days against the 7 before) or month (30 against 30). The pair''s lost prompt × engine cells as visibility_lost_prompts lists them, with coverage (the days of each window holding answers, the first tracked day). Null for a brand the caller can''t see.';

-- One brand's 30-day view of every country and topic, computed now and
-- stored, unless one is already stored for the same latest day within 6
-- hours. The server calls it after a completed run and in the nightly sweep.
-- True when it stored.
create or replace function public.refresh_visibility_lost_month_snapshot(p_brand_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_now     timestamptz := now();
  v_to      date;
  v_payload jsonb;
begin
  -- A brand deleted meanwhile has nothing to store.
  if not exists (select 1 from public.brands b where b.id = p_brand_id) then
    return false;
  end if;

  select max(d.day) into v_to
  from public.insights_prompt_daily d
  where d.brand_id = p_brand_id;

  if exists (
    select 1 from public.visibility_lost_month_snapshots s
    where s.brand_id = p_brand_id
      and s.as_of is not distinct from v_to
      and s.computed_at > v_now - interval '6 hours'
  ) then
    return false;
  end if;

  v_payload := public.visibility_lost_window_live(p_brand_id, 30, null, null, v_to);

  insert into public.visibility_lost_month_snapshots as s (brand_id, as_of, payload, computed_at)
  values (p_brand_id, (v_payload->>'as_of')::date, v_payload, v_now)
  on conflict (brand_id) do update
    set as_of = excluded.as_of,
        payload = excluded.payload,
        computed_at = excluded.computed_at
    -- A slower store that started earlier never writes over a newer one.
    where s.computed_at < excluded.computed_at;
  return found;
end;
$$;

revoke all on function public.refresh_visibility_lost_month_snapshot(uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_visibility_lost_month_snapshot(uuid)
  to service_role;

reset lock_timeout;
