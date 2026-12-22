-- ============================================================================
-- 00587: Overview's "Named first" and "Citation share" cards
-- ============================================================================
-- Two metrics competitors show and we can build from answers we already keep:
--
--   * Named first: of the answers naming the brand, the share that name it
--     first (prompt_results.mention_position = 1).
--   * Citation share: of every link the answers cite, the share pointing at
--     the brand's own domains (citation_count over the citations list).
--
-- The day-grain and prompt-grain brand rollups gain first_place_answers and
-- citation_links. As in 00131 the columns are nullable and nothing is
-- backfilled here (CLAUDE.md rule 2): a day not rewritten by
-- refresh_insights_daily since this migration reads NULL, the reads below
-- say so (rank_complete = false) and the app shows those two cards without
-- a value instead of a partial one. After deploying, run the existing
-- backfill, chunked by brand and month and safe to re-run:
--
--   cd server && node src/scripts/backfill-insights-daily.js
--
-- Each function is its latest definition (00536, 00191, 00434) with only those
-- fields added; existing fields are unchanged, so a web build from before
-- this migration keeps working.

-- ─── Columns ────────────────────────────────────────────────────────────────

-- The rollups are written all day: give up rather than queue behind a long
-- transaction (adding a nullable column itself is instant).
set lock_timeout = '5s';

alter table public.insights_brand_daily
  add column if not exists first_place_answers integer,
  add column if not exists citation_links integer;

alter table public.insights_prompt_daily
  add column if not exists first_place_answers integer,
  add column if not exists citation_links integer;

comment on column public.insights_brand_daily.first_place_answers is
  'Answers naming the brand first (mention_position = 1) (00587). NULL until refresh_insights_daily rewrites the day.';
comment on column public.insights_brand_daily.citation_links is
  'Every link the answers cite, the brand''s own included (00587). With total_citations it gives Citation share. NULL until refresh_insights_daily rewrites the day.';

-- ─── Refresh: 00536 plus the new columns ────────────────────────────────────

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
begin
  -- One refresh per brand at a time; the lock releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_insights_daily:' || p_brand_id::text, 0));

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
end;
$$;

revoke execute on function public.refresh_insights_daily(uuid, date, date)
  from public, anon, authenticated;

-- ─── Reads: 00191 plus the new fields ───────────────────────────────────────

create or replace function public.insights_aggregates_daily(
  p_brand_id uuid,
  p_platform text default null,
  p_models text[] default null,
  p_region text default null,
  p_day_from date default null,
  p_day_to date default null,
  p_topic_id uuid default null
) returns jsonb
language sql
stable
set search_path to 'public'
as $$
  with topic_prompts as (
    select array(select p.id from public.prompts p where p.topic_id = p_topic_id) as ids
  ),
  filtered as (
    select d.model_used, d.answer_count, d.sum_visibility, d.total_mentions,
           d.total_citations, d.positive_count, d.mentioning_answers, d.max_created_at,
           d.citation_answers, d.negative_count, d.sum_position, d.position_count,
           d.mention_answers, d.first_place_answers, d.citation_links
    from public.insights_brand_daily d
    where p_topic_id is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
    union all
    select d.model_used, d.answer_count, d.sum_visibility, d.total_mentions,
           d.total_citations, d.positive_count, d.mentioning_answers, d.max_created_at,
           d.citation_answers, d.negative_count, d.sum_position, d.position_count,
           d.mention_answers, d.first_place_answers, d.citation_links
    from public.insights_prompt_daily d, topic_prompts tp
    where p_topic_id is not null
      and d.brand_id = p_brand_id
      and d.prompt_id = any (tp.ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
  ),
  totals as (
    select
      coalesce(sum(answer_count), 0)       as total_results,
      coalesce(sum(sum_visibility), 0)     as sum_visibility,
      coalesce(sum(total_mentions), 0)     as total_mentions,
      coalesce(sum(total_citations), 0)    as total_citations,
      coalesce(sum(positive_count), 0)     as positive_count,
      coalesce(sum(mentioning_answers), 0) as mentioning_results,
      -- Answers naming the brand: Net sentiment's base, as on the Mentions page.
      coalesce(sum(mention_answers), 0)    as mention_results,
      max(max_created_at)                  as last_checked_at,
      coalesce(sum(citation_answers), 0)   as citation_answers,
      coalesce(sum(negative_count), 0)     as negative_count,
      sum(sum_position)                    as sum_position,
      coalesce(sum(position_count), 0)     as position_count,
      -- A day not rewritten since 00131 has no negative or position totals.
      not exists (select 1 from filtered where negative_count is null) as kpi_complete,
      coalesce(sum(first_place_answers), 0) as first_place_answers,
      coalesce(sum(citation_links), 0)      as citation_links,
      -- A day not rewritten since 00587 has neither.
      not exists (select 1 from filtered where citation_links is null) as rank_complete
    from filtered
  ),
  by_model as (
    select
      coalesce(model_used, 'unknown') as model_used,
      sum(sum_visibility)             as sum_visibility,
      sum(answer_count)               as result_count
    from filtered
    group by coalesce(model_used, 'unknown')
  )
  select jsonb_build_object(
    'total_results',      t.total_results,
    'sum_visibility',     t.sum_visibility,
    'total_mentions',     t.total_mentions,
    'total_citations',    t.total_citations,
    'positive_count',     t.positive_count,
    'mentioning_results', t.mentioning_results,
    'mention_results',    t.mention_results,
    'last_checked_at',    t.last_checked_at,
    'citation_answers',   t.citation_answers,
    'negative_count',     t.negative_count,
    'sum_position',       t.sum_position,
    'position_count',     t.position_count,
    'kpi_complete',       t.kpi_complete,
    'first_place_answers', t.first_place_answers,
    'citation_links',     t.citation_links,
    'rank_complete',      t.rank_complete,
    'by_model', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used',     bm.model_used,
                'sum_visibility', bm.sum_visibility,
                'result_count',   bm.result_count)
              order by bm.result_count desc, bm.model_used)
       from by_model bm),
      '[]'::jsonb)
  )
  from totals t;
$$;

CREATE OR REPLACE FUNCTION public.insights_aggregates(
  p_brand_id   uuid,
  p_platform   text         DEFAULT NULL,
  p_models     text[]       DEFAULT NULL,
  p_region     text         DEFAULT NULL,
  p_date_from  timestamptz  DEFAULT NULL,
  p_date_to    timestamptz  DEFAULT NULL,
  p_prompt_id  uuid         DEFAULT NULL,
  p_topic_id   uuid         DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH filtered AS (
    SELECT pr.visibility_score, pr.mention_count, pr.citation_count,
           pr.sentiment, pr.model_used, pr.created_at, pr.mention_position,
           pr.citations
    FROM public.prompt_results pr
    WHERE pr.brand_id = p_brand_id
      AND pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      AND (p_platform  IS NULL OR pr.platform    = p_platform)
      AND (p_models    IS NULL OR pr.model_used  = ANY (p_models))
      AND (p_region    IS NULL OR pr.region      = p_region)
      AND (p_date_from IS NULL OR pr.created_at >= p_date_from)
      AND (p_date_to   IS NULL OR pr.created_at <= p_date_to)
      AND (p_prompt_id IS NULL OR pr.prompt_id   = p_prompt_id)
      AND (p_topic_id  IS NULL OR EXISTS (
             SELECT 1 FROM public.prompts p
             WHERE p.id = pr.prompt_id AND p.topic_id = p_topic_id))
  ),
  totals AS (
    SELECT
      COUNT(*)                                                AS total_results,
      COALESCE(SUM(visibility_score), 0)                      AS sum_visibility,
      COALESCE(SUM(mention_count), 0)                         AS total_mentions,
      COALESCE(SUM(citation_count), 0)                        AS total_citations,
      COUNT(*) FILTER (WHERE sentiment = 'positive')          AS positive_count,
      COUNT(*) FILTER (WHERE mention_count > 0
                          OR citation_count > 0)               AS mentioning_results,
      COUNT(*) FILTER (WHERE mention_count > 0)               AS mention_results,
      MAX(created_at)                                         AS last_checked_at,
      COUNT(*) FILTER (WHERE citation_count > 0)              AS citation_answers,
      COUNT(*) FILTER (WHERE sentiment = 'negative')          AS negative_count,
      SUM(mention_position)
        FILTER (WHERE mention_position IS NOT NULL)           AS sum_position,
      COUNT(*) FILTER (WHERE mention_position IS NOT NULL)    AS position_count,
      COUNT(*) FILTER (WHERE mention_position = 1)            AS first_place_answers,
      COALESCE(SUM(GREATEST(COALESCE(jsonb_array_length(
        CASE WHEN jsonb_typeof(citations) = 'array' THEN citations END), 0),
        COALESCE(citation_count, 0))), 0)                    AS citation_links
    FROM filtered
  ),
  by_model AS (
    SELECT
      COALESCE(model_used, 'unknown') AS model_used,
      SUM(visibility_score)           AS sum_visibility,
      COUNT(*)                        AS result_count
    FROM filtered
    GROUP BY COALESCE(model_used, 'unknown')
  )
  SELECT jsonb_build_object(
    'total_results',       t.total_results,
    'sum_visibility',      t.sum_visibility,
    'total_mentions',      t.total_mentions,
    'total_citations',     t.total_citations,
    'positive_count',      t.positive_count,
    'mentioning_results',  t.mentioning_results,
    'mention_results',     t.mention_results,
    'last_checked_at',     t.last_checked_at,
    'citation_answers',    t.citation_answers,
    'negative_count',      t.negative_count,
    'sum_position',        t.sum_position,
    'position_count',      t.position_count,
    'kpi_complete',        true,
    'first_place_answers', t.first_place_answers,
    'citation_links',      t.citation_links,
    'rank_complete',       true,
    'by_model', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'model_used',     bm.model_used,
                'sum_visibility', bm.sum_visibility,
                'result_count',   bm.result_count)
              ORDER BY bm.result_count DESC, bm.model_used)
       FROM by_model bm),
      '[]'::jsonb)
  )
  FROM totals t;
$$;

create or replace function public.insights_kpi_series(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  with prompt_rows as (
    select d.*
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = d.prompt_id and p.topic_id = p_topic_id))
  ),
  comp_days as (
    select cd.day, sum(cd.mention_count) as competitor_mentions
    from public.insights_competitor_prompt_daily cd
    where cd.brand_id = p_brand_id
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and (p_day_from is null or cd.day >= p_day_from)
      and (p_day_to is null or cd.day <= p_day_to)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = cd.prompt_id and p.topic_id = p_topic_id))
    group by cd.day
  ),
  days as (
    select r.day,
           sum(r.answer_count)       as answers,
           sum(r.citation_answers)   as citation_answers,
           sum(r.total_mentions)     as total_mentions,
           sum(r.total_citations)    as total_citations,
           sum(r.positive_count)     as positive_count,
           sum(r.negative_count)     as negative_count,
           sum(r.mentioning_answers) as mentioning_answers,
           sum(r.mention_answers)    as mention_answers,
           sum(r.sum_position)       as sum_position,
           sum(r.position_count)     as position_count,
           sum(r.first_place_answers) as first_place_answers,
           sum(r.citation_links)     as citation_links,
           count(distinct r.prompt_id) filter (where r.has_mention or r.has_citation)
                                     as visible_prompts,
           count(distinct r.prompt_id) as active_prompts
    from prompt_rows r
    group by r.day
  )
  select jsonb_build_object(
    'complete', not exists (
                  select 1 from prompt_rows
                  where mention_answers is null or negative_count is null),
    -- 00587: false while a row read predates first_place_answers / citation_links.
    'rank_complete', not exists (select 1 from prompt_rows where citation_links is null),
    'days', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'day',                 d.day,
                'answers',             d.answers,
                'citation_answers',    d.citation_answers,
                'total_mentions',      d.total_mentions,
                'total_citations',     d.total_citations,
                'positive_count',      d.positive_count,
                'negative_count',      d.negative_count,
                'mentioning_answers',  d.mentioning_answers,
                'mention_answers',     d.mention_answers,
                'sum_position',        d.sum_position,
                'position_count',      d.position_count,
                'first_place_answers', d.first_place_answers,
                'citation_links',      d.citation_links,
                'visible_prompts',     d.visible_prompts,
                'active_prompts',      d.active_prompts,
                'competitor_mentions', coalesce(c.competitor_mentions, 0))
              order by d.day)
       from days d
       left join comp_days c using (day)),
      '[]'::jsonb)
  );
$$;

-- ─── Same prompts: 00434 plus the new fields ────────────────────────────────
-- "Compare: Same prompts" (on by default) measures every card's change on
-- the prompts answered in both periods; the two new cards' too.

create or replace function public.insights_same_prompt_compare(
  p_brand_id uuid,
  p_cur_from timestamptz,
  p_cur_to timestamptz,
  p_prev_from timestamptz,
  p_prev_to timestamptz,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null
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
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with filtered as (
    select pr.prompt_id, pr.mention_count, pr.citation_count,
           pr.mention_position, pr.sentiment, pr.competitor_mentions, pr.citations,
           pr.created_at >= p_cur_from and pr.created_at <= p_cur_to   as in_cur,
           pr.created_at >= p_prev_from and pr.created_at <= p_prev_to as in_prev
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_models is null or pr.model_used = any (p_models))
      and (p_region is null or pr.region = p_region)
      and pr.created_at >= p_prev_from
      and pr.created_at <= p_cur_to
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = pr.prompt_id and p.topic_id = p_topic_id))
  ),
  presence as (
    select prompt_id,
           bool_or(in_cur)  as in_cur,
           bool_or(in_prev) as in_prev
    from filtered
    group by prompt_id
  ),
  same_prompts as (
    select prompt_id from presence where in_cur and in_prev
  ),
  -- Each window selected on its own, inclusive at both ends like
  -- ai_visibility_aggregates: an answer exactly on the boundary counts in
  -- both, as it does on the card.
  same_rows as not materialized (
    select w.win, f.*
    from filtered f
    join same_prompts s using (prompt_id)
    cross join lateral (values ('cur', f.in_cur), ('prev', f.in_prev)) w(win, inside)
    where w.inside
  ),
  brand_agg as (
    select win,
           count(*)                                                   as answers,
           count(*) filter (where mention_count > 0)                  as mention_answers,
           count(*) filter (where citation_count > 0)                 as citation_answers,
           avg(1.0 / mention_position) filter (where mention_position is not null)
                                                                      as position_factor,
           coalesce(sum(mention_count), 0)                            as total_mentions,
           coalesce(sum(citation_count), 0)                           as total_citations,
           count(*) filter (where sentiment = 'positive')             as positive_count,
           count(*) filter (where mention_count > 0 or citation_count > 0)
                                                                      as mentioning_answers,
           count(*) filter (where sentiment = 'negative')             as negative_count,
           sum(mention_position) filter (where mention_position is not null)
                                                                      as sum_position,
           count(*) filter (where mention_position is not null)       as position_count,
           count(*) filter (where mention_position = 1)               as first_place_answers,
           coalesce(sum(greatest(coalesce(jsonb_array_length(
             case when jsonb_typeof(citations) = 'array' then citations end), 0),
             coalesce(citation_count, 0))), 0)                       as citation_links,
           count(distinct prompt_id) filter (where mention_count > 0 or citation_count > 0)
                                                                      as visible_prompts
    from same_rows
    group by win
  ),
  -- The competitor entries of the shared prompts' answers, unpacked once.
  comp_entries as materialized (
    select r.win, cm.value as entry
    from same_rows r
    cross join lateral jsonb_array_elements(coalesce(r.competitor_mentions, '[]'::jsonb)) cm
    where cm.value ? 'competitor_id'
  ),
  comp_agg as (
    select e.win,
           e.entry->>'competitor_id' as competitor_id,
           max(c.name)               as name,
           count(*) filter (where coalesce((e.entry->>'mention_count')::int, 0) > 0)
                                     as mention_answers,
           count(*) filter (where coalesce((e.entry->>'citation_count')::int, 0) > 0)
                                     as citation_answers,
           avg(1.0 / (e.entry->>'mention_position')::numeric)
             filter (where (e.entry->>'mention_position') is not null)
                                     as position_factor
    from comp_entries e
    join public.competitors c
      on c.id::text = e.entry->>'competitor_id' and c.brand_id = p_brand_id
    group by e.win, e.entry->>'competitor_id'
  ),
  -- Every competitor's mentions on the shared prompts, for share of voice.
  comp_mentions as (
    select win, sum(coalesce((entry->>'mention_count')::int, 0)) as mentions
    from comp_entries
    group by win
  ),
  windows(win) as (values ('cur'), ('prev'))
  select jsonb_build_object(
    'complete',        true,
    'rank_complete',   true,
    'same_prompts',    (select count(*) from same_prompts),
    'new_prompts',     (select count(*) from presence where in_cur and not in_prev),
    'dropped_prompts', (select count(*) from presence where in_prev and not in_cur)
  ) || (
    select jsonb_object_agg(w.win, jsonb_build_object(
      'answers',            coalesce(b.answers, 0),
      'mention_answers',    coalesce(b.mention_answers, 0),
      'citation_answers',   coalesce(b.citation_answers, 0),
      'position_factor',    b.position_factor,
      'total_mentions',     coalesce(b.total_mentions, 0),
      'total_citations',    coalesce(b.total_citations, 0),
      'positive_count',     coalesce(b.positive_count, 0),
      'mentioning_answers', coalesce(b.mentioning_answers, 0),
      'negative_count',     coalesce(b.negative_count, 0),
      'sum_position',       b.sum_position,
      'position_count',     coalesce(b.position_count, 0),
      'first_place_answers', coalesce(b.first_place_answers, 0),
      'citation_links',     coalesce(b.citation_links, 0),
      'visible_prompts',    coalesce(b.visible_prompts, 0),
      'competitor_mentions', coalesce((select cm.mentions from comp_mentions cm where cm.win = w.win), 0),
      'by_competitor', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'competitor_id',    ca.competitor_id,
                  'name',             ca.name,
                  'mention_answers',  ca.mention_answers,
                  'citation_answers', ca.citation_answers,
                  'position_factor',  ca.position_factor)
                order by ca.mention_answers desc, ca.competitor_id)
         from comp_agg ca where ca.win = w.win),
        '[]'::jsonb)))
    from windows w
    left join brand_agg b on b.win = w.win
  )
  into v_result;

  return v_result;
end;
$$;

create or replace function public.insights_same_prompt_compare_daily(
  p_brand_id uuid,
  p_cur_from date,
  p_cur_to date,
  p_prev_from date,
  p_prev_to date,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null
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
  v_result jsonb;
  -- The topic's prompts, resolved once; null reads every prompt.
  v_topic  uuid[] := case when p_topic_id is not null then
                       array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                     end;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with per_prompt as (
    -- One row per prompt and window: nothing below reads the per-day rows.
    select d.prompt_id,
           case when d.day between p_cur_from and p_cur_to then 'cur' else 'prev' end as win,
           sum(d.answer_count)                as answers,
           sum(d.mention_answers)             as mention_answers,
           sum(d.citation_answers)            as citation_answers,
           sum(d.sum_inv_position)            as sum_inv_position,
           sum(d.position_count)              as position_count,
           sum(d.total_mentions)              as total_mentions,
           sum(d.total_citations)             as total_citations,
           sum(d.positive_count)              as positive_count,
           sum(d.mentioning_answers)          as mentioning_answers,
           sum(d.negative_count)              as negative_count,
           sum(d.sum_position)                as sum_position,
           sum(d.first_place_answers)         as first_place_answers,
           sum(d.citation_links)              as citation_links,
           bool_or(d.citation_links is null)  as rank_stale,
           bool_or(d.has_mention or d.has_citation) as visible,
           bool_or(d.mention_answers is null or d.negative_count is null) as stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (v_topic is null or d.prompt_id = any (v_topic))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (d.day between p_cur_from and p_cur_to or d.day between p_prev_from and p_prev_to)
    group by 1, 2
  ),
  presence as (
    select prompt_id,
           bool_or(win = 'cur' and answers > 0)  as in_cur,
           bool_or(win = 'prev' and answers > 0) as in_prev
    from per_prompt
    group by prompt_id
  ),
  same_prompts as (
    select prompt_id from presence where in_cur and in_prev
  ),
  brand_agg as (
    select p.win,
           sum(p.answers)            as answers,
           sum(p.mention_answers)    as mention_answers,
           sum(p.citation_answers)   as citation_answers,
           sum(p.sum_inv_position) / nullif(sum(p.position_count), 0) as position_factor,
           sum(p.total_mentions)     as total_mentions,
           sum(p.total_citations)    as total_citations,
           sum(p.positive_count)     as positive_count,
           sum(p.mentioning_answers) as mentioning_answers,
           sum(p.negative_count)     as negative_count,
           sum(p.sum_position)       as sum_position,
           sum(p.position_count)     as position_count,
           sum(p.first_place_answers) as first_place_answers,
           sum(p.citation_links)     as citation_links,
           count(*) filter (where p.visible) as visible_prompts
    from per_prompt p
    join same_prompts s using (prompt_id)
    group by p.win
  ),
  comp_sums as (
    select case when cd.day between p_cur_from and p_cur_to then 'cur' else 'prev' end as win,
           cd.competitor_id,
           sum(cd.mention_answers)  as mention_answers,
           sum(cd.citation_answers) as citation_answers,
           sum(cd.sum_inv_position) / nullif(sum(cd.position_count), 0) as position_factor,
           sum(cd.mention_count)    as mentions,
           bool_or(cd.mention_answers is null) as stale
    from public.insights_competitor_prompt_daily cd
    where cd.brand_id = p_brand_id
      and cd.prompt_id in (select prompt_id from same_prompts)
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and (cd.day between p_cur_from and p_cur_to or cd.day between p_prev_from and p_prev_to)
    group by 1, 2
  ),
  -- Competitors tracked in each window, from the dense day-grain table (see
  -- 00130): one added during the period then has no previous value.
  tracked as (
    select distinct
           case when cd.day between p_cur_from and p_cur_to then 'cur' else 'prev' end as win,
           cd.competitor_id
    from public.insights_competitor_daily cd
    where cd.brand_id = p_brand_id
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and (cd.day between p_cur_from and p_cur_to or cd.day between p_prev_from and p_prev_to)
  ),
  comp_agg as (
    select t.win,
           t.competitor_id,
           c.name,
           coalesce(cs.mention_answers, 0)  as mention_answers,
           coalesce(cs.citation_answers, 0) as citation_answers,
           cs.position_factor
    from tracked t
    join public.competitors c
      on c.id::text = t.competitor_id and c.brand_id = p_brand_id
    left join comp_sums cs
      on cs.win = t.win and cs.competitor_id = t.competitor_id
  ),
  -- Every competitor's mentions on the shared prompts, for share of voice
  -- (which counts all competitors, as share_of_voice_aggregates does).
  comp_mentions as (
    select win, sum(mentions) as mentions from comp_sums group by win
  ),
  windows(win) as (values ('cur'), ('prev'))
  select jsonb_build_object(
    'complete', not exists (select 1 from per_prompt where stale)
                and not exists (select 1 from comp_sums where stale),
    -- 00587: Named first and Citation share have their own, so the other
    -- changes don't wait for this backfill.
    'rank_complete', not exists (select 1 from per_prompt where rank_stale),
    'same_prompts',    (select count(*) from same_prompts),
    'new_prompts',     (select count(*) from presence where in_cur and not in_prev),
    'dropped_prompts', (select count(*) from presence where in_prev and not in_cur)
  ) || (
    select jsonb_object_agg(w.win, jsonb_build_object(
      'answers',            coalesce(b.answers, 0),
      'mention_answers',    coalesce(b.mention_answers, 0),
      'citation_answers',   coalesce(b.citation_answers, 0),
      'position_factor',    b.position_factor,
      'total_mentions',     coalesce(b.total_mentions, 0),
      'total_citations',    coalesce(b.total_citations, 0),
      'positive_count',     coalesce(b.positive_count, 0),
      'mentioning_answers', coalesce(b.mentioning_answers, 0),
      'negative_count',     coalesce(b.negative_count, 0),
      'sum_position',       b.sum_position,
      'position_count',     coalesce(b.position_count, 0),
      'first_place_answers', coalesce(b.first_place_answers, 0),
      'citation_links',     coalesce(b.citation_links, 0),
      'visible_prompts',    coalesce(b.visible_prompts, 0),
      'competitor_mentions', coalesce((select cm.mentions from comp_mentions cm where cm.win = w.win), 0),
      'by_competitor', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'competitor_id',    ca.competitor_id,
                  'name',             ca.name,
                  'mention_answers',  ca.mention_answers,
                  'citation_answers', ca.citation_answers,
                  'position_factor',  ca.position_factor)
                order by ca.mention_answers desc, ca.competitor_id)
         from comp_agg ca where ca.win = w.win),
        '[]'::jsonb)))
    from windows w
    left join brand_agg b on b.win = w.win
  )
  into v_result;

  return v_result;
end;
$$;

reset lock_timeout;

notify pgrst, 'reload schema';
