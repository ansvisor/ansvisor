-- The funnel stage filter on Visibility's Overview (development plan, 03b,
-- the owner's mockup): All / Learn · TOFU / Compare · MOFU / Choose · BOFU.
--
-- A stage is a set of prompt intents (prompt_volumes.intent; the web's
-- lib/funnel-stages.ts STAGE_INTENTS). Every read the Overview makes takes a
-- new last argument, p_intents text[] default null, and narrows its prompts
-- by intent wherever it narrows them by topic: the daily reads take their
-- prompt-grain branch, as for a topic; the raw reads and prompt lists add
-- one predicate. With p_intents null each function runs exactly the
-- expressions it ran before, so every existing call, page and cache is
-- unchanged.
--
-- prompt_volumes has row-level security and no policy, so members can't read
-- it, nor security invoker functions for them: the intents are resolved by
-- insights_prompt_filter, security definer, which checks access to the brand
-- first, as the Insights functions do (00434), and returns an empty list for
-- a brand the caller can't see.
--
-- Functions only: no table, index or data changes (CLAUDE.md rule 2). Each
-- function is dropped and created again with the new argument, so it keeps
-- one overload; its settings, grants and comment are written out again.
-- Bodies are each function's latest definition (pg_get_functiondef), changed
-- only where it reads the topic.

begin;

-- The brand's prompts whose intent is one of p_intents, within the topic when
-- one is given. Null without intents (no stage: the callers' own topic path).
create or replace function public.insights_prompt_filter(
  p_brand_id uuid,
  p_topic_id uuid default null,
  p_intents  text[] default null
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_intents is null then
    return null;
  end if;
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return '{}'::uuid[];
  end if;
  return array(
    select p.id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.prompt_volumes pv on pv.prompt_id = p.id
    where ps.brand_id = p_brand_id
      and pv.intent = any (p_intents)
      and (p_topic_id is null or p.topic_id = p_topic_id)
  );
end;
$$;

revoke all on function public.insights_prompt_filter(uuid, uuid, text[]) from public, anon;
grant execute on function public.insights_prompt_filter(uuid, uuid, text[]) to authenticated, service_role;

comment on function public.insights_prompt_filter(uuid, uuid, text[]) is
  'The brand''s prompts in a funnel stage (their intents), within a topic when given: the Overview''s stage filter. Null without intents; empty for a brand the caller can''t see.';

-- insights_aggregates_daily
drop function if exists public.insights_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
$function$;
revoke all on function public.insights_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- tracked_prompt_count_daily
drop function if exists public.tracked_prompt_count_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.tracked_prompt_count_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
      and (p_day_from is null or pd.day >= p_day_from)
      and (p_day_to is null or pd.day <= p_day_to)
    union all
    select pd.prompt_id
    from public.insights_prompt_daily pd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and pd.brand_id = p_brand_id
      and pd.prompt_id = any (tp.ids)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and (p_day_from is null or pd.day >= p_day_from)
      and (p_day_to is null or pd.day <= p_day_to)
  ) r
$function$;
revoke all on function public.tracked_prompt_count_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.tracked_prompt_count_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- competitor_aggregates_daily
drop function if exists public.competitor_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.competitor_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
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
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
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
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
    ),
    prompt_days as (
      select d.model_used, d.platform, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d
      where p_topic_id is null and p_intents is null
        and d.brand_id = p_brand_id
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
      union all
      select d.model_used, d.platform, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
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
        and (p_day_from is null or cpd.day >= p_day_from)
        and (p_day_to is null or cpd.day <= p_day_to)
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
        and (p_day_from is null or cd.day >= p_day_from)
        and (p_day_to is null or cd.day <= p_day_to)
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
          and (p_day_from is null or cpd.day >= p_day_from)
          and (p_day_to is null or cpd.day <= p_day_to)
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
revoke all on function public.competitor_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.competitor_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- ai_visibility_aggregates_daily
drop function if exists public.ai_visibility_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.ai_visibility_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
      and (p_day_from is null or cd.day >= p_day_from)
      and (p_day_to is null or cd.day <= p_day_to)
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
      and (p_day_from is null or cpd.day >= p_day_from)
      and (p_day_to is null or cpd.day <= p_day_to)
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
revoke all on function public.ai_visibility_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.ai_visibility_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- share_of_voice_aggregates_daily
drop function if exists public.share_of_voice_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.share_of_voice_aggregates_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
      union all
      select d.day, d.model_used, d.platform, d.total_mentions
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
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
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
      union all
      select d.day, d.model_used, d.platform, d.mention_count
      from public.insights_competitor_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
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
revoke all on function public.share_of_voice_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.share_of_voice_aggregates_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- visibility_rate_trend_daily
drop function if exists public.visibility_rate_trend_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.visibility_rate_trend_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
      union all
      select d.day, d.prompt_id, d.has_mention, d.has_citation
      from public.insights_prompt_daily d, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (tp.ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (p_day_from is null or d.day >= p_day_from)
        and (p_day_to is null or d.day <= p_day_to)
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
        and (p_day_from is null or cd.day >= p_day_from)
        and (p_day_to is null or cd.day <= p_day_to)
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
        and (p_day_from is null or cpd.day >= p_day_from)
        and (p_day_to is null or cpd.day <= p_day_to)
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
        and (p_day_from is null or cpd.day >= p_day_from)
        and (p_day_to is null or cpd.day <= p_day_to)
      union all
      select cpd.day, cpd.competitor_id, cpd.prompt_id
      from public.insights_competitor_prompt_daily cpd, topic_prompts tp
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (tp.ids)
        and (p_platform is null or cpd.platform = p_platform)
        and (p_models is null or cpd.model_used = any (p_models))
        and (p_region is null or cpd.region = p_region)
        and (p_day_from is null or cpd.day >= p_day_from)
        and (p_day_to is null or cpd.day <= p_day_to)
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
revoke all on function public.visibility_rate_trend_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.visibility_rate_trend_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- visible_prompt_stats_daily
drop function if exists public.visible_prompt_stats_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.visible_prompt_stats_daily(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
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
      and (p_day_from is null or bd.day >= p_day_from)
      and (p_day_to is null or bd.day <= p_day_to)
    union all
    select pd.mentioning_answers, pd.sum_visibility_visible
    from public.insights_prompt_daily pd, topic_prompts tp
    where (p_topic_id is not null or p_intents is not null)
      and pd.brand_id = p_brand_id
      and pd.prompt_id = any (tp.ids)
      and (p_platform is null or pd.platform = p_platform)
      and (p_models is null or pd.model_used = any (p_models))
      and (p_region is null or pd.region = p_region)
      and (p_day_from is null or pd.day >= p_day_from)
      and (p_day_to is null or pd.day <= p_day_to)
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
      and (p_day_from is null or pd.day >= p_day_from)
      and (p_day_to is null or pd.day <= p_day_to)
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
      and (p_day_from is null or pd.day >= p_day_from)
      and (p_day_to is null or pd.day <= p_day_to)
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
revoke all on function public.visible_prompt_stats_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.visible_prompt_stats_daily(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_day_from date, p_day_to date, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- insights_change_drivers_daily
drop function if exists public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_same_prompts boolean DEFAULT true, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET work_mem TO '64MB'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_result jsonb;
  -- The topic's prompts, resolved once; null reads every prompt.
  v_topic  uuid[] := case when p_intents is not null then
                         public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                       when p_topic_id is not null then
                       array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                     end;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with per_engine as (
    -- One row per prompt, engine and window: nothing below reads the
    -- per-day rows.
    select d.prompt_id, d.model_used, d.platform,
           case when d.day between p_cur_from and p_cur_to then 'cur' else 'prev' end as win,
           sum(d.answer_count)                as answers,
           sum(d.mention_answers)             as mention_answers,
           sum(d.citation_answers)            as citation_answers,
           sum(d.sum_inv_position)            as sum_inv_position,
           sum(d.position_count)              as position_count,
           bool_or(d.mention_answers is null) as stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (v_topic is null or d.prompt_id = any (v_topic))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (d.day between p_cur_from and p_cur_to or d.day between p_prev_from and p_prev_to)
    group by 1, 2, 3, 4
  ),
  presence as (
    select prompt_id,
           bool_or(win = 'cur')  as in_cur,
           bool_or(win = 'prev') as in_prev
    from per_engine
    group by prompt_id
  ),
  scoped as (
    select r.* from per_engine r join presence p using (prompt_id)
    where not p_same_prompts or (p.in_cur and p.in_prev)
  ),
  by_prompt as (
    select prompt_id, win,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by prompt_id, win
  ),
  by_engine as (
    select model_used, platform, win,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by model_used, platform, win
  ),
  added as (
    select p.created_at
    from presence pr
    join public.prompts p on p.id = pr.prompt_id
    where pr.in_cur and not pr.in_prev
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from per_engine where stale),
    'prompts', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'prompt_id',        b.prompt_id,
                'win',              b.win,
                'answers',          b.answers,
                'mention_answers',  b.mention_answers,
                'citation_answers', b.citation_answers,
                'sum_inv_position', b.sum_inv_position,
                'position_count',   b.position_count))
       from by_prompt b),
      '[]'::jsonb),
    'engines', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used',       e.model_used,
                'platform',         e.platform,
                'win',              e.win,
                'answers',          e.answers,
                'mention_answers',  e.mention_answers,
                'citation_answers', e.citation_answers,
                'sum_inv_position', e.sum_inv_position,
                'position_count',   e.position_count))
       from by_engine e),
      '[]'::jsonb),
    'prompt_info', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'id',         p.id,
                'text',       p.text,
                'topic_id',   p.topic_id,
                'topic_name', t.name))
       from public.prompts p
       left join public.topics t on t.id = p.topic_id
       where p.id in (select prompt_id from by_prompt)),
      '[]'::jsonb),
    -- Dates only for prompts created this period: one answered again after
    -- a pause is new to the comparison, not newly added.
    'new_prompts', (select jsonb_build_object(
                      'count',       count(*),
                      'first_added', min(created_at) filter (
                                       where created_at >= (p_cur_from::timestamp at time zone 'utc')),
                      'last_added',  max(created_at) filter (
                                       where created_at >= (p_cur_from::timestamp at time zone 'utc')))
                    from added)
  )
  into v_result;

  return v_result;
end;
$function$;
revoke all on function public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) to authenticated, service_role;
comment on function public.insights_change_drivers_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) is
  $c$Insights "Why it changed" (VIS-009, 00135; by topic, 00164): Visibility components per prompt and per (model, platform) in both comparison windows, over the prompts answered in both when p_same_prompts, with prompt text and topic, and the prompts new this period, from the prompt-grain rollups. complete=false until they are backfilled (00130). Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.$c$;

-- insights_same_prompt_compare_daily
drop function if exists public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET work_mem TO '64MB'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_result jsonb;
  -- The topic's prompts, resolved once; null reads every prompt.
  v_topic  uuid[] := case when p_intents is not null then
                         public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                       when p_topic_id is not null then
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
$function$;
revoke all on function public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) to authenticated, service_role;
comment on function public.insights_same_prompt_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) is
  $c$Insights "Same prompts" (VIS-002, 00130; by topic, 00164): both windows' Visibility, mention, citation and sentiment totals over the prompts answered in both, from the prompt-grain rollups, plus new/dropped prompt counts. complete=false until the rows are rewritten by refresh_insights_daily. Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.$c$;

-- insights_kpi_series
drop function if exists public.insights_kpi_series(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_kpi_series(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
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
      and (p_intents is null or d.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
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
revoke all on function public.insights_kpi_series(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_kpi_series(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) to anon, authenticated, service_role;
comment on function public.insights_kpi_series(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) is
  $c$Insights KPI sparklines (VIS-003, 00131): the cards' components per day from the prompt-grain rollups, topic filter included. complete=false until the rows are rewritten by refresh_insights_daily.$c$;

-- insights_platform_compare_daily
drop function if exists public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date DEFAULT NULL::date, p_cur_to date DEFAULT NULL::date, p_prev_from date DEFAULT NULL::date, p_prev_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_same_prompts boolean DEFAULT true, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with prompt_rows as (
    select d.*,
           case when d.day between coalesce(p_cur_from, '-infinity'::date)
                               and coalesce(p_cur_to, 'infinity'::date)
                then 'cur' else 'prev' end as win
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_topic_id is null or d.prompt_id in (
             select p.id from public.prompts p where p.topic_id = p_topic_id))
      and (p_intents is null or d.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (d.day between coalesce(p_cur_from, '-infinity'::date)
                     and coalesce(p_cur_to, 'infinity'::date)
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
revoke all on function public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) to anon, authenticated, service_role;
comment on function public.insights_platform_compare_daily(p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date, p_models text[], p_region text, p_same_prompts boolean, p_topic_id uuid, p_intents text[]) is
  $c$Insights summary line (VIS-006, 00132): Visibility components per (model, platform) in both comparison windows, over the prompts answered in both when p_same_prompts, from the prompt-grain rollups; p_topic_id keeps a topic's prompts (00164). complete=false until they are backfilled (00130).$c$;

-- insights_aggregates
drop function if exists public.insights_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_aggregates(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prompt_id uuid DEFAULT NULL::uuid, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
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
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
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
$function$;
revoke all on function public.insights_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- competitor_aggregates
drop function if exists public.competitor_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.competitor_aggregates(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prompt_id uuid DEFAULT NULL::uuid, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH filtered AS (
    SELECT pr.prompt_id, pr.visibility_score, pr.mention_count, pr.citation_count,
           pr.model_used, pr.platform, pr.competitor_mentions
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
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  brand_totals AS (
    SELECT
      COUNT(*)                                          AS row_count,
      COALESCE(SUM(visibility_score), 0)                AS sum_visibility,
      COALESCE(SUM(mention_count), 0)::bigint           AS total_mentions,
      COALESCE(SUM(citation_count), 0)::bigint          AS total_citations,
      COUNT(DISTINCT prompt_id)                         AS prompt_count,
      COUNT(DISTINCT prompt_id)
        FILTER (WHERE mention_count > 0 OR citation_count > 0)
                                                        AS visible_prompts
    FROM filtered
  ),
  by_brand_provider AS (
    SELECT
      model_used,
      platform,
      SUM(visibility_score)  AS sum_visibility,
      COUNT(*)               AS row_count,
      COUNT(DISTINCT prompt_id) AS prompt_count,
      COUNT(DISTINCT prompt_id)
        FILTER (WHERE mention_count > 0 OR citation_count > 0)
                             AS visible_prompts
    FROM filtered
    GROUP BY model_used, platform
  ),
  mentions_flat AS (
    SELECT
      f.prompt_id,
      f.model_used,
      f.platform,
      cm.value->>'competitor_id'                       AS competitor_id,
      cm.value->>'name'                                AS competitor_name,
      (cm.value->>'visibility_score')::numeric         AS cm_visibility,
      COALESCE((cm.value->>'mention_count')::int, 0)   AS cm_mention_count,
      COALESCE((cm.value->>'citation_count')::int, 0)  AS cm_citation_count
    FROM filtered f,
         LATERAL jsonb_array_elements(
           COALESCE(f.competitor_mentions, '[]'::jsonb)) cm
    WHERE cm.value ? 'competitor_id'
      AND EXISTS (
        SELECT 1 FROM public.competitors c
        WHERE c.id::text = cm.value->>'competitor_id'
          AND c.brand_id = p_brand_id
      )
  ),
  by_competitor AS (
    SELECT
      competitor_id,
      MAX(competitor_name)                  AS name,
      SUM(cm_visibility)                    AS sum_visibility,
      COUNT(*)                              AS row_count,
      SUM(cm_mention_count)::bigint         AS total_mentions,
      SUM(cm_citation_count)::bigint        AS total_citations,
      COUNT(DISTINCT prompt_id)
        FILTER (WHERE cm_mention_count > 0
                   OR cm_citation_count > 0
                   OR COALESCE(cm_visibility, 0) > 0)
                                            AS visible_prompts
    FROM mentions_flat
    GROUP BY competitor_id
  ),
  by_competitor_provider AS (
    SELECT
      model_used,
      platform,
      competitor_id,
      MAX(competitor_name)   AS competitor_name,
      SUM(cm_visibility)     AS sum_visibility,
      COUNT(*)               AS row_count,
      COUNT(DISTINCT prompt_id)
        FILTER (WHERE cm_mention_count > 0
                   OR cm_citation_count > 0
                   OR COALESCE(cm_visibility, 0) > 0)
                             AS visible_prompts
    FROM mentions_flat
    GROUP BY model_used, platform, competitor_id
  )
  SELECT jsonb_build_object(
    'brand_row_count',       b.row_count,
    'brand_sum_visibility',  b.sum_visibility,
    'brand_total_mentions',  b.total_mentions,
    'brand_total_citations', b.total_citations,
    'brand_prompt_count',    b.prompt_count,
    'brand_visible_prompts', b.visible_prompts,
    'by_competitor', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'competitor_id',    bc.competitor_id,
                'name',             bc.name,
                'sum_visibility',   bc.sum_visibility,
                'row_count',        bc.row_count,
                'total_mentions',   bc.total_mentions,
                'total_citations',  bc.total_citations,
                'visible_prompts',  bc.visible_prompts)
              ORDER BY bc.row_count DESC, bc.competitor_id)
       FROM by_competitor bc),
      '[]'::jsonb),
    'by_brand_provider', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'model_used',       bbp.model_used,
                'platform',         bbp.platform,
                'sum_visibility',   bbp.sum_visibility,
                'row_count',        bbp.row_count,
                'prompt_count',     bbp.prompt_count,
                'visible_prompts',  bbp.visible_prompts)
              ORDER BY bbp.platform NULLS LAST, bbp.model_used NULLS LAST)
       FROM by_brand_provider bbp),
      '[]'::jsonb),
    'by_competitor_provider', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'model_used',       bcp.model_used,
                'platform',         bcp.platform,
                'competitor_id',    bcp.competitor_id,
                'competitor_name',  bcp.competitor_name,
                'sum_visibility',   bcp.sum_visibility,
                'row_count',        bcp.row_count,
                'visible_prompts',  bcp.visible_prompts)
              ORDER BY bcp.platform NULLS LAST, bcp.model_used NULLS LAST, bcp.competitor_id)
       FROM by_competitor_provider bcp),
      '[]'::jsonb)
  )
  FROM brand_totals b;
$function$;
revoke all on function public.competitor_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.competitor_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- share_of_voice_aggregates
drop function if exists public.share_of_voice_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.share_of_voice_aggregates(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prompt_id uuid DEFAULT NULL::uuid, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH filtered AS (
    SELECT
      pr.mention_count,
      pr.model_used,
      pr.platform,
      pr.created_at,
      pr.competitor_mentions,
      COALESCE((
        SELECT SUM((cm.value->>'mention_count')::int)
        FROM jsonb_array_elements(
               COALESCE(pr.competitor_mentions, '[]'::jsonb)) cm
      ), 0)::int AS row_competitor_mentions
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
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  totals AS (
    SELECT
      COALESCE(SUM(mention_count), 0)::bigint            AS total_brand_mentions,
      COALESCE(SUM(row_competitor_mentions), 0)::bigint  AS total_competitor_mentions
    FROM filtered
  ),
  by_platform AS (
    SELECT
      model_used,
      platform,
      COALESCE(SUM(mention_count), 0)::bigint            AS brand_mentions,
      COALESCE(SUM(row_competitor_mentions), 0)::bigint  AS competitor_mentions
    FROM filtered
    GROUP BY model_used, platform
  ),
  by_day AS (
    SELECT
      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')  AS day,
      COALESCE(SUM(mention_count), 0)::bigint               AS brand_mentions,
      COALESCE(SUM(row_competitor_mentions), 0)::bigint     AS competitor_mentions
    FROM filtered
    GROUP BY to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
  )
  SELECT jsonb_build_object(
    'total_brand_mentions',      t.total_brand_mentions,
    'total_competitor_mentions', t.total_competitor_mentions,
    'by_platform', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'model_used',          bp.model_used,
                'platform',            bp.platform,
                'brand_mentions',      bp.brand_mentions,
                'competitor_mentions', bp.competitor_mentions)
              ORDER BY bp.platform NULLS LAST, bp.model_used NULLS LAST)
       FROM by_platform bp),
      '[]'::jsonb),
    'by_day', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'day',                 bd.day,
                'brand_mentions',      bd.brand_mentions,
                'competitor_mentions', bd.competitor_mentions)
              ORDER BY bd.day)
       FROM by_day bd),
      '[]'::jsonb)
  )
  FROM totals t;
$function$;
revoke all on function public.share_of_voice_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.share_of_voice_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- ai_visibility_aggregates
drop function if exists public.ai_visibility_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.ai_visibility_aggregates(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prompt_id uuid DEFAULT NULL::uuid, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH filtered AS (
    SELECT pr.mention_count, pr.citation_count, pr.mention_position, pr.competitor_mentions
    FROM public.prompt_results pr
    WHERE pr.brand_id = p_brand_id
      AND pr.platform <> 'chatgpt-shopping'
      AND (p_platform  IS NULL OR pr.platform    = p_platform)
      AND (p_models    IS NULL OR pr.model_used  = ANY (p_models))
      AND (p_region    IS NULL OR pr.region      = p_region)
      AND (p_date_from IS NULL OR pr.created_at >= p_date_from)
      AND (p_date_to   IS NULL OR pr.created_at <= p_date_to)
      AND (p_prompt_id IS NULL OR pr.prompt_id   = p_prompt_id)
      AND (p_topic_id  IS NULL OR EXISTS (
             SELECT 1 FROM public.prompts p
             WHERE p.id = pr.prompt_id AND p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  brand_agg AS (
    SELECT
      COUNT(*)                                              AS answers,
      COUNT(*) FILTER (WHERE mention_count > 0)             AS mention_answers,
      COUNT(*) FILTER (WHERE citation_count > 0)            AS citation_answers,
      AVG(1.0 / mention_position)
        FILTER (WHERE mention_position IS NOT NULL)         AS position_factor
    FROM filtered
  ),
  comp_agg AS (
    SELECT
      cm.value->>'competitor_id'                            AS competitor_id,
      MAX(cm.value->>'name')                                AS name,
      COUNT(*) FILTER (
        WHERE COALESCE((cm.value->>'mention_count')::int, 0) > 0)
                                                            AS mention_answers,
      COUNT(*) FILTER (
        WHERE COALESCE((cm.value->>'citation_count')::int, 0) > 0)
                                                            AS citation_answers,
      AVG(1.0 / (cm.value->>'mention_position')::numeric)
        FILTER (WHERE (cm.value->>'mention_position') IS NOT NULL)
                                                            AS position_factor
    FROM filtered f,
         LATERAL jsonb_array_elements(
           COALESCE(f.competitor_mentions, '[]'::jsonb)) cm
    WHERE cm.value ? 'competitor_id'
      AND EXISTS (
        SELECT 1 FROM public.competitors c
        WHERE c.id::text = cm.value->>'competitor_id'
          AND c.brand_id = p_brand_id
      )
    GROUP BY cm.value->>'competitor_id'
  )
  SELECT jsonb_build_object(
    'answers',          b.answers,
    'mention_answers',  b.mention_answers,
    'citation_answers', b.citation_answers,
    'position_factor',  b.position_factor,
    'by_competitor', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object(
                'competitor_id',    ca.competitor_id,
                'name',             ca.name,
                'mention_answers',  ca.mention_answers,
                'citation_answers', ca.citation_answers,
                'position_factor',  ca.position_factor)
              ORDER BY ca.mention_answers DESC, ca.competitor_id)
       FROM comp_agg ca),
      '[]'::jsonb)
  )
  FROM brand_agg b;
$function$;
revoke all on function public.ai_visibility_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.ai_visibility_aggregates(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_prompt_id uuid, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- visibility_rate_trend
drop function if exists public.visibility_rate_trend(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.visibility_rate_trend(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH filtered AS (
    SELECT pr.prompt_id, pr.mention_count, pr.citation_count, pr.mention_position,
           pr.competitor_mentions,
           (pr.created_at AT TIME ZONE 'UTC')::date AS day
    FROM public.prompt_results pr
    WHERE pr.brand_id = p_brand_id
      AND pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      AND (p_platform  IS NULL OR pr.platform    = p_platform)
      AND (p_models    IS NULL OR pr.model_used  = ANY (p_models))
      AND (p_region    IS NULL OR pr.region      = p_region)
      AND (p_date_from IS NULL OR pr.created_at >= p_date_from)
      AND (p_date_to   IS NULL OR pr.created_at <= p_date_to)
      AND (p_topic_id  IS NULL OR EXISTS (
             SELECT 1 FROM public.prompts p
             WHERE p.id = pr.prompt_id AND p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  brand_daily AS (
    SELECT day,
           COUNT(DISTINCT prompt_id)                         AS prompt_count,
           COUNT(DISTINCT prompt_id)
             FILTER (WHERE mention_count > 0 OR citation_count > 0)
                                                             AS visible_prompts,
           COUNT(*)                                          AS answers,
           COUNT(*) FILTER (WHERE mention_count > 0)         AS mention_answers,
           COUNT(*) FILTER (WHERE citation_count > 0)        AS citation_answers,
           AVG(1.0 / mention_position)
             FILTER (WHERE mention_position IS NOT NULL)     AS position_factor,
           COUNT(*) FILTER (WHERE mention_position IS NOT NULL)
                                                             AS position_n
    FROM filtered
    GROUP BY day
  ),
  comp_daily AS (
    SELECT f.day,
           cm.value->>'competitor_id' AS competitor_id,
           COUNT(DISTINCT f.prompt_id)
             FILTER (WHERE COALESCE((cm.value->>'mention_count')::int, 0) > 0
                        OR COALESCE((cm.value->>'citation_count')::int, 0) > 0
                        OR COALESCE((cm.value->>'visibility_score')::numeric, 0) > 0)
                                      AS visible_prompts,
           COUNT(*) FILTER (
             WHERE COALESCE((cm.value->>'mention_count')::int, 0) > 0)
                                      AS mention_answers,
           COUNT(*) FILTER (
             WHERE COALESCE((cm.value->>'citation_count')::int, 0) > 0)
                                      AS citation_answers,
           AVG(1.0 / (cm.value->>'mention_position')::numeric)
             FILTER (WHERE (cm.value->>'mention_position') IS NOT NULL)
                                      AS position_factor,
           COUNT(*) FILTER (WHERE (cm.value->>'mention_position') IS NOT NULL)
                                      AS position_n
    FROM filtered f,
         LATERAL jsonb_array_elements(
           COALESCE(f.competitor_mentions, '[]'::jsonb)) cm
    WHERE cm.value ? 'competitor_id'
      AND EXISTS (
        SELECT 1 FROM public.competitors c
        WHERE c.id::text = cm.value->>'competitor_id'
          AND c.brand_id = p_brand_id
      )
    GROUP BY f.day, cm.value->>'competitor_id'
  )
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'day',              bd.day,
      'prompt_count',     bd.prompt_count,
      'visible_prompts',  bd.visible_prompts,
      'answers',          bd.answers,
      'mention_answers',  bd.mention_answers,
      'citation_answers', bd.citation_answers,
      'position_factor',  bd.position_factor,
      'position_n',       bd.position_n,
      'competitors', COALESCE(
        (SELECT jsonb_agg(jsonb_build_object(
                  'competitor_id',    cd.competitor_id,
                  'visible_prompts',  cd.visible_prompts,
                  'mention_answers',  cd.mention_answers,
                  'citation_answers', cd.citation_answers,
                  'position_factor',  cd.position_factor,
                  'position_n',       cd.position_n))
         FROM comp_daily cd WHERE cd.day = bd.day),
        '[]'::jsonb)
    ) ORDER BY bd.day),
    '[]'::jsonb)
  FROM brand_daily bd;
$function$;
revoke all on function public.visibility_rate_trend(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.visibility_rate_trend(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- visible_prompt_stats
drop function if exists public.visible_prompt_stats(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.visible_prompt_stats(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'visible_prompts',
      COUNT(DISTINCT pr.prompt_id)
        FILTER (WHERE pr.mention_count > 0 OR pr.citation_count > 0),
    'visible_results',
      COUNT(*) FILTER (WHERE pr.mention_count > 0 OR pr.citation_count > 0),
    'sum_visibility_visible',
      COALESCE(SUM(pr.visibility_score)
        FILTER (WHERE pr.mention_count > 0 OR pr.citation_count > 0), 0)
  )
  FROM public.prompt_results pr
  WHERE pr.brand_id = p_brand_id
    AND pr.prompt_id IS NOT NULL
    AND pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
    AND (p_platform  IS NULL OR pr.platform    = p_platform)
    AND (p_models    IS NULL OR pr.model_used  = ANY (p_models))
    AND (p_region    IS NULL OR pr.region      = p_region)
    AND (p_date_from IS NULL OR pr.created_at >= p_date_from)
    AND (p_date_to   IS NULL OR pr.created_at <= p_date_to)
    AND (p_topic_id  IS NULL OR EXISTS (
           SELECT 1 FROM public.prompts p
           WHERE p.id = pr.prompt_id AND p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
$function$;
revoke all on function public.visible_prompt_stats(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.visible_prompt_stats(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- tracked_prompt_count
drop function if exists public.tracked_prompt_count(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.tracked_prompt_count(p_brand_id uuid, p_platform text DEFAULT NULL::text, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COUNT(DISTINCT pr.prompt_id)::integer
  FROM public.prompt_results pr
  WHERE pr.brand_id = p_brand_id
    AND pr.prompt_id IS NOT NULL
    AND pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
    AND (p_platform  IS NULL OR pr.platform    = p_platform)
    AND (p_models    IS NULL OR pr.model_used  = ANY (p_models))
    AND (p_region    IS NULL OR pr.region      = p_region)
    AND (p_date_from IS NULL OR pr.created_at >= p_date_from)
    AND (p_date_to   IS NULL OR pr.created_at <= p_date_to)
    AND (p_topic_id  IS NULL OR EXISTS (
           SELECT 1 FROM public.prompts p
           WHERE p.id = pr.prompt_id AND p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
$function$;
revoke all on function public.tracked_prompt_count(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.tracked_prompt_count(p_brand_id uuid, p_platform text, p_models text[], p_region text, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_topic_id uuid, p_intents text[]) to public, anon, authenticated, service_role;

-- insights_platform_compare
drop function if exists public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean);
CREATE OR REPLACE FUNCTION public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cur_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prev_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_prev_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_same_prompts boolean DEFAULT true, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with filtered as (
    select pr.prompt_id, pr.model_used, pr.platform, pr.created_at,
           pr.mention_count, pr.citation_count, pr.mention_position
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_models is null or pr.model_used = any (p_models))
      and (p_region is null or pr.region = p_region)
      and pr.created_at >= coalesce(p_prev_from, p_cur_from, '-infinity'::timestamptz)
      and pr.created_at <= coalesce(p_cur_to, 'infinity'::timestamptz)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = pr.prompt_id and p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  -- Each window selected on its own, inclusive at both ends like the card.
  windowed as (
    select 'cur' as win, f.* from filtered f
    where f.created_at >= coalesce(p_cur_from, '-infinity'::timestamptz)
      and f.created_at <= coalesce(p_cur_to, 'infinity'::timestamptz)
    union all
    select 'prev' as win, f.* from filtered f
    where f.created_at >= p_prev_from and f.created_at <= p_prev_to
  ),
  shared as (
    select prompt_id
    from windowed
    group by prompt_id
    having bool_or(win = 'cur') and bool_or(win = 'prev')
  ),
  scoped as (
    select * from windowed
    where not p_same_prompts or prompt_id in (select prompt_id from shared)
  ),
  platforms as (
    select model_used, platform, win,
           count(*)                                         as answers,
           count(*) filter (where mention_count > 0)        as mention_answers,
           count(*) filter (where citation_count > 0)       as citation_answers,
           sum(1.0 / mention_position) filter (where mention_position is not null)
                                                            as sum_inv_position,
           count(*) filter (where mention_position is not null) as position_count,
           sum(mention_position) filter (where mention_position is not null)
                                                            as sum_position,
           case when win = 'cur' then
             coalesce(array_agg(distinct prompt_id)
                        filter (where mention_count > 0 or citation_count > 0),
                      '{}')
           end                                              as visible_prompt_ids,
           case when win = 'cur' then array_agg(distinct prompt_id) end
                                                            as active_prompt_ids
    from scoped
    group by model_used, platform, win
  )
  select jsonb_build_object(
    'complete', true,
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
revoke all on function public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) to anon, authenticated, service_role;
comment on function public.insights_platform_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) is
  $c$Insights summary line (VIS-006, 00132) for timestamp windows (24h, topic views), from prompt_results. Same output as insights_platform_compare_daily.$c$;

-- insights_same_prompt_compare
drop function if exists public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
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
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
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
$function$;
revoke all on function public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) to authenticated, service_role;
comment on function public.insights_same_prompt_compare(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_intents text[]) is
  $c$Insights "Same prompts" (VIS-002, 00130) for timestamp windows (24h, topic views), from prompt_results. Same output as insights_same_prompt_compare_daily. Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.$c$;

-- insights_change_drivers
drop function if exists public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean);
CREATE OR REPLACE FUNCTION public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_same_prompts boolean DEFAULT true, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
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

  with filtered as (
    select pr.prompt_id, pr.model_used, pr.platform,
           pr.mention_count, pr.citation_count, pr.mention_position,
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
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
  ),
  -- Each window selected on its own, inclusive at both ends like the card,
  -- and folded to one row per prompt, engine and window.
  per_engine as (
    select f.prompt_id, f.model_used, f.platform, w.win,
           count(*)                                      as answers,
           count(*) filter (where f.mention_count > 0)   as mention_answers,
           count(*) filter (where f.citation_count > 0)  as citation_answers,
           sum(1.0 / f.mention_position) filter (where f.mention_position is not null)
                                                         as sum_inv_position,
           count(*) filter (where f.mention_position is not null) as position_count
    from filtered f
    cross join lateral (values ('cur', f.in_cur), ('prev', f.in_prev)) w(win, inside)
    where w.inside
    group by 1, 2, 3, 4
  ),
  presence as (
    select prompt_id,
           bool_or(win = 'cur')  as in_cur,
           bool_or(win = 'prev') as in_prev
    from per_engine
    group by prompt_id
  ),
  scoped as (
    select r.* from per_engine r join presence p using (prompt_id)
    where not p_same_prompts or (p.in_cur and p.in_prev)
  ),
  by_prompt as (
    select prompt_id, win,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by prompt_id, win
  ),
  by_engine as (
    select model_used, platform, win,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by model_used, platform, win
  ),
  added as (
    select p.created_at
    from presence pr
    join public.prompts p on p.id = pr.prompt_id
    where pr.in_cur and not pr.in_prev
  )
  select jsonb_build_object(
    'complete', true,
    'prompts', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'prompt_id',        b.prompt_id,
                'win',              b.win,
                'answers',          b.answers,
                'mention_answers',  b.mention_answers,
                'citation_answers', b.citation_answers,
                'sum_inv_position', b.sum_inv_position,
                'position_count',   b.position_count))
       from by_prompt b),
      '[]'::jsonb),
    'engines', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used',       e.model_used,
                'platform',         e.platform,
                'win',              e.win,
                'answers',          e.answers,
                'mention_answers',  e.mention_answers,
                'citation_answers', e.citation_answers,
                'sum_inv_position', e.sum_inv_position,
                'position_count',   e.position_count))
       from by_engine e),
      '[]'::jsonb),
    'prompt_info', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'id',         p.id,
                'text',       p.text,
                'topic_id',   p.topic_id,
                'topic_name', t.name))
       from public.prompts p
       left join public.topics t on t.id = p.topic_id
       where p.id in (select prompt_id from by_prompt)),
      '[]'::jsonb),
    -- Dates only for prompts created this period: one answered again after
    -- a pause is new to the comparison, not newly added.
    'new_prompts', (select jsonb_build_object(
                      'count',       count(*),
                      'first_added', min(created_at) filter (where created_at >= p_cur_from),
                      'last_added',  max(created_at) filter (where created_at >= p_cur_from))
                    from added)
  )
  into v_result;

  return v_result;
end;
$function$;
revoke all on function public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) to authenticated, service_role;
comment on function public.insights_change_drivers(p_brand_id uuid, p_cur_from timestamp with time zone, p_cur_to timestamp with time zone, p_prev_from timestamp with time zone, p_prev_to timestamp with time zone, p_models text[], p_region text, p_topic_id uuid, p_same_prompts boolean, p_intents text[]) is
  $c$Insights "Why it changed" (VIS-009, 00135) for timestamp windows (24h, topic views), from prompt_results. Same output as insights_change_drivers_daily. Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.$c$;

-- insights_breakdown_groups
drop function if exists public.insights_breakdown_groups(p_brand_id uuid, p_models text[], p_region text, p_topic_id uuid, p_day_from date, p_day_to date, p_date_from timestamp with time zone, p_date_to timestamp with time zone);
CREATE OR REPLACE FUNCTION public.insights_breakdown_groups(p_brand_id uuid, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with groups as (
    select
      pr.prompt_id,
      pr.platform,
      count(*)                                                    as answers,
      count(*) filter (where pr.mention_count > 0)                as mention_answers,
      count(*) filter (where pr.citation_count > 0)               as citation_answers,
      sum(1.0 / pr.mention_position)
        filter (where pr.mention_position is not null)            as sum_inv_position,
      count(*) filter (where pr.mention_position is not null)     as position_count,
      coalesce(sum(pr.mention_count), 0)                          as mentions
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_models is null or pr.model_used = any (p_models))
      and (p_region is null or pr.region = p_region)
      and (p_day_from is null or pr.created_at >= (p_day_from::timestamp at time zone 'utc'))
      and (p_day_to is null or pr.created_at < ((p_day_to + 1)::timestamp at time zone 'utc'))
      and (p_date_from is null or pr.created_at >= p_date_from)
      and (p_date_to is null or pr.created_at <= p_date_to)
      and (p_topic_id is null or exists (
             select 1 from public.prompts p
             where p.id = pr.prompt_id and p.topic_id = p_topic_id))
      and (p_intents is null or pr.prompt_id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
    group by pr.prompt_id, pr.platform
  )
  select jsonb_build_object(
    'groups', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'prompt_id',        g.prompt_id,
                'platform',         g.platform,
                'answers',          g.answers,
                'mention_answers',  g.mention_answers,
                'citation_answers', g.citation_answers,
                'sum_inv_position', g.sum_inv_position,
                'position_count',   g.position_count,
                'mentions',         g.mentions))
       from groups g),
      '[]'::jsonb),
    'prompts', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'id',         p.id,
                'text',       p.text,
                'topic_id',   p.topic_id,
                'topic_name', t.name))
       from public.prompts p
       left join public.topics t on t.id = p.topic_id
       where p.id in (select distinct g.prompt_id from groups g)),
      '[]'::jsonb)
  );
$function$;
revoke all on function public.insights_breakdown_groups(p_brand_id uuid, p_models text[], p_region text, p_topic_id uuid, p_day_from date, p_day_to date, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_breakdown_groups(p_brand_id uuid, p_models text[], p_region text, p_topic_id uuid, p_day_from date, p_day_to date, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_intents text[]) to anon, authenticated, service_role;
comment on function public.insights_breakdown_groups(p_brand_id uuid, p_models text[], p_region text, p_topic_id uuid, p_day_from date, p_day_to date, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_intents text[]) is
  $c$Insights breakdown panel inputs (VIS-001, 00129): Visibility-score components and mention totals per (prompt, platform) for one window, plus the prompts behind them. Whole UTC days or a timestamp range. Security invoker.$c$;

-- insights_trend_markers
drop function if exists public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_topic_id uuid);
CREATE OR REPLACE FUNCTION public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_topic_id uuid DEFAULT NULL::uuid, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'prompts_added', coalesce(
      (select jsonb_agg(jsonb_build_object('day', d.day, 'count', d.n) order by d.day)
       from (
         select (p.created_at at time zone 'utc')::date as day, count(*) as n
         from public.prompts p
         join public.prompt_sets ps on ps.id = p.prompt_set_id
         where ps.brand_id = p_brand_id
           and (p_topic_id is null or p.topic_id = p_topic_id)
      and (p_intents is null or p.id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
           and (p_from is null or p.created_at >= p_from)
           and (p_to is null or p.created_at <= p_to)
         group by 1
       ) d),
      '[]'::jsonb),
    'actions_sent', coalesce(
      (select jsonb_agg(jsonb_build_object('day', d.day, 'action_nos', d.nos) order by d.day)
       from (
         select (a.created_at at time zone 'utc')::date as day,
                array_agg(a.action_no order by a.action_no) as nos
         from public.actions a
         where a.brand_id = p_brand_id
           and (p_from is null or a.created_at >= p_from)
           and (p_to is null or a.created_at <= p_to)
           and exists (
                 select 1 from public.action_events e
                 where e.action_id = a.id
                   and e.event = 'created'
                   and e.actor_id is not null)
         group by 1
       ) d),
      '[]'::jsonb)
  );
$function$;
revoke all on function public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_topic_id uuid, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_topic_id uuid, p_intents text[]) to anon, authenticated, service_role;
comment on function public.insights_trend_markers(p_brand_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_topic_id uuid, p_intents text[]) is
  $c$Insights trend markers (VIS-007, 00136): per UTC day, the prompts created for the brand (optionally in one topic) and the Action Center actions a person sent, between two optional bounds. Security invoker.$c$;

-- brand_data_health
drop function if exists public.brand_data_health(p_brand_id uuid, p_day_from date, p_day_to date, p_region text, p_topic_id uuid, p_platform_models jsonb, p_known_cities text[], p_complete_to date, p_asked_before timestamp with time zone);
CREATE OR REPLACE FUNCTION public.brand_data_health(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_region text DEFAULT NULL::text, p_topic_id uuid DEFAULT NULL::uuid, p_platform_models jsonb DEFAULT NULL::jsonb, p_known_cities text[] DEFAULT NULL::text[], p_complete_to date DEFAULT NULL::date, p_asked_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_intents text[] DEFAULT NULL::text[])
 RETURNS TABLE(platform text, expected bigint, received bigint, last_answer_at timestamp with time zone, prompts bigint, prompt_locations bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with active as (
    select p.id, p.regions, p.platforms,
           (p.created_at at time zone 'utc')::date as added_day
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and p.is_active
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (p_intents is null or p.id = any ((select public.insights_prompt_filter(p_brand_id, null, p_intents))::uuid[]))
      -- A run's window: only the prompts there were when it ended.
      and (p_asked_before is null or p.created_at <= p_asked_before)
  ),
  bounds as (
    -- All time starts on the day the oldest active prompt was added. The
    -- window never runs past today; complete_to is the last finished day:
    -- yesterday, or the caller's (a finished run's last day, which may be today).
    select coalesce(p_day_from, (select min(added_day) from active)) as day_from,
           least(coalesce(p_day_to, today), today) as day_to,
           case when p_complete_to is null
                then least(coalesce(p_day_to, today), today - 1)
                else least(p_complete_to, coalesce(p_day_to, today), today)
           end as complete_to
    from (select (now() at time zone 'utc')::date as today) t
  ),
  listed as (
    -- The countries each provider list names (the worker's supportsCountry).
    select c.model, array_agg(c.country) as countries
    from public.cloro_countries c
    group by c.model
  ),
  cells as (
    -- One per prompt × platform × location, as the worker runs them.
    select a.id as prompt_id, pl.platform, loc.region,
           greatest(a.added_day, b.day_from) as first_day
    from active a
    cross join bounds b
    cross join lateral unnest(a.platforms) as pl(platform)
    cross join lateral (
      select r from unnest(a.regions) as r
      union all
      select null::text where coalesce(cardinality(a.regions), 0) = 0
    ) as loc(region)
    left join listed l on l.model = p_platform_models ->> pl.platform
    where pl.platform <> 'chatgpt-shopping'
      and (loc.region is null or strpos(loc.region, '~') = 0
           or pl.platform in ('google-aio', 'google-aimode'))
      -- A city no list names is asked by no engine.
      and (loc.region is null or strpos(loc.region, '~') = 0
           or p_known_cities is null or upper(loc.region) = any (p_known_cities))
      -- Nor is an engine in a country its list leaves out.
      and (loc.region is null or l.model is null
           or upper(split_part(split_part(loc.region, '~', 1), '-', 1)) = any (l.countries))
      and (p_region is null or loc.region = p_region)
      and a.added_day <= b.day_to
  ),
  answered as (
    -- One per prompt × platform × location × day with an answer.
    select d.prompt_id, d.platform, coalesce(d.region, '') as region, d.day,
           max(d.max_created_at) as last_at
    from public.insights_prompt_daily d
    cross join bounds b
    where d.brand_id = p_brand_id
      and d.day between b.day_from and b.day_to
      and (p_region is null or d.region = p_region)
      and d.answer_count > 0
    group by d.prompt_id, d.platform, coalesce(d.region, ''), d.day
  ),
  hits as (
    select c.platform, h.day, h.last_at
    from cells c
    join answered h
      on h.prompt_id = c.prompt_id
     and h.platform = c.platform
     and h.region = coalesce(c.region, '')
     and h.day >= c.first_day
  ),
  due as (
    -- Whole days due per platform, up to the last finished day.
    select c.platform,
           sum(greatest((select complete_to from bounds) - c.first_day + 1, 0))::bigint as days
    from cells c
    group by c.platform
  ),
  got as (
    select h.platform,
           count(*)::bigint as received,
           count(*) filter (where h.day > (select complete_to from bounds))::bigint as today,
           max(h.last_at) as last_at
    from hits h
    group by h.platform
  )
  select d.platform,
         d.days + coalesce(g.today, 0) as expected,
         coalesce(g.received, 0) as received,
         g.last_at as last_answer_at,
         -- The same on every row: the prompts and prompt × location pairs
         -- the expected cells come from, so 233 prompts and 474 expected read
         -- as 233 prompts in 237 locations over two days.
         (select count(distinct c.prompt_id) from cells c)::bigint as prompts,
         (select count(distinct c.prompt_id::text || '|' || coalesce(c.region, ''))
            from cells c)::bigint as prompt_locations
  from due d
  left join got g on g.platform = d.platform
  order by d.platform;
$function$;
revoke all on function public.brand_data_health(p_brand_id uuid, p_day_from date, p_day_to date, p_region text, p_topic_id uuid, p_platform_models jsonb, p_known_cities text[], p_complete_to date, p_asked_before timestamp with time zone, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.brand_data_health(p_brand_id uuid, p_day_from date, p_day_to date, p_region text, p_topic_id uuid, p_platform_models jsonb, p_known_cities text[], p_complete_to date, p_asked_before timestamp with time zone, p_intents text[]) to authenticated, service_role;
comment on function public.brand_data_health(p_brand_id uuid, p_day_from date, p_day_to date, p_region text, p_topic_id uuid, p_platform_models jsonb, p_known_cities text[], p_complete_to date, p_asked_before timestamp with time zone, p_intents text[]) is
  $c$Data health on Insights (00568, 00573): per platform, the answers the active prompts should have brought in over the window (prompt × platform × location × UTC day on or after the day the prompt was added, less the engine × country pairs and unknown cities the worker skips; days after p_complete_to, by default today, only once answered; with p_asked_before, only prompts there were by then), how many of those cells were answered, the last answer, and the prompts and prompt × location pairs behind them. Security invoker: RLS decides the brand.$c$;

-- insights_topic_competitors_daily
drop function if exists public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text);
CREATE OR REPLACE FUNCTION public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date DEFAULT NULL::date, p_day_to date DEFAULT NULL::date, p_models text[] DEFAULT NULL::text[], p_region text DEFAULT NULL::text, p_intents text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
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
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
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
      and (p_day_from is null or cpd.day >= p_day_from)
      and (p_day_to is null or cpd.day <= p_day_to)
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
revoke all on function public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_intents text[]) from public, anon, authenticated, service_role;
grant execute on function public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_intents text[]) to authenticated, service_role;
comment on function public.insights_topic_competitors_daily(p_brand_id uuid, p_day_from date, p_day_to date, p_models text[], p_region text, p_intents text[]) is
  $c$Insights "Topics vs competitors" (VIS-010, 00137; planned with its arguments, 00152): per active topic, the brand's Visibility components over the topic's prompts and each live competitor's components over the same answers, from the prompt-grain rollups. complete=false until they are backfilled (00130). Security definer, for a person who can access the brand (00434, can_access_brand), and for the service role, whose callers check the brand first; anyone else reads null.$c$;

commit;
