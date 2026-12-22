-- ============================================================================
-- 00593: the Overview's reads on their day index, without JIT
-- ============================================================================
-- The Overview opened slowly with a funnel stage (00592), above all on 90
-- days. A stage's view isn't pre-warmed: it is read live, and the Visibility
-- cache keeps it only when every section answered within the 8 s statement
-- timeout. Two causes, both older than the stage filter, which made them
-- show:
--   * A language sql function is planned with its arguments unknown, so
--     `(p_day_from is null or d.day >= p_day_from)` can't bound an index
--     scan, and under row-level security a coalesce() in a bound can't
--     either: the reads walked every day the brand has, whatever the window
--     (insights_kpi_series read 1.06 million competitor rows for 7 days).
--     A bound written as a case, `d.day >= (case when p_day_from is null
--     then '-infinity'::date else p_day_from end)`, is the same test (day is
--     never null in the rollups) and the index can use it.
--   * Those plans' estimates pass jit_above_cost, so each call compiled
--     itself first: 1.7 s of insights_kpi_series' 2 s. Every read here runs
--     without JIT, as 00536 did for the Topics and Perception reads.
-- On a brand of 250 prompts and 10 competitors over 6 months, the slowest
-- read of a stage's view went from 2.0 s to 0.04 s on 7 days, 2.0 to 0.19 s
-- on 30 and 2.2 to 0.55 s on 90; every read and filter returned the same
-- result before and after.
--
-- Functions only (CLAUDE.md rule 2): each body is 00592's, changed only in
-- its day bounds and given `set jit to 'off'`; create or replace keeps the
-- signatures, grants and comments. The other reads keep their bodies and
-- lose JIT alone.

begin;

-- insights_aggregates_daily
CREATE OR REPLACE FUNCTION public.insights_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  filtered as (
    select d.model_used, d.answer_count, d.sum_visibility, d.total_mentions,
           d.total_citations, d.positive_count, d.mentioning_answers, d.max_created_at,
           d.citation_answers, d.negative_count, d.sum_position, d.position_count,
           d.mention_answers, d.first_place_answers, d.citation_links
    from public.insights_brand_daily d
    where p_topic_id is null and p_intents is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select d.model_used, d.answer_count, d.sum_visibility, d.total_mentions,
           d.total_citations, d.positive_count, d.mentioning_answers, d.max_created_at,
           d.citation_answers, d.negative_count, d.sum_position, d.position_count,
           d.mention_answers, d.first_place_answers, d.citation_links
    from public.insights_prompt_daily d, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and d.brand_id = p_brand_id
      and d.prompt_id = any (tp.ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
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
$function$;

-- tracked_prompt_count_daily
CREATE OR REPLACE FUNCTION public.tracked_prompt_count_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  )
  select count(distinct r.prompt_id)::integer
  from (
    select pd.prompt_id
    from public.insights_prompt_daily pd
    where p_topic_id is null and p_intents is null
      and pd.brand_id = p_brand_id
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and pd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and pd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select pd.prompt_id
    from public.insights_prompt_daily pd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and pd.brand_id = p_brand_id
      and pd.prompt_id = any (tp.ids)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and pd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and pd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ) r
$function$;

-- competitor_aggregates_daily
CREATE OR REPLACE FUNCTION public.competitor_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
 SET work_mem TO '64MB'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
begin
  return (
    with topic_prompts as (
      select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
    ),
    brand_days as (
      select d.model_used, d.platform, d.answer_count, d.sum_visibility,
             d.total_mentions, d.total_citations
      from public.insights_brand_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select d.model_used, d.platform, d.answer_count, d.sum_visibility,
             d.total_mentions, d.total_citations
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ),
    prompt_days as (
      select d.model_used, d.platform, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select d.model_used, d.platform, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ),
    -- The topic's sightings, one row per (competitor, engine, prompt, day).
    topic_sightings as (
      select cpd.competitor_id, cpd.model_used, cpd.platform, cpd.prompt_id,
             cpd.sum_visibility, cpd.mention_count, cpd.total_citations
      from public.insights_competitor_prompt_daily cpd, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (tp.ids)
        and (p_platform is null or cpd.platform = p_platform)
        and (p_models is null or cpd.model_used = any (p_models))
        and (p_region is null or cpd.region = p_region)
        and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ),
    comp_engine as (
      select cd.competitor_id, cd.model_used, cd.platform,
             sum(cd.sum_visibility)  as sum_visibility,
             sum(cd.answer_count)    as row_count,
             sum(cd.total_mentions)  as total_mentions,
             sum(cd.total_citations) as total_citations
      from public.insights_competitor_daily cd
      where p_topic_id is null and p_intents is null
        and cd.brand_id = p_brand_id
        and (p_platform is null or cd.platform = p_platform)
        and (p_models is null or cd.model_used = any (p_models))
        and (p_region is null or cd.region = p_region)
        and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      group by cd.competitor_id, cd.model_used, cd.platform
      union all
      select c.id::text, te.model_used, te.platform,
             coalesce(s.sum_visibility, 0),
             te.row_count,
             coalesce(s.total_mentions, 0),
             coalesce(s.total_citations, 0)
      from (
        select model_used, platform, sum(answer_count) as row_count
        from brand_days
        where (p_topic_id is not null or p_intents is not null)
        group by model_used, platform
      ) te
      cross join public.competitors c
      left join (
        select competitor_id, model_used, platform,
               sum(sum_visibility)  as sum_visibility,
               sum(mention_count)   as total_mentions,
               sum(total_citations) as total_citations
        from topic_sightings
        group by competitor_id, model_used, platform
      ) s on s.competitor_id = c.id::text
         and s.model_used is not distinct from te.model_used
         and s.platform is not distinct from te.platform
      where c.brand_id = p_brand_id
    ),
    live_engine as (
      select ce.*, c.name
      from comp_engine ce
      join public.competitors c
        on c.id::text = ce.competitor_id and c.brand_id = p_brand_id
    ),
    comp_sightings as (
      select distinct s.competitor_id, s.model_used, s.platform, s.prompt_id
      from (
        select cpd.competitor_id, cpd.model_used, cpd.platform, cpd.prompt_id
        from public.insights_competitor_prompt_daily cpd
        where p_topic_id is null and p_intents is null
          and cpd.brand_id = p_brand_id
          and (p_platform is null or cpd.platform = p_platform)
          and (p_models is null or cpd.model_used = any (p_models))
          and (p_region is null or cpd.region = p_region)
          and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
          and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
        union all
        select ts.competitor_id, ts.model_used, ts.platform, ts.prompt_id
        from topic_sightings ts
      ) s
    ),
    brand_totals as (
      select
        coalesce((select sum(answer_count) from brand_days), 0)    as row_count,
        coalesce((select sum(sum_visibility) from brand_days), 0)  as sum_visibility,
        coalesce((select sum(total_mentions) from brand_days), 0)  as total_mentions,
        coalesce((select sum(total_citations) from brand_days), 0) as total_citations,
        (select count(distinct prompt_id) from prompt_days)        as prompt_count,
        (select count(distinct prompt_id) from prompt_days
          where has_mention or has_citation)                       as visible_prompts
    ),
    by_brand_provider as (
      select b.model_used, b.platform, b.sum_visibility, b.row_count,
             p.prompt_count, p.visible_prompts
      from (
        select model_used, platform,
               sum(sum_visibility) as sum_visibility,
               sum(answer_count)   as row_count
        from brand_days group by model_used, platform
      ) b
      join (
        select model_used, platform,
               count(distinct prompt_id) as prompt_count,
               count(distinct prompt_id)
                 filter (where has_mention or has_citation) as visible_prompts
        from prompt_days group by model_used, platform
      ) p on p.model_used is not distinct from b.model_used
         and p.platform is not distinct from b.platform
    ),
    visible_by_comp as (
      select competitor_id, count(distinct prompt_id) as visible_prompts
      from comp_sightings group by competitor_id
    ),
    visible_by_comp_engine as (
      select competitor_id, model_used, platform, count(*) as visible_prompts
      from comp_sightings group by competitor_id, model_used, platform
    ),
    by_competitor as (
      select
        le.competitor_id,
        max(le.name)              as name,
        sum(le.sum_visibility)    as sum_visibility,
        sum(le.row_count)         as row_count,
        coalesce(sum(le.total_mentions), 0)::bigint  as total_mentions,
        coalesce(sum(le.total_citations), 0)::bigint as total_citations,
        coalesce(max(v.visible_prompts), 0)          as visible_prompts
      from live_engine le
      left join visible_by_comp v on v.competitor_id = le.competitor_id
      group by le.competitor_id
    ),
    by_competitor_provider as (
      select
        le.model_used, le.platform, le.competitor_id,
        le.name                            as competitor_name,
        le.sum_visibility,
        le.row_count,
        coalesce(v.visible_prompts, 0)     as visible_prompts
      from live_engine le
      left join visible_by_comp_engine v
        on v.competitor_id = le.competitor_id
       and v.model_used is not distinct from le.model_used
       and v.platform is not distinct from le.platform
    )
    select jsonb_build_object(
      'brand_row_count',       b.row_count,
      'brand_sum_visibility',  b.sum_visibility,
      'brand_total_mentions',  b.total_mentions,
      'brand_total_citations', b.total_citations,
      'brand_prompt_count',    b.prompt_count,
      'brand_visible_prompts', b.visible_prompts,
      'by_competitor', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'competitor_id',   bc.competitor_id,
                  'name',            bc.name,
                  'sum_visibility',  bc.sum_visibility,
                  'row_count',       bc.row_count,
                  'total_mentions',  bc.total_mentions,
                  'total_citations', bc.total_citations,
                  'visible_prompts', bc.visible_prompts)
                order by bc.row_count desc, bc.competitor_id)
         from by_competitor bc),
        '[]'::jsonb),
      'by_brand_provider', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'model_used',      bbp.model_used,
                  'platform',        bbp.platform,
                  'sum_visibility',  bbp.sum_visibility,
                  'row_count',       bbp.row_count,
                  'prompt_count',    bbp.prompt_count,
                  'visible_prompts', bbp.visible_prompts)
                order by bbp.platform nulls last, bbp.model_used nulls last)
         from by_brand_provider bbp),
        '[]'::jsonb),
      'by_competitor_provider', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'model_used',      bcp.model_used,
                  'platform',        bcp.platform,
                  'competitor_id',   bcp.competitor_id,
                  'competitor_name', bcp.competitor_name,
                  'sum_visibility',  bcp.sum_visibility,
                  'row_count',       bcp.row_count,
                  'visible_prompts', bcp.visible_prompts)
                order by bcp.platform nulls last, bcp.model_used nulls last, bcp.competitor_id)
         from by_competitor_provider bcp),
        '[]'::jsonb)
    )
    from brand_totals b
  );
end;
$function$;

-- ai_visibility_aggregates_daily
CREATE OR REPLACE FUNCTION public.ai_visibility_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  brand_rows as (
    select d.answer_count, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count
    from public.insights_brand_daily d
    where p_topic_id is null and p_intents is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select d.answer_count, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count
    from public.insights_prompt_daily d, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and d.brand_id = p_brand_id
      and d.prompt_id = any (tp.ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ),
  comp_rows as (
    select cd.competitor_id, cd.mention_answers, cd.citation_answers,
           cd.sum_inv_position, cd.position_count
    from public.insights_competitor_daily cd
    where p_topic_id is null and p_intents is null
      and cd.brand_id = p_brand_id
      and (p_platform is null or cd.platform = p_platform)
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select cpd.competitor_id, cpd.mention_answers, cpd.citation_answers,
           cpd.sum_inv_position, cpd.position_count
    from public.insights_competitor_prompt_daily cpd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and cpd.brand_id = p_brand_id
      and cpd.prompt_id = any (tp.ids)
      and (p_platform is null or cpd.platform = p_platform)
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
      and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select c.id::text, 0, 0, null::numeric, 0
    from public.competitors c
    where (p_topic_id is not null or p_intents is not null)
      and c.brand_id = p_brand_id
      and exists (select 1 from brand_rows)
  ),
  brand_agg as (
    select
      coalesce(sum(answer_count), 0)    as answers,
      coalesce(sum(mention_answers), 0) as mention_answers,
      coalesce(sum(citation_answers), 0) as citation_answers,
      sum(sum_inv_position) / nullif(sum(position_count), 0) as position_factor
    from brand_rows
  ),
  comp_totals as (
    select competitor_id,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from comp_rows
    group by competitor_id
  ),
  comp_agg as (
    select ct.competitor_id, c.name, ct.mention_answers, ct.citation_answers,
           ct.sum_inv_position / nullif(ct.position_count, 0) as position_factor
    from comp_totals ct
    join public.competitors c
      on c.id::text = ct.competitor_id and c.brand_id = p_brand_id
  )
  select jsonb_build_object(
    'answers',          b.answers,
    'mention_answers',  b.mention_answers,
    'citation_answers', b.citation_answers,
    'position_factor',  b.position_factor,
    'by_competitor', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'competitor_id',    ca.competitor_id,
                'name',             ca.name,
                'mention_answers',  ca.mention_answers,
                'citation_answers', ca.citation_answers,
                'position_factor',  ca.position_factor)
              order by ca.mention_answers desc, ca.competitor_id)
       from comp_agg ca),
      '[]'::jsonb)
  )
  from brand_agg b;
$function$;

-- share_of_voice_aggregates_daily
CREATE OR REPLACE FUNCTION public.share_of_voice_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  brand_days as (
    select r.day, r.model_used, r.platform, sum(r.total_mentions) as total_mentions
    from (
      select d.day, d.model_used, d.platform, d.total_mentions
      from public.insights_brand_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select d.day, d.model_used, d.platform, d.total_mentions
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day, r.model_used, r.platform
  ),
  comp_days as (
    select r.day, r.model_used, r.platform, sum(r.total_mentions) as total_mentions
    from (
      select d.day, d.model_used, d.platform, d.total_mentions
      from public.insights_competitor_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select d.day, d.model_used, d.platform, d.mention_count
      from public.insights_competitor_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day, r.model_used, r.platform
  ),
  totals as (
    select
      coalesce((select sum(total_mentions) from brand_days), 0)::bigint as total_brand_mentions,
      coalesce((select sum(total_mentions) from comp_days), 0)::bigint  as total_competitor_mentions
  ),
  by_platform as (
    select b.model_used, b.platform,
           b.brand_mentions,
           coalesce(c.competitor_mentions, 0) as competitor_mentions
    from (
      select model_used, platform,
             coalesce(sum(total_mentions), 0)::bigint as brand_mentions
      from brand_days group by model_used, platform
    ) b
    left join (
      select model_used, platform,
             coalesce(sum(total_mentions), 0)::bigint as competitor_mentions
      from comp_days group by model_used, platform
    ) c on c.model_used is not distinct from b.model_used
       and c.platform is not distinct from b.platform
  ),
  by_day as (
    select b.day,
           b.brand_mentions,
           coalesce(c.competitor_mentions, 0) as competitor_mentions
    from (
      select to_char(day, 'YYYY-MM-DD') as day,
             coalesce(sum(total_mentions), 0)::bigint as brand_mentions
      from brand_days group by day
    ) b
    left join (
      select to_char(day, 'YYYY-MM-DD') as day,
             coalesce(sum(total_mentions), 0)::bigint as competitor_mentions
      from comp_days group by day
    ) c on c.day = b.day
  )
  select jsonb_build_object(
    'total_brand_mentions',      t.total_brand_mentions,
    'total_competitor_mentions', t.total_competitor_mentions,
    'by_platform', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used',          bp.model_used,
                'platform',            bp.platform,
                'brand_mentions',      bp.brand_mentions,
                'competitor_mentions', bp.competitor_mentions)
              order by bp.platform nulls last, bp.model_used nulls last)
       from by_platform bp),
      '[]'::jsonb),
    'by_day', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'day',                 bd.day,
                'brand_mentions',      bd.brand_mentions,
                'competitor_mentions', bd.competitor_mentions)
              order by bd.day)
       from by_day bd),
      '[]'::jsonb)
  )
  from totals t;
$function$;

-- visibility_rate_trend_daily
CREATE OR REPLACE FUNCTION public.visibility_rate_trend_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
 SET work_mem TO '64MB'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  brand_rows as (
    select d.day, d.answer_count, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count
    from public.insights_brand_daily d
    where p_topic_id is null and p_intents is null
      and d.brand_id = p_brand_id
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select d.day, d.answer_count, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count
    from public.insights_prompt_daily d, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and d.brand_id = p_brand_id
      and d.prompt_id = any (tp.ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ),
  brand_daily as (
    select day,
           sum(answer_count)     as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) / nullif(sum(position_count), 0) as position_factor,
           sum(position_count)   as position_n
    from brand_rows
    group by day
  ),
  prompt_daily as materialized (
    select r.day,
           count(distinct r.prompt_id) as prompt_count,
           count(distinct r.prompt_id)
             filter (where r.has_mention or r.has_citation) as visible_prompts
    from (
      select d.day, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select d.day, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day
  ),
  comp_totals as (
    select r.day, r.competitor_id,
           sum(r.mention_answers)  as mention_answers,
           sum(r.citation_answers) as citation_answers,
           sum(r.sum_inv_position) / nullif(sum(r.position_count), 0) as position_factor,
           sum(r.position_count)   as position_n
    from (
      select cd.day, cd.competitor_id, cd.mention_answers, cd.citation_answers,
             cd.sum_inv_position, cd.position_count
      from public.insights_competitor_daily cd
      where p_topic_id is null and p_intents is null
        and cd.brand_id = p_brand_id
        and (p_platform is null or cd.platform = p_platform)
        and (p_models is null or cd.model_used = any (p_models))
        and (p_region is null or cd.region = p_region)
        and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select cpd.day, cpd.competitor_id, cpd.mention_answers, cpd.citation_answers,
             cpd.sum_inv_position, cpd.position_count
      from public.insights_competitor_prompt_daily cpd, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (tp.ids)
        and (p_platform is null or cpd.platform = p_platform)
        and (p_models is null or cpd.model_used = any (p_models))
        and (p_region is null or cpd.region = p_region)
        and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select td.day, c.id::text, 0, 0, null::numeric, 0
      from (select distinct day from brand_rows where (p_topic_id is not null or p_intents is not null)) td
      cross join public.competitors c
      where c.brand_id = p_brand_id
    ) r
    group by r.day, r.competitor_id
  ),
  comp_daily as materialized (
    select ct.*
    from comp_totals ct
    join public.competitors c
      on c.id::text = ct.competitor_id and c.brand_id = p_brand_id
  ),
  comp_visible as materialized (
    select r.day, r.competitor_id, count(distinct r.prompt_id) as visible_prompts
    from (
      select cpd.day, cpd.competitor_id, cpd.prompt_id
      from public.insights_competitor_prompt_daily cpd
      where p_topic_id is null and p_intents is null
        and cpd.brand_id = p_brand_id
        and (p_platform is null or cpd.platform = p_platform)
        and (p_models is null or cpd.model_used = any (p_models))
        and (p_region is null or cpd.region = p_region)
        and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      union all
      select cpd.day, cpd.competitor_id, cpd.prompt_id
      from public.insights_competitor_prompt_daily cpd, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (tp.ids)
        and (p_platform is null or cpd.platform = p_platform)
        and (p_models is null or cpd.model_used = any (p_models))
        and (p_region is null or cpd.region = p_region)
        and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day, r.competitor_id
  )
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'day',              bd.day,
      'prompt_count',     coalesce(pd.prompt_count, 0),
      'visible_prompts',  coalesce(pd.visible_prompts, 0),
      'answers',          bd.answers,
      'mention_answers',  bd.mention_answers,
      'citation_answers', bd.citation_answers,
      'position_factor',  bd.position_factor,
      'position_n',       bd.position_n,
      'competitors', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'competitor_id',    cd.competitor_id,
                  'visible_prompts',  coalesce(cv.visible_prompts, 0),
                  'mention_answers',  cd.mention_answers,
                  'citation_answers', cd.citation_answers,
                  'position_factor',  cd.position_factor,
                  'position_n',       cd.position_n)
                order by cd.competitor_id)
         from comp_daily cd
         left join comp_visible cv
           on cv.day = cd.day and cv.competitor_id = cd.competitor_id
         where cd.day = bd.day),
        '[]'::jsonb)
    ) order by bd.day),
    '[]'::jsonb)
  from brand_daily bd
  left join prompt_daily pd on pd.day = bd.day;
$function$;

-- visible_prompt_stats_daily
CREATE OR REPLACE FUNCTION public.visible_prompt_stats_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with topic_prompts as (
    select case when p_intents is null
           then array(select p.id from public.prompts p where p.topic_id = p_topic_id)
           else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
         end as ids
  ),
  brand_rows as (
    select bd.mentioning_answers, bd.sum_visibility_visible
    from public.insights_brand_daily bd
    where p_topic_id is null and p_intents is null
      and bd.brand_id = p_brand_id
      and (p_platform is null or bd.platform = p_platform)
      and (p_models is null or bd.model_used = any (p_models))
      and (p_region is null or bd.region = p_region)
      and bd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and bd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select pd.mentioning_answers, pd.sum_visibility_visible
    from public.insights_prompt_daily pd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and pd.brand_id = p_brand_id
      and pd.prompt_id = any (tp.ids)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and pd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and pd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ),
  visible_rows as (
    select pd.prompt_id
    from public.insights_prompt_daily pd
    where p_topic_id is null and p_intents is null
      and pd.brand_id = p_brand_id
      and (pd.has_mention or pd.has_citation)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and pd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and pd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    union all
    select pd.prompt_id
    from public.insights_prompt_daily pd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and pd.brand_id = p_brand_id
      and pd.prompt_id = any (tp.ids)
      and (pd.has_mention or pd.has_citation)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and pd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and pd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  )
  select jsonb_build_object(
    'visible_prompts',
      (select count(distinct prompt_id) from visible_rows),
    'visible_results',
      coalesce((select sum(mentioning_answers) from brand_rows), 0),
    'sum_visibility_visible',
      coalesce((select sum(sum_visibility_visible) from brand_rows), 0)
  );
$function$;

-- insights_kpi_series
CREATE OR REPLACE FUNCTION public.insights_kpi_series(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with prompt_rows as (
    select d.*
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = d.prompt_id and p.topic_id = p_topic_id))
      and (p_intents is null or d.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  comp_days as (
    select cd.day, sum(cd.mention_count) as competitor_mentions
    from public.insights_competitor_prompt_daily cd
    where cd.brand_id = p_brand_id
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = cd.prompt_id and p.topic_id = p_topic_id))
      and (p_intents is null or cd.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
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
$function$;

-- insights_platform_compare_daily
CREATE OR REPLACE FUNCTION public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date DEFAULT NULL::date, p_cur_to date DEFAULT NULL::date, p_prev_from date DEFAULT NULL::date, p_prev_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_same_prompts boolean DEFAULT true, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  with prompt_rows as (
    select d.*,
           case when d.day between (case when p_cur_from is null then '-infinity'::date else p_cur_from end)
                               and (case when p_cur_to is null then 'infinity'::date else p_cur_to end)
                then 'cur' else 'prev' end as win
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_topic_id is null or d.prompt_id in (
             select p.id from public.prompts p where p.topic_id = p_topic_id))
      and (p_intents is null or d.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (d.day between (case when p_cur_from is null then '-infinity'::date else p_cur_from end)
                     and (case when p_cur_to is null then 'infinity'::date else p_cur_to end)
           or d.day between p_prev_from and p_prev_to)
  ),
  shared as (
    select prompt_id
    from prompt_rows
    group by prompt_id
    having bool_or(win = 'cur') and bool_or(win = 'prev')
  ),
  scoped as (
    select * from prompt_rows
    where not p_same_prompts or prompt_id in (select prompt_id from shared)
  ),
  platforms as (
    select model_used, platform, win,
           sum(answer_count)     as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count,
           sum(sum_position)     as sum_position,
           case when win = 'cur' then
             coalesce(array_agg(distinct prompt_id) filter (where has_mention or has_citation),
                      '{}')
           end                   as visible_prompt_ids,
           case when win = 'cur' then array_agg(distinct prompt_id) end
                                 as active_prompt_ids
    from scoped
    group by model_used, platform, win
  )
  select jsonb_build_object(
    'complete', not exists (
                  select 1 from prompt_rows
                  where mention_answers is null or negative_count is null),
    'platforms', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used',         p.model_used,
                'platform',           p.platform,
                'win',                p.win,
                'answers',            p.answers,
                'mention_answers',    p.mention_answers,
                'citation_answers',   p.citation_answers,
                'sum_inv_position',   p.sum_inv_position,
                'position_count',     p.position_count,
                'sum_position',       p.sum_position,
                'visible_prompt_ids', p.visible_prompt_ids,
                'active_prompt_ids',  p.active_prompt_ids))
       from platforms p),
      '[]'::jsonb)
  );
$function$;

-- insights_topic_competitors_daily
CREATE OR REPLACE FUNCTION public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET jit TO 'off'
 SET work_mem TO '64MB'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with topic_prompts as (
    select p.id as prompt_id, t.id as topic_id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.topics t on t.id = p.topic_id
    where ps.brand_id = p_brand_id
      and t.is_active
      and (p_intents is null or exists (
             select 1 from public.prompt_volumes pv
             where pv.prompt_id = p.id and pv.intent = any (p_intents)))
  ),
  brand_rows as (
    select tp.topic_id, d.prompt_id, d.answer_count, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count
    from public.insights_prompt_daily d
    join topic_prompts tp on tp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
  ),
  competitor_rows as (
    select tp.topic_id, c.id as competitor_id, cpd.mention_answers, cpd.citation_answers,
           cpd.sum_inv_position, cpd.position_count
    from public.insights_competitor_prompt_daily cpd
    join topic_prompts tp on tp.prompt_id = cpd.prompt_id
    -- Live competitors only, like the leaderboard.
    join public.competitors c on c.id::text = cpd.competitor_id and c.brand_id = p_brand_id
    where cpd.brand_id = p_brand_id
      and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
  ),
  brand as (
    select topic_id,
           count(distinct prompt_id) as prompts,
           sum(answer_count)         as answers,
           sum(mention_answers)      as mention_answers,
           sum(citation_answers)     as citation_answers,
           sum(sum_inv_position)     as sum_inv_position,
           sum(position_count)       as position_count
    from brand_rows
    group by topic_id
  ),
  competitor as (
    select topic_id, competitor_id,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from competitor_rows
    group by topic_id, competitor_id
  ),
  -- Each topic's competitors, folded once and joined to its row below.
  competitor_lists as (
    select topic_id,
           jsonb_agg(jsonb_build_object(
             'competitor_id',    competitor_id,
             'mention_answers',  mention_answers,
             'citation_answers', citation_answers,
             'sum_inv_position', sum_inv_position,
             'position_count',   position_count)) as competitors
    from competitor
    group by topic_id
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from brand_rows where mention_answers is null)
                and not exists (select 1 from competitor_rows where mention_answers is null),
    'topics', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'topic_id',         b.topic_id,
                'name',             t.name,
                'prompts',          b.prompts,
                'answers',          b.answers,
                'mention_answers',  b.mention_answers,
                'citation_answers', b.citation_answers,
                'sum_inv_position', b.sum_inv_position,
                'position_count',   b.position_count,
                'competitors',      coalesce(cl.competitors, '[]'::jsonb)))
       from brand b
       join public.topics t on t.id = b.topic_id
       left join competitor_lists cl on cl.topic_id = b.topic_id),
      '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$function$;

-- The other reads: bodies unchanged, no JIT.
alter function public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.insights_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.competitor_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.share_of_voice_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.ai_visibility_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.visibility_rate_trend(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.visible_prompt_stats(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.tracked_prompt_count(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) set jit to 'off';
alter function public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) set jit to 'off';
alter function public.insights_breakdown_groups(p_brand_id uuid, p_models text[], p_region text, p_topic_id uuid, p_day_from date, p_day_to date, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_intents text[]) set jit to 'off';
alter function public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_topic_id uuid, p_intents text[]) set jit to 'off';
alter function public.brand_data_health(p_brand_id uuid, p_day_from date, p_day_to date, p_region text, p_topic_id uuid, p_platform_models jsonb, p_known_cities text[], p_complete_to date, p_asked_before timestamp with time zone, p_intents text[]) set jit to 'off';
alter function public.insights_funnel_share_daily(uuid, date, date, text[], text, uuid) set jit to 'off';

commit;
