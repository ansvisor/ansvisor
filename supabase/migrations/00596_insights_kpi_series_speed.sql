-- ============================================================================
-- 00596: insights_kpi_series without a pass over every competitor sighting
-- ============================================================================
-- Measured on production (Server-Timing, 2026-12-09), on a brand of 743
-- prompts: the KPI cards' series was nearly the whole Overview read when it
-- wasn't cached, 15.6 s on 90 days, 48 s on Learn (TOFU) and 54 s on Choose
-- (BOFU), with every other section done by 6 to 10 s. Its competitor
-- mentions per day (comp_days) read every competitor sighting of the window
-- (insights_competitor_prompt_daily, a row per competitor, prompt, engine and
-- day), and with a stage or topic it tested each one against the prompts
-- with `prompt_id = any (<initplan array>)`, a filter compared element by
-- element on every row; the prompts' own rows (prompt_rows) did the same.
--
-- Now, as the other Overview reads do (share_of_voice_aggregates_daily):
--   * Without a stage or topic, the competitor mentions per day come from the
--     brand's competitor rollup (insights_competitor_daily), summed over the
--     same engines, region and days. Both rollups are written together from
--     the same answers (refresh_insights_daily_range), and the sum of
--     mention_count is the same: the prompt rollup drops only answers with no
--     prompt, which tracking never writes, and sightings with no mention,
--     citation or score, which add 0.
--   * With a stage or topic, the prompts are listed once (topic_prompts, as
--     in the other reads) and `prompt_id = any (tp.ids)` is an index condition
--     on (brand_id, prompt_id, day): only those prompts' rows are read.
-- Everything else is 00593's body. Every filter returned the same series
-- before and after on the test brands (scratch comparison over 7, 30, 90
-- days and all time; no stage, each stage, a topic, a model, a region).
--
-- Functions only (CLAUDE.md rule 2): create or replace keeps the signature,
-- grants and comment.

begin;

CREATE OR REPLACE FUNCTION public.insights_kpi_series(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    -- The stage's prompts (within the topic, if any), or the topic's.
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  prompt_rows as (
    select d.*
    from public.insights_prompt_daily d
    where p_topic_id is null and p_intents is null
      and d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select d.*
    from public.insights_prompt_daily d, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and d.brand_id = p_brand_id
      and d.prompt_id = any (tp.ids)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ),
  comp_days as (
    select r.day, sum(r.mentions) as competitor_mentions
    from (
      select cd.day, cd.total_mentions as mentions
      from public.insights_competitor_daily cd
      where p_topic_id is null and p_intents is null
        and cd.brand_id = p_brand_id
        and (p_models is null or cd.model_used = any (p_models))
        and (p_region is null or cd.region = p_region)
        and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select cd.day, cd.mention_count
      from public.insights_competitor_prompt_daily cd, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and cd.brand_id = p_brand_id
        and cd.prompt_id = any (tp.ids)
        and (p_models is null or cd.model_used = any (p_models))
        and (p_region is null or cd.region = p_region)
        and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day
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
$function$;

commit;
