-- ============================================================================
-- 00660: a weekly prompt's latest answer counts on the days between (#3639)
-- ============================================================================
-- A weekly prompt (00659) is asked once a week. Charts and averages read
-- the daily rollups (refresh_insights_daily), where its other six days
-- would hold nothing: its brand's visibility would dip and climb each week
-- and Lost would see it vanish. Its latest answer now counts on each day it
-- wasn't asked, for up to weekly_carry_days() (8) days, per engine, model
-- and location, so a run a day late leaves no gap either.
--
--   * weekly_carried_answers(brand, from, to): those answers, one row per
--     day it counts on. Only prompts weekly now, on a workspace that has
--     weekly tracking (weekly_tracking_allowed), and never on a day it has
--     an answer of its own.
--   * refresh_insights_daily: the rollups count them as that day's answers.
--     insights_brand_daily and insights_prompt_daily gain carried_answers,
--     how many of a row's answers were carried, so a count of answers
--     stored can leave them out. The competitor rollups count them as well.
--
-- The answers list, Mentions and Citations still show each answer once, on
-- its own day. Days already in the rollups change when they are next
-- refreshed (the run's days, the nightly sweep); nothing is backfilled here.
--
-- Schema and functions only, applied in seconds: two columns with a
-- constant default (no rewrite) and three functions.

set lock_timeout = '5s';

alter table public.insights_brand_daily
  add column if not exists carried_answers integer not null default 0;
alter table public.insights_prompt_daily
  add column if not exists carried_answers integer not null default 0;

comment on column public.insights_brand_daily.carried_answers is
  'Of answer_count, the weekly prompts'' answers carried onto this day from an earlier one (00660).';
comment on column public.insights_prompt_daily.carried_answers is
  'Of answer_count, a weekly prompt''s answer carried onto this day from an earlier one (00660).';

-- How many days a weekly prompt's latest answer counts for.
create or replace function public.weekly_carry_days()
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$ select 8 $$;

comment on function public.weekly_carry_days() is
  'Days a weekly prompt''s latest answer counts for on the days it isn''t asked (00660): a week and one day, so a run a day late leaves no gap.';

create or replace function public.weekly_carried_answers(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date
)
returns table (day date, result_id uuid)
language sql
stable
set search_path = ''
as $$
  with weekly as (
    select p.id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.brands b on b.id = ps.brand_id
    join public.organizations o on o.id = b.organization_id
    where b.id = p_brand_id
      and p.tracking_frequency = 'weekly'
      and public.weekly_tracking_allowed(o.plan, o.weekly_tracking)
  ),
  answers as (
    -- Their answers from the carry's reach before the range to its last day.
    select pr.id, pr.prompt_id, pr.platform, pr.model_used, pr.region, pr.created_at,
           (pr.created_at at time zone 'utc')::date as answered_on
    from public.prompt_results pr
    join weekly w on w.id = pr.prompt_id
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= (p_day_from - public.weekly_carry_days())::timestamp at time zone 'utc'
      and pr.created_at < (p_day_to + 1)::timestamp at time zone 'utc'
  ),
  days as (
    select d::date as day
    from generate_series(p_day_from::timestamp, p_day_to::timestamp, interval '1 day') d
  ),
  latest as (
    -- Each day's latest earlier answer per prompt, engine, model and location.
    select distinct on (d.day, a.prompt_id, a.platform, a.model_used, a.region)
           d.day, a.id, a.prompt_id, a.platform, a.model_used, a.region
    from days d
    join answers a
      on a.answered_on >= d.day - public.weekly_carry_days()
     and a.answered_on < d.day
    order by d.day, a.prompt_id, a.platform, a.model_used, a.region, a.created_at desc, a.id desc
  )
  select l.day, l.id
  from latest l
  where not exists (
    select 1
    from answers a
    where a.answered_on = l.day
      and a.prompt_id = l.prompt_id
      and a.platform = l.platform
      and a.model_used is not distinct from l.model_used
      and a.region is not distinct from l.region
  );
$$;

comment on function public.weekly_carried_answers(uuid, date, date) is
  'A weekly prompt''s latest answer on each day between two UTC days it wasn''t asked (00660), per engine, model and location, at most weekly_carry_days() old: the days it counts on in the rollups. Only prompts weekly now on a workspace with weekly tracking. Security invoker.';

revoke execute on function public.weekly_carried_answers(uuid, date, date)
  from public, anon, authenticated;

-- 00609's refresh, its four rollups reading the day's own answers and the
-- carried ones together.
create or replace function public.refresh_insights_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date
) returns void
language plpgsql
set search_path to 'public'
as $$
declare
  -- The range's bounds as instants, so the answers are found through
  -- (brand_id, created_at) rather than by reading all of the brand's.
  v_from timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to   timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
  -- 00609: a day's earlier answers to a prompt on the same engine, model and
  -- location, which a later one replaced; none are counted.
  v_superseded uuid[];
begin
  -- One refresh per brand at a time; the lock releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_insights_daily:' || p_brand_id::text, 0));

  v_superseded := public.prompt_results_superseded(p_brand_id, p_day_from, p_day_to);

  -- 00660: a weekly prompt's latest answer (weekly_carry_days old at most)
  -- counts on each day of the range it wasn't asked, per engine, model and
  -- location, so its days carry no gap and no false drop. Kept apart for
  -- this transaction only; carried_answers says how many a row holds.
  drop table if exists pg_temp.insights_carried_answers;
  create temp table insights_carried_answers on commit drop as
    select c.day, c.result_id
    from public.weekly_carried_answers(p_brand_id, p_day_from, p_day_to) c;

  delete from public.insights_brand_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_competitor_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_competitor_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;

  insert into public.insights_brand_daily (
    brand_id, day, model_used, platform, region,
    answer_count, mention_answers, citation_answers, mentioning_answers,
    sum_visibility, sum_visibility_visible, total_mentions, total_citations,
    positive_count, sum_inv_position, position_count, max_created_at,
    negative_count, sum_position, first_place_answers, citation_links, carried_answers)
  select
    p_brand_id,
    pr.day,
    pr.model_used, pr.platform, pr.region,
    count(*),
    count(*) filter (where pr.mention_count > 0),
    count(*) filter (where pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0 or pr.citation_count > 0),
    coalesce(sum(pr.visibility_score), 0),
    coalesce(sum(pr.visibility_score)
      filter (where pr.mention_count > 0 or pr.citation_count > 0), 0),
    coalesce(sum(pr.mention_count), 0),
    coalesce(sum(pr.citation_count), 0),
    count(*) filter (where pr.sentiment = 'positive'),
    sum(1.0 / pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position > 0),
    max(pr.created_at),
    count(*) filter (where pr.sentiment = 'negative'),
    sum(pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position = 1),
    -- 00587: every link the answer cites, never fewer than ours.
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0),
    count(*) filter (where pr.carried)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr
  where true
  group by 2, pr.model_used, pr.platform, pr.region;

  insert into public.insights_prompt_daily (
    brand_id, day, prompt_id, model_used, platform, region,
    answer_count, has_mention, has_citation,
    mention_answers, citation_answers, mentioning_answers, positive_count,
    total_mentions, total_citations, sum_inv_position, position_count,
    negative_count, sum_position, first_place_answers, citation_links,
    sum_visibility, sum_visibility_visible, max_created_at, carried_answers)
  select
    p_brand_id,
    pr.day,
    pr.prompt_id, pr.model_used, pr.platform, pr.region,
    count(*),
    bool_or(pr.mention_count > 0),
    bool_or(pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0),
    count(*) filter (where pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0 or pr.citation_count > 0),
    count(*) filter (where pr.sentiment = 'positive'),
    coalesce(sum(pr.mention_count), 0),
    coalesce(sum(pr.citation_count), 0),
    sum(1.0 / pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position > 0),
    count(*) filter (where pr.sentiment = 'negative'),
    sum(pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position = 1),
    -- 00587: every link the answer cites, never fewer than ours.
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0),
    coalesce(sum(pr.visibility_score), 0),
    coalesce(sum(pr.visibility_score)
      filter (where pr.mention_count > 0 or pr.citation_count > 0), 0),
    max(pr.created_at),
    count(*) filter (where pr.carried)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr
  where true
    and pr.prompt_id is not null
  group by 2, pr.prompt_id, pr.model_used, pr.platform, pr.region;

  insert into public.insights_competitor_daily (
    brand_id, day, competitor_id, model_used, platform, region,
    answer_count, sum_visibility, total_mentions, total_citations,
    mention_answers, citation_answers, sum_inv_position, position_count)
  select
    p_brand_id,
    pr.day,
    cm.value->>'competitor_id',
    pr.model_used, pr.platform, pr.region,
    count(*),
    sum((cm.value->>'visibility_score')::numeric),
    coalesce(sum(coalesce((cm.value->>'mention_count')::int, 0)), 0),
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0),
    count(*) filter (where coalesce((cm.value->>'mention_count')::int, 0) > 0),
    count(*) filter (where coalesce((cm.value->>'citation_count')::int, 0) > 0),
    sum(1.0 / (cm.value->>'mention_position')::numeric)
      filter (where (cm.value->>'mention_position')::numeric > 0),
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where true
    and cm.value ? 'competitor_id'
  group by 2, cm.value->>'competitor_id', pr.model_used, pr.platform, pr.region;

  -- Sightings only, as in 00098; the measures follow insights_competitor_daily.
  insert into public.insights_competitor_prompt_daily (
    brand_id, day, competitor_id, prompt_id, model_used, platform, region, mention_count,
    mention_answers, citation_answers, sum_inv_position, position_count,
    sum_visibility, total_citations)
  select
    p_brand_id,
    pr.day,
    cm.value->>'competitor_id',
    pr.prompt_id, pr.model_used, pr.platform, pr.region,
    sum(coalesce((cm.value->>'mention_count')::int, 0)),
    count(*) filter (where coalesce((cm.value->>'mention_count')::int, 0) > 0),
    count(*) filter (where coalesce((cm.value->>'citation_count')::int, 0) > 0),
    sum(1.0 / (cm.value->>'mention_position')::numeric)
      filter (where (cm.value->>'mention_position')::numeric > 0),
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0),
    sum((cm.value->>'visibility_score')::numeric),
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where true
    and pr.prompt_id is not null
    and cm.value ? 'competitor_id'
    and (coalesce((cm.value->>'mention_count')::int, 0) > 0
      or coalesce((cm.value->>'citation_count')::int, 0) > 0
      or coalesce((cm.value->>'visibility_score')::numeric, 0) > 0)
  group by 2, cm.value->>'competitor_id', pr.prompt_id, pr.model_used, pr.platform, pr.region;

  -- 00536: the same days at each prompt's grain, every engine and region
  -- summed, for the Topics tab's longer windows (topics_overview_window).
  -- Written for every brand, ready or not (fast_rollups_ready).
  delete from public.topics_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.topics_competitor_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;

  insert into public.topics_prompt_daily (
    brand_id, day, prompt_id, answer_count, mention_answers, citation_answers,
    mentioning_answers, total_mentions, total_citations, sum_inv_position,
    position_count, max_created_at)
  select d.brand_id, d.day, d.prompt_id,
         sum(d.answer_count), sum(d.mention_answers), sum(d.citation_answers),
         sum(d.mentioning_answers), sum(d.total_mentions), sum(d.total_citations),
         sum(d.sum_inv_position), sum(d.position_count), max(d.max_created_at)
  from public.insights_prompt_daily d
  where d.brand_id = p_brand_id and d.day between p_day_from and p_day_to
  group by d.brand_id, d.day, d.prompt_id;

  insert into public.topics_competitor_daily (
    brand_id, day, prompt_id, competitor_id, mention_count)
  select d.brand_id, d.day, d.prompt_id, d.competitor_id, sum(d.mention_count)
  from public.insights_competitor_prompt_daily d
  where d.brand_id = p_brand_id and d.day between p_day_from and p_day_to
  group by d.brand_id, d.day, d.prompt_id, d.competitor_id;

  -- 00595: Lost this week's stored view of the brand now counts from older
  -- rollups: set aside, as 00246 does for Perception's, so the tab reads the
  -- rollups live until the server stores it again. Last, in the same
  -- transaction: a store that started before this (and read the old
  -- rollups) can't write over it, as its computed_at is earlier.
  update public.visibility_lost_snapshots
  set as_of = null, computed_at = clock_timestamp()
  where brand_id = p_brand_id;
end;
$$;

revoke execute on function public.refresh_insights_daily(uuid, date, date)
  from public, anon, authenticated;

reset lock_timeout;

notify pgrst, 'reload schema';
