-- ============================================================================
-- 00688: each competitor's sentiment in the daily rollups
-- ============================================================================
-- An answer's one sentiment analysis now reads the tracked competitors it
-- names too (server/src/lib/answer-sentiment.js), and stores each one's
-- verdict on its competitor_mentions entry ("sentiment": positive, neutral
-- or negative; no key when it wasn't analysed). This lets the Competitors
-- page show a positive / neutral / negative split per brand:
--
--   * insights_competitor_daily and insights_competitor_prompt_daily gain
--     positive_count, neutral_count and negative_count: of the answers in
--     the row, how many the analysis read each way.
--   * refresh_insights_daily (00660's) fills them.
--   * competitor_sentiment_daily(...) reads the split per brand, ours from
--     insights_brand_daily / insights_prompt_daily (mention_answers,
--     positive_count, negative_count), the competitors' from the new
--     columns, with competitor_aggregates_daily's filters.
--
-- Answers saved before the change carry no competitor sentiment and can't
-- get one without a model call each, so nothing is backfilled: the split
-- starts with the answers tracked from the release on, and older days read
-- as not analysed (0 / 0 / 0).
--
-- Schema and functions only, applied in seconds (CLAUDE.md rule 2): six
-- columns with a constant default (no table rewrite) and two functions.

set lock_timeout = '5s';

alter table public.insights_competitor_daily
  add column if not exists positive_count integer not null default 0,
  add column if not exists neutral_count integer not null default 0,
  add column if not exists negative_count integer not null default 0;
alter table public.insights_competitor_prompt_daily
  add column if not exists positive_count integer not null default 0,
  add column if not exists neutral_count integer not null default 0,
  add column if not exists negative_count integer not null default 0;

comment on column public.insights_competitor_daily.positive_count is
  'Of answer_count, the answers whose sentiment analysis read the competitor as positive (00688).';
comment on column public.insights_competitor_daily.neutral_count is
  'Of answer_count, the answers whose sentiment analysis read the competitor as neutral (00688).';
comment on column public.insights_competitor_daily.negative_count is
  'Of answer_count, the answers whose sentiment analysis read the competitor as negative (00688).';

-- 00660's refresh, its two competitor rollups counting each sentiment.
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
    mention_answers, citation_answers, sum_inv_position, position_count,
    positive_count, neutral_count, negative_count)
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
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0),
    -- 00688: how the answers that name it treat it, from the answer's one
    -- sentiment analysis; an entry without a sentiment wasn't analysed.
    count(*) filter (where cm.value->>'sentiment' = 'positive'),
    count(*) filter (where cm.value->>'sentiment' = 'neutral'),
    count(*) filter (where cm.value->>'sentiment' = 'negative')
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
    sum_visibility, total_citations, positive_count, neutral_count, negative_count)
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
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0),
    count(*) filter (where cm.value->>'sentiment' = 'positive'),
    count(*) filter (where cm.value->>'sentiment' = 'neutral'),
    count(*) filter (where cm.value->>'sentiment' = 'negative')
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

-- The positive / neutral / negative split per brand over the window, with
-- competitor_aggregates_daily's filters: our brand (competitor_id null)
-- from the answers that name it, each live competitor from its analysed
-- answers. Security invoker: the rollups' row-level security decides.
create or replace function public.competitor_sentiment_daily(
  p_brand_id uuid,
  p_platform text default null,
  p_models text[] default null,
  p_region text default null,
  p_day_from date default null,
  p_day_to date default null,
  p_topic_id uuid default null,
  p_intents text[] default null
) returns table (
  competitor_id text,
  positive bigint,
  neutral bigint,
  negative bigint
)
language plpgsql
stable
set search_path to 'public'
set jit to 'off'
set plan_cache_mode to 'force_custom_plan'
as $$
#variable_conflict use_column
declare
  v_from date := case when p_day_from is null then '-infinity'::date else p_day_from end;
  v_to   date := case when p_day_to is null then 'infinity'::date else p_day_to end;
  v_ids  uuid[];
begin
  if p_topic_id is not null or p_intents is not null then
    v_ids := case when p_intents is null
      then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
      else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
    end;
  end if;

  return query
  with ours as (
    select sum(d.positive_count)::bigint as pos,
           sum(d.negative_count)::bigint as neg,
           sum(d.mention_answers)::bigint as analysed
    from public.insights_brand_daily d
    where v_ids is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= v_from and d.day <= v_to
    union all
    select sum(d.positive_count)::bigint, sum(d.negative_count)::bigint,
           sum(d.mention_answers)::bigint
    from public.insights_prompt_daily d
    where v_ids is not null
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= v_from and d.day <= v_to
  ),
  rivals as (
    select d.competitor_id, d.positive_count, d.neutral_count, d.negative_count
    from public.insights_competitor_daily d
    where v_ids is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= v_from and d.day <= v_to
    union all
    select d.competitor_id, d.positive_count, d.neutral_count, d.negative_count
    from public.insights_competitor_prompt_daily d
    where v_ids is not null
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= v_from and d.day <= v_to
  )
  select null::text,
         coalesce(sum(o.pos), 0)::bigint,
         greatest(coalesce(sum(o.analysed), 0) - coalesce(sum(o.pos), 0) - coalesce(sum(o.neg), 0), 0)::bigint,
         coalesce(sum(o.neg), 0)::bigint
  from ours o
  union all
  select r.competitor_id,
         sum(r.positive_count)::bigint,
         sum(r.neutral_count)::bigint,
         sum(r.negative_count)::bigint
  from rivals r
  join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id
  group by r.competitor_id;
end;
$$;

comment on function public.competitor_sentiment_daily(uuid, text, text[], text, date, date, uuid, text[]) is
  'Positive / neutral / negative answers per brand over a window (00688): our brand (competitor_id null) from the answers naming it, each live competitor from its analysed answers. Same filters as competitor_aggregates_daily. Security invoker.';

revoke all on function public.competitor_sentiment_daily(uuid, text, text[], text, date, date, uuid, text[])
  from public, anon;
grant execute on function public.competitor_sentiment_daily(uuid, text, text[], text, date, date, uuid, text[])
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
