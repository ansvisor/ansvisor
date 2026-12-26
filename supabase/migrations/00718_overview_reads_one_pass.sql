-- Overview's and Competitors' figures for a brand with 10,000 prompts.
--
-- Each of these reads counts prompts or adds up what was answered over the
-- daily rollups. They sorted every row of the window by prompt to count the
-- prompts, or planned the read without knowing how many prompts it was for,
-- so 90 days of 10,000 prompts on two platforms (1.8 million rows with the
-- window before) took up to 17 s a read, and the Overview sends about
-- seventeen of them together.
--
-- Now each one:
--   * adds its rows up to one per prompt (and engine) first, and counts those;
--   * or, where it answers a figure per day (visibility_rate_trend_daily,
--     insights_kpi_series), goes a day at a time through the (brand, day)
--     index, so a day's prompts are counted in a small hash;
--   * takes the topic's or the stage's prompts as an array resolved once, in
--     plpgsql with a plan made for the call (as insights_change_drivers_daily
--     and others already did), so the planner knows the days and the prompts.
--
-- The arguments, the answers, the access checks (security definer or the
-- caller's own row-level security, each as it was) and the grants are
-- unchanged. Functions only: no table, index or data changes.

begin;

-- ── The prompts the brand appeared in ───────────────────────────────────────

create or replace function public.visible_prompt_stats_daily(
  p_brand_id uuid,
  p_platform text   default null,
  p_models   text[] default null,
  p_region   text   default null,
  p_day_from date   default null,
  p_day_to   date   default null,
  p_topic_id uuid   default null,
  p_intents  text[] default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
declare
  -- The stage's prompts (within the topic, if any), or the topic's; null reads every prompt.
  v_ids  uuid[] := case when p_intents is not null then
                       public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                     when p_topic_id is not null then
                       array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                   end;
  v_from date := coalesce(p_day_from, '-infinity'::date);
  v_to   date := coalesce(p_day_to, 'infinity'::date);
begin
  -- A row per prompt first, so counting the prompts sorts nothing.
  return (
    with per_prompt as (
      select pd.prompt_id,
             bool_or(pd.has_mention or pd.has_citation) as visible,
             sum(pd.mentioning_answers)                 as mentioning_answers,
             sum(pd.sum_visibility_visible)             as sum_visibility_visible
      from public.insights_prompt_daily pd
      where pd.brand_id = p_brand_id
        and (v_ids is null or pd.prompt_id = any (v_ids))
        and (p_platform is null or pd.platform = p_platform)
        and (p_models is null or pd.model_used = any (p_models))
        and (p_region is null or pd.region = p_region)
        and pd.day between v_from and v_to
      group by pd.prompt_id
    ),
    -- Every prompt: the answers' totals come from the brand's own rows.
    brand_rows as (
      select sum(bd.mentioning_answers)     as mentioning_answers,
             sum(bd.sum_visibility_visible) as sum_visibility_visible
      from public.insights_brand_daily bd
      where v_ids is null
        and bd.brand_id = p_brand_id
        and (p_platform is null or bd.platform = p_platform)
        and (p_models is null or bd.model_used = any (p_models))
        and (p_region is null or bd.region = p_region)
        and bd.day between v_from and v_to
    ),
    totals as (
      select count(*) filter (where p.visible)    as visible_prompts,
             sum(p.mentioning_answers)            as mentioning_answers,
             sum(p.sum_visibility_visible)        as sum_visibility_visible
      from per_prompt p
    )
    select jsonb_build_object(
      'visible_prompts', t.visible_prompts,
      'visible_results',
        coalesce(case when v_ids is null then b.mentioning_answers else t.mentioning_answers end, 0),
      'sum_visibility_visible',
        coalesce(case when v_ids is null then b.sum_visibility_visible
                      else t.sum_visibility_visible end, 0)
    )
    from totals t cross join brand_rows b
  );
end;
$function$;

-- ── The prompts answered ────────────────────────────────────────────────────

create or replace function public.tracked_prompt_count_daily(
  p_brand_id uuid,
  p_platform text   default null,
  p_models   text[] default null,
  p_region   text   default null,
  p_day_from date   default null,
  p_day_to   date   default null,
  p_topic_id uuid   default null,
  p_intents  text[] default null
)
returns integer
language plpgsql
stable
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
declare
  v_ids  uuid[] := case when p_intents is not null then
                       public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                     when p_topic_id is not null then
                       array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                   end;
  v_from date := coalesce(p_day_from, '-infinity'::date);
  v_to   date := coalesce(p_day_to, 'infinity'::date);
begin
  return (
    select count(*)::integer
    from (
      select pd.prompt_id
      from public.insights_prompt_daily pd
      where pd.brand_id = p_brand_id
        and (v_ids is null or pd.prompt_id = any (v_ids))
        and (p_platform is null or pd.platform = p_platform)
        and (p_models is null or pd.model_used = any (p_models))
        and (p_region is null or pd.region = p_region)
        and pd.day between v_from and v_to
      group by pd.prompt_id
    ) r
  );
end;
$function$;

-- ── Prompts led ─────────────────────────────────────────────────────────────

create or replace function public.share_of_voice_leads_daily(
  p_brand_id uuid,
  p_models   text[] default null,
  p_region   text   default null,
  p_day_from date   default null,
  p_day_to   date   default null,
  p_topic_id uuid   default null,
  p_intents  text[] default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
declare
  v_ids  uuid[] := case when p_intents is not null then
                       public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                     when p_topic_id is not null then
                       array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                   end;
  v_from date := coalesce(p_day_from, '-infinity'::date);
  v_to   date := coalesce(p_day_to, 'infinity'::date);
begin
  return (
    with
    -- Live competitors only, looked up in an array.
    live as (
      select array_agg(c.id::text) as ids
      from public.competitors c
      where c.brand_id = p_brand_id
    ),
    entity_prompts as (
      -- The brand's answers naming it, per prompt ('' stands for the brand).
      select ''::text as entity, d.prompt_id, sum(d.mention_answers) as named
      from public.insights_prompt_daily d
      where d.brand_id = p_brand_id
        and (v_ids is null or d.prompt_id = any (v_ids))
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day between v_from and v_to
      group by d.prompt_id
      union all
      -- Summed first, then only the live competitors kept.
      select s.competitor_id, s.prompt_id, s.named
      from (
        select cpd.competitor_id, cpd.prompt_id, sum(cpd.mention_answers) as named
        from public.insights_competitor_prompt_daily cpd
        where cpd.brand_id = p_brand_id
          and (v_ids is null or cpd.prompt_id = any (v_ids))
          and (p_models is null or cpd.model_used = any (p_models))
          and (p_region is null or cpd.region = p_region)
          and cpd.day between v_from and v_to
        group by cpd.competitor_id, cpd.prompt_id
      ) s
      where s.competitor_id = any ((select l.ids from live l)::text[])
    ),
    ranked as (
      select ep.entity, ep.named,
             max(ep.named) over (partition by ep.prompt_id)          as most,
             count(*) over (partition by ep.prompt_id, ep.named)     as level
      from entity_prompts ep
      where ep.named > 0
    ),
    leads as (
      select r.entity, count(*)::integer as prompts
      from ranked r
      where r.named = r.most and r.level = 1
      group by r.entity
    )
    select jsonb_build_object(
      'brand', coalesce((select l.prompts from leads l where l.entity = ''), 0),
      'competitors', coalesce((
        select jsonb_object_agg(l.entity, l.prompts)
        from leads l
        where l.entity <> ''
      ), '{}'::jsonb)
    )
  );
end;
$function$;

-- ── Each platform in both windows ───────────────────────────────────────────

create or replace function public.insights_platform_compare_daily(
  p_brand_id     uuid,
  p_cur_from     date    default null,
  p_cur_to       date    default null,
  p_prev_from    date    default null,
  p_prev_to      date    default null,
  p_models       text[]  default null,
  p_region       text    default null,
  p_same_prompts boolean default true,
  p_topic_id     uuid    default null,
  p_intents      text[]  default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
declare
  -- The topic's prompts and the stage's; null reads every prompt.
  v_topic uuid[] := case when p_topic_id is not null then
                        array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                    end;
  v_stage uuid[] := case when p_intents is not null then
                        public.insights_prompt_filter(p_brand_id, null, p_intents)
                    end;
  v_from  date := coalesce(p_cur_from, '-infinity'::date);
  v_to    date := coalesce(p_cur_to, 'infinity'::date);
begin
  return (
    -- One row per prompt, engine and window: nothing below reads the per-day rows.
    with per_engine as materialized (
      select d.prompt_id, d.model_used, d.platform,
             (d.day between v_from and v_to)            as cur,
             sum(d.answer_count)                        as answers,
             sum(d.mention_answers)                     as mention_answers,
             sum(d.citation_answers)                    as citation_answers,
             sum(d.sum_inv_position)                    as sum_inv_position,
             sum(d.position_count)                      as position_count,
             sum(d.sum_position)                        as sum_position,
             bool_or(d.has_mention or d.has_citation)   as visible,
             bool_or(d.mention_answers is null or d.negative_count is null) as stale
      from public.insights_prompt_daily d
      where d.brand_id = p_brand_id
        and (v_topic is null or d.prompt_id = any (v_topic))
        and (v_stage is null or d.prompt_id = any (v_stage))
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and (d.day between v_from and v_to or d.day between p_prev_from and p_prev_to)
      group by 1, 2, 3, 4
    ),
    shared as (
      select prompt_id
      from per_engine
      where p_same_prompts
      group by prompt_id
      having bool_or(cur) and bool_or(not cur)
    ),
    scoped as (
      select * from per_engine where not p_same_prompts
      union all
      select e.* from per_engine e join shared s using (prompt_id) where p_same_prompts
    ),
    platforms as (
      select model_used, platform, cur,
             sum(answers)          as answers,
             sum(mention_answers)  as mention_answers,
             sum(citation_answers) as citation_answers,
             sum(sum_inv_position) as sum_inv_position,
             sum(position_count)   as position_count,
             sum(sum_position)     as sum_position,
             case when cur then
               coalesce(array_agg(prompt_id) filter (where visible), '{}')
             end                   as visible_prompt_ids,
             case when cur then array_agg(prompt_id) end
                                   as active_prompt_ids
      from scoped
      group by model_used, platform, cur
    )
    select jsonb_build_object(
      'complete', not exists (select 1 from per_engine where stale),
      'platforms', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'model_used',         p.model_used,
                  'platform',           p.platform,
                  'win',                case when p.cur then 'cur' else 'prev' end,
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
    )
  );
end;
$function$;

-- ── The change on the prompts of both windows ─────────────────────────────────

create or replace function public.insights_same_prompt_compare_daily(
  p_brand_id uuid,
  p_cur_from date,
  p_cur_to date,
  p_prev_from date,
  p_prev_to date,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
declare
  v_result jsonb;
  -- The brand's figures by window, and the prompts answered in both.
  v_brand  jsonb;
  v_same   uuid[];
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
           (d.day between p_cur_from and p_cur_to) as cur,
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
           bool_or(cur and answers > 0)     as in_cur,
           bool_or(not cur and answers > 0) as in_prev
    from per_prompt
    group by prompt_id
  ),
  same_prompts as (
    select prompt_id from presence where in_cur and in_prev
  ),
  brand_agg as (
    select case when p.cur then 'cur' else 'prev' end as win,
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
    group by p.cur
  )
  select jsonb_build_object(
           'complete',        not exists (select 1 from per_prompt where stale),
           'rank_complete',   not exists (select 1 from per_prompt where rank_stale),
           'new_prompts',     (select count(*) from presence where in_cur and not in_prev),
           'dropped_prompts', (select count(*) from presence where in_prev and not in_cur),
           'windows',         (select jsonb_object_agg(b.win, to_jsonb(b) - 'win') from brand_agg b)),
         array(select prompt_id from same_prompts)
  into v_brand, v_same;

  -- The competitors on those prompts, given as an array: the planner sees how
  -- many there are and reads the window's rows once, rather than looking each
  -- prompt's rows up.
  with comp_sums as (
    select (cd.day between p_cur_from and p_cur_to) as cur,
           cd.competitor_id,
           sum(cd.mention_answers)  as mention_answers,
           sum(cd.citation_answers) as citation_answers,
           sum(cd.sum_inv_position) / nullif(sum(cd.position_count), 0) as position_factor,
           sum(cd.mention_count)    as mentions,
           bool_or(cd.mention_answers is null) as stale
    from public.insights_competitor_prompt_daily cd
    where cd.brand_id = p_brand_id
      and cd.prompt_id = any (v_same)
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
      on cs.cur = (t.win = 'cur') and cs.competitor_id = t.competitor_id
  ),
  -- Every competitor's mentions on the shared prompts, for share of voice
  -- (which counts all competitors, as share_of_voice_aggregates does).
  comp_mentions as (
    select case when cur then 'cur' else 'prev' end as win, sum(mentions) as mentions
    from comp_sums
    group by cur
  ),
  windows(win) as (values ('cur'), ('prev'))
  select jsonb_build_object(
    'complete', (v_brand->>'complete')::boolean
                and not exists (select 1 from comp_sums where stale),
    -- 00587: Named first and Citation share have their own, so the other
    -- changes don't wait for this backfill.
    'rank_complete', (v_brand->>'rank_complete')::boolean,
    'same_prompts',    cardinality(v_same),
    'new_prompts',     v_brand->'new_prompts',
    'dropped_prompts', v_brand->'dropped_prompts'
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
    left join lateral jsonb_to_record(coalesce(v_brand->'windows'->w.win, '{}'::jsonb)) as b(
      answers numeric, mention_answers numeric, citation_answers numeric, position_factor numeric,
      total_mentions numeric, total_citations numeric, positive_count numeric,
      mentioning_answers numeric, negative_count numeric, sum_position numeric,
      position_count numeric, first_place_answers numeric, citation_links numeric,
      visible_prompts bigint) on true
  )
  into v_result;

  return v_result;
end;
$function$;

-- ── Why it changed ────────────────────────────────────────────────────────────

create or replace function public.insights_change_drivers_daily(
  p_brand_id uuid,
  p_cur_from date,
  p_cur_to date,
  p_prev_from date,
  p_prev_to date,
  p_models text[] default null,
  p_region text default null,
  p_same_prompts boolean default true,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $function$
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
           (d.day between p_cur_from and p_cur_to) as cur,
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
           bool_or(cur)     as in_cur,
           bool_or(not cur) as in_prev
    from per_engine
    group by prompt_id
  ),
  scoped as (
    select r.* from per_engine r join presence p using (prompt_id)
    where not p_same_prompts or (p.in_cur and p.in_prev)
  ),
  by_prompt as (
    select prompt_id, cur,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by prompt_id, cur
  ),
  by_engine as (
    select model_used, platform, cur,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count
    from scoped
    group by model_used, platform, cur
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
                'win',              case when b.cur then 'cur' else 'prev' end,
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
                'win',              case when e.cur then 'cur' else 'prev' end,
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

-- ── Topics vs competitors ─────────────────────────────────────────────────────

create or replace function public.insights_topic_competitors_daily(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_region text default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set jit to 'off'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $function$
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
  -- A row per prompt first: counting a topic's prompts sorts nothing.
  brand_prompts as (
    select d.prompt_id,
           sum(d.answer_count)     as answers,
           sum(d.mention_answers)  as mention_answers,
           sum(d.citation_answers) as citation_answers,
           sum(d.sum_inv_position) as sum_inv_position,
           sum(d.position_count)   as position_count,
           bool_or(d.mention_answers is null) as stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
    group by d.prompt_id
  ),
  brand as materialized (
    select tp.topic_id,
           count(*)                as prompts,
           sum(bp.answers)         as answers,
           sum(bp.mention_answers)  as mention_answers,
           sum(bp.citation_answers) as citation_answers,
           sum(bp.sum_inv_position) as sum_inv_position,
           sum(bp.position_count)   as position_count,
           bool_or(bp.stale)        as stale
    from brand_prompts bp
    join topic_prompts tp on tp.prompt_id = bp.prompt_id
    group by tp.topic_id
  ),
  competitor_prompts as (
    select cpd.competitor_id, cpd.prompt_id,
           sum(cpd.mention_answers)  as mention_answers,
           sum(cpd.citation_answers) as citation_answers,
           sum(cpd.sum_inv_position) as sum_inv_position,
           sum(cpd.position_count)   as position_count,
           bool_or(cpd.mention_answers is null) as stale
    from public.insights_competitor_prompt_daily cpd
    where cpd.brand_id = p_brand_id
      and cpd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and cpd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
    group by cpd.competitor_id, cpd.prompt_id
  ),
  competitor as materialized (
    select tp.topic_id, c.id as competitor_id,
           sum(cp.mention_answers)  as mention_answers,
           sum(cp.citation_answers) as citation_answers,
           sum(cp.sum_inv_position) as sum_inv_position,
           sum(cp.position_count)   as position_count,
           bool_or(cp.stale)        as stale
    from competitor_prompts cp
    join topic_prompts tp on tp.prompt_id = cp.prompt_id
    -- Live competitors only, like the leaderboard.
    join public.competitors c on c.id::text = cp.competitor_id and c.brand_id = p_brand_id
    group by tp.topic_id, c.id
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
    'complete', not exists (select 1 from brand where stale)
                and not exists (select 1 from competitor where stale),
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

-- ── Share of funnel ───────────────────────────────────────────────────────────

create or replace function public.insights_funnel_share_daily(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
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
set jit to 'off'
as $function$
declare
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with brand_prompts as (
    select p.id as prompt_id, pv.intent
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    left join public.prompt_volumes pv on pv.prompt_id = p.id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  -- A row per prompt first: counting a stage's prompts sorts nothing.
  prompt_sums as (
    select d.prompt_id,
           sum(d.answer_count)               as answers,
           sum(d.total_mentions)             as mentions,
           bool_or(d.total_mentions is null) as stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
    group by d.prompt_id
  ),
  brand as materialized (
    select bp.intent,
           count(*)          as prompts,
           sum(s.answers)    as answers,
           sum(s.mentions)   as mentions,
           bool_or(s.stale)  as stale
    from prompt_sums s
    join brand_prompts bp on bp.prompt_id = s.prompt_id
    group by bp.intent
  ),
  competitor_prompts as (
    select cpd.competitor_id, cpd.prompt_id, sum(cpd.mention_count) as mentions
    from public.insights_competitor_prompt_daily cpd
    where cpd.brand_id = p_brand_id
      and (p_day_from is null or cpd.day >= p_day_from)
      and (p_day_to is null or cpd.day <= p_day_to)
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
    group by cpd.competitor_id, cpd.prompt_id
  ),
  competitor as (
    select bp.intent, c.id as competitor_id, sum(cp.mentions) as mentions
    from competitor_prompts cp
    join brand_prompts bp on bp.prompt_id = cp.prompt_id
    -- Live competitors only, like the leaderboard.
    join public.competitors c on c.id::text = cp.competitor_id and c.brand_id = p_brand_id
    group by bp.intent, c.id
  ),
  -- Each intent's competitors, folded once and joined to its row below.
  competitor_lists as (
    select intent,
           jsonb_agg(jsonb_build_object(
             'competitor_id', competitor_id,
             'mentions',      mentions)) as competitors
    from competitor
    group by intent
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from brand where stale),
    'intents', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'intent',      b.intent,
                'prompts',     b.prompts,
                'answers',     b.answers,
                'mentions',    b.mentions,
                'competitors', coalesce(cl.competitors, '[]'::jsonb)))
       from brand b
       left join competitor_lists cl on cl.intent is not distinct from b.intent),
      '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$function$;

-- ── You and your competitors ──────────────────────────────────────────────────

create or replace function public.competitor_aggregates_daily(
  p_brand_id uuid,
  p_platform text default null,
  p_models text[] default null,
  p_region text default null,
  p_day_from date default null,
  p_day_to date default null,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set jit to 'off'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $function$
declare
  -- The stage's prompts (within the topic, if any), or the topic's; null reads every prompt.
  v_ids uuid[] := case when p_intents is not null then
                      public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                    when p_topic_id is not null then
                      array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                  end;
begin
  return (
    with brand_days as (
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
      from public.insights_prompt_daily d
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (v_ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ),
    -- One row per engine and prompt: the prompts are counted without sorting the days.
    prompt_days as materialized (
      select r.model_used, r.platform, r.prompt_id,
             bool_or(r.has_mention or r.has_citation) as visible
      from (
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
      from public.insights_prompt_daily d
      where (p_topic_id is not null or p_intents is not null)
        and d.brand_id = p_brand_id
        and d.prompt_id = any (v_ids)
        and (p_platform is null or d.platform = p_platform)
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
      ) r
      group by r.model_used, r.platform, r.prompt_id
    ),
    -- The topic's sightings, one row per (competitor, engine, prompt, day).
    topic_sightings as (
      select cpd.competitor_id, cpd.model_used, cpd.platform, cpd.prompt_id,
             cpd.sum_visibility, cpd.mention_count, cpd.total_citations
      from public.insights_competitor_prompt_daily cpd
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (v_ids)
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
    comp_sightings as materialized (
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
          where visible)                       as visible_prompts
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
               count(*) as prompt_count,
               count(*) filter (where visible) as visible_prompts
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

-- ── The Visibility trend ──────────────────────────────────────────────────────

create or replace function public.visibility_rate_trend_daily(
  p_brand_id uuid,
  p_platform text default null,
  p_models text[] default null,
  p_region text default null,
  p_day_from date default null,
  p_day_to date default null,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set jit to 'off'
set plan_cache_mode to 'force_custom_plan'
set work_mem to '64MB'
as $function$
declare
  -- The stage's prompts (within the topic, if any), or the topic's; null reads every prompt.
  v_ids uuid[] := case when p_intents is not null then
                      public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                    when p_topic_id is not null then
                      array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                  end;
begin
  return (
  with brand_rows as (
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
    from public.insights_prompt_daily d
    where (p_topic_id is not null or p_intents is not null)
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and (p_platform is null or d.platform = p_platform)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
  ),
  brand_daily as materialized (
    select day,
           sum(answer_count)     as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) / nullif(sum(position_count), 0) as position_factor,
           sum(position_count)   as position_n
    from brand_rows
    group by day
  ),
  -- A day at a time, through the (brand, day) index: each day's prompts are
  -- counted in a small hash instead of sorting the whole window by prompt.
  prompt_daily as materialized (
    select bd.day, x.prompt_count, x.visible_prompts
    from brand_daily bd
    cross join lateral (
      select count(*)                           as prompt_count,
             count(*) filter (where r.visible)  as visible_prompts
      from (
        select d.prompt_id, bool_or(d.has_mention or d.has_citation) as visible
        from public.insights_prompt_daily d
        where d.brand_id = p_brand_id
          and d.day = bd.day
          and (v_ids is null or d.prompt_id = any (v_ids))
          and (p_platform is null or d.platform = p_platform)
          and (p_models is null or d.model_used = any (p_models))
          and (p_region is null or d.region = p_region)
        group by d.prompt_id
      ) r
    ) x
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
      from public.insights_competitor_prompt_daily cpd
      where (p_topic_id is not null or p_intents is not null)
        and cpd.brand_id = p_brand_id
        and cpd.prompt_id = any (v_ids)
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
    select bd.day, x.competitor_id, x.visible_prompts
    from brand_daily bd
    cross join lateral (
      select r.competitor_id, count(*) as visible_prompts
      from (
        select cpd.competitor_id, cpd.prompt_id
        from public.insights_competitor_prompt_daily cpd
        where cpd.brand_id = p_brand_id
          and cpd.day = bd.day
          and (v_ids is null or cpd.prompt_id = any (v_ids))
          and (p_platform is null or cpd.platform = p_platform)
          and (p_models is null or cpd.model_used = any (p_models))
          and (p_region is null or cpd.region = p_region)
        group by cpd.competitor_id, cpd.prompt_id
      ) r
      group by r.competitor_id
    ) x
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
  left join prompt_daily pd on pd.day = bd.day
  );
end;
$function$;

-- ── The KPI cards' days ───────────────────────────────────────────────────────

create or replace function public.insights_kpi_series(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
set jit to 'off'
set plan_cache_mode to 'force_custom_plan'
set work_mem to '64MB'
as $function$
declare
  -- The stage's prompts (within the topic, if any), or the topic's; null reads every prompt.
  v_ids uuid[] := case when p_intents is not null then
                      public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
                    when p_topic_id is not null then
                      array(select p.id from public.prompts p where p.topic_id = p_topic_id)
                  end;
begin
  return (
  with
  -- The days with answers, from the brand's own rows.
  brand_days as (
    select d.day
    from public.insights_brand_daily d
    where d.brand_id = p_brand_id
      and d.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
      and d.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    group by d.day
  ),
  -- A day at a time, through the (brand, day) index: each day's prompts are
  -- summed in a small hash instead of sorting the whole window by prompt.
  days as materialized (
    select bd.day, x.*
    from brand_days bd
    cross join lateral (
      select sum(r.answers) as answers,
             sum(r.citation_answers) as citation_answers,
             sum(r.total_mentions) as total_mentions,
             sum(r.total_citations) as total_citations,
             sum(r.positive_count) as positive_count,
             sum(r.negative_count) as negative_count,
             sum(r.mentioning_answers) as mentioning_answers,
             sum(r.mention_answers) as mention_answers,
             sum(r.sum_position) as sum_position,
             sum(r.position_count) as position_count,
             sum(r.first_place_answers) as first_place_answers,
             sum(r.citation_links) as citation_links,
             count(*) filter (where r.visible) as visible_prompts,
             count(*)                          as active_prompts,
             bool_or(r.stale)                  as stale,
             bool_or(r.rank_stale)             as rank_stale
      from (
        select d.prompt_id,
               sum(d.answer_count) as answers,
               sum(d.citation_answers) as citation_answers,
               sum(d.total_mentions) as total_mentions,
               sum(d.total_citations) as total_citations,
               sum(d.positive_count) as positive_count,
               sum(d.negative_count) as negative_count,
               sum(d.mentioning_answers) as mentioning_answers,
               sum(d.mention_answers) as mention_answers,
               sum(d.sum_position) as sum_position,
               sum(d.position_count) as position_count,
               sum(d.first_place_answers) as first_place_answers,
               sum(d.citation_links) as citation_links,
               bool_or(d.has_mention or d.has_citation) as visible,
               bool_or(d.mention_answers is null or d.negative_count is null) as stale,
               bool_or(d.citation_links is null) as rank_stale
        from public.insights_prompt_daily d
        where d.brand_id = p_brand_id
          and d.day = bd.day
          and (v_ids is null or d.prompt_id = any (v_ids))
          and (p_models is null or d.model_used = any (p_models))
          and (p_region is null or d.region = p_region)
        group by d.prompt_id
      ) r
    ) x
    where x.active_prompts > 0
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
      from public.insights_competitor_prompt_daily cd
      where (p_topic_id is not null or p_intents is not null)
        and cd.brand_id = p_brand_id
        and cd.prompt_id = any (v_ids)
        and (p_models is null or cd.model_used = any (p_models))
        and (p_region is null or cd.region = p_region)
        and cd.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)
        and cd.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)
    ) r
    group by r.day
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from days where stale),
    -- 00587: false while a row read predates first_place_answers / citation_links.
    'rank_complete', not exists (select 1 from days where rank_stale),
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
  )
  );
end;
$function$;

commit;
