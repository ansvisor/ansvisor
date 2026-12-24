-- ============================================================================
-- 00609: Visibility counts one answer a day per prompt, engine and location
-- ============================================================================
-- A cloud plan asks each prompt once a day on each engine, model and
-- location (one answer a day, server/src/lib/answered-today.js). Two runs of
-- a brand that started close together could both ask it (fixed in the
-- server: answer-claims.js), so on 2026-12-11 a brand being set up kept 12
-- answers twice. Data health counted 498 of 498; Visibility said 510, as
-- refresh_insights_daily counts every answer row.
--
-- Visibility now counts the latest answer of a UTC day for each prompt ×
-- engine × model × location, as it shows the latest state; an earlier answer
-- the same day stays stored, uncounted.
--
--   * prompt_results_superseded(brand, first day, last day): the ids of the
--     answers a later one replaced on its UTC day, from the covering index
--     on (brand_id, created_at) alone. Security invoker: a signed-in caller
--     reads only their own organization's answers (prompt_results' row
--     policy), so a brand they can't see has none. The answers list behind
--     Visibility's cards (getInsightsAnswers) leaves them out with it.
--   * refresh_insights_daily: 00595's, leaving those answers out of the
--     four daily rollups (and so of the Topics rollups built from them).
--
-- Schema and functions only. The rollups of days refreshed after this count
-- one answer a day: each run's days and the nightly sweep's last three.
-- Older days are recounted by the rollup backfill, month by month and
-- resumable (server/src/scripts/backfill-insights-daily.js with
-- INSIGHTS_BACKFILL_BRAND and INSIGHTS_BACKFILL_ALL=1 for a brand that kept
-- an answer twice), never here.

set lock_timeout = '5s';

create or replace function public.prompt_results_superseded(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date
)
returns uuid[]
language sql
stable
set search_path to 'public'
as $$
  select coalesce(array_agg(s.id), '{}')
  from (
    select pr.id,
           row_number() over (
             partition by pr.prompt_id, pr.platform, pr.model_used, pr.region,
                          (pr.created_at at time zone 'utc')::date
             order by pr.created_at desc, pr.id desc) as later
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.prompt_id is not null
      and pr.created_at >= p_day_from::timestamp at time zone 'utc'
      and pr.created_at < (p_day_to + 1)::timestamp at time zone 'utc'
  ) s
  where s.later > 1;
$$;

comment on function public.prompt_results_superseded(uuid, date, date) is
  'One answer a day (00609): the ids of the brand''s answers between two UTC days that a later answer to the same prompt on the same engine, model and location replaced on its day. Visibility counts and lists the latest only. Security invoker: a signed-in caller sees only their organization''s answers.';

revoke all on function public.prompt_results_superseded(uuid, date, date)
  from public, anon;
grant execute on function public.prompt_results_superseded(uuid, date, date)
  to authenticated, service_role;

-- ─── Refresh: 00595, counting one answer a day ──────────────────────────────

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
    negative_count, sum_position, first_place_answers, citation_links)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0)
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and pr.id <> all (v_superseded)
  group by 2, pr.model_used, pr.platform, pr.region;

  insert into public.insights_prompt_daily (
    brand_id, day, prompt_id, model_used, platform, region,
    answer_count, has_mention, has_citation,
    mention_answers, citation_answers, mentioning_answers, positive_count,
    total_mentions, total_citations, sum_inv_position, position_count,
    negative_count, sum_position, first_place_answers, citation_links,
    sum_visibility, sum_visibility_visible, max_created_at)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
    max(pr.created_at)
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and pr.id <> all (v_superseded)
  group by 2, pr.prompt_id, pr.model_used, pr.platform, pr.region;

  insert into public.insights_competitor_daily (
    brand_id, day, competitor_id, model_used, platform, region,
    answer_count, sum_visibility, total_mentions, total_citations,
    mention_answers, citation_answers, sum_inv_position, position_count)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
  from public.prompt_results pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where pr.brand_id = p_brand_id
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and pr.id <> all (v_superseded)
    and cm.value ? 'competitor_id'
  group by 2, cm.value->>'competitor_id', pr.model_used, pr.platform, pr.region;

  -- Sightings only, as in 00098; the measures follow insights_competitor_daily.
  insert into public.insights_competitor_prompt_daily (
    brand_id, day, competitor_id, prompt_id, model_used, platform, region, mention_count,
    mention_answers, citation_answers, sum_inv_position, position_count,
    sum_visibility, total_citations)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
  from public.prompt_results pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and pr.id <> all (v_superseded)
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
