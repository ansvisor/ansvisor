-- Prompts > Topics for a brand with 10,000 prompts.
--
-- topics_overview_window (00156, 00536) kept every rollup row of both windows
-- in a working list and read it again for each figure, sorting it by prompt to
-- count the prompts: a list of prompts times platforms times days.
--
-- It now adds the rows up in one pass, to one row per prompt and window and
-- one per topic and day, and takes every figure from those. A competitor's
-- rows are summed per prompt before the topics and names are joined. A window
-- under two days still reads the answers, as before. The arguments, the
-- answer and who may call it are unchanged.
--
-- A function only: no table, index or data changes.

CREATE OR REPLACE FUNCTION public.topics_overview_window(p_brand_id uuid, p_date_from timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(topic_id uuid, answers bigint, mention_answers bigint, citation_answers bigint, pos_sum double precision, pos_n bigint, prev_answers bigint, prev_mention_answers bigint, prev_citation_answers bigint, prev_pos_sum double precision, prev_pos_n bigint, total_mentions bigint, total_citations bigint, comp_mentions bigint, active_prompts bigint, visible_prompts bigint, last_run_at timestamp with time zone, competitors jsonb, daily jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET work_mem TO '64MB'
 SET plan_cache_mode TO 'force_custom_plan'
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  v_to        timestamptz := coalesce(p_date_to, now());
  v_from      timestamptz := least(p_date_from, coalesce(p_date_to, now()));
  -- Whole days the window spans, at least one, with an hour of slack: a
  -- rolling 7 days starts where the browser put it and ends at now(), a
  -- moment later, which must not make it 8 (lib/topic-trend.ts counts alike).
  v_days      integer;
  -- The rollup days of a longer window, and of the window before it.
  v_day_to    date;
  v_day_from  date;
  v_prev_from date;
  -- The brand's summed rollups hold its whole history (00536).
  v_fast      boolean;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return;
  end if;

  v_days := greatest(1, ceil(extract(epoch from (v_to - v_from)) / 86400.0 - 1.0 / 24)::integer);

  if v_days < 2 then
    return query
    with
    topic_prompts as (
      select p.id as prompt_id, p.topic_id
      from public.prompts p
      join public.prompt_sets ps on ps.id = p.prompt_set_id
      where ps.brand_id = p_brand_id
        and p.topic_id is not null
    ),
    -- Both windows' answers from idx_prompt_results_brand_created_metrics
    -- (00232) alone: every column read here is in the index, so the answers'
    -- rows (and their competitor_mentions) stay unread.
    rows as materialized (
      select tp.topic_id,
             pr.prompt_id,
             pr.created_at,
             (pr.created_at >= v_from)                        as in_window,
             coalesce(pr.mention_count, 0)                    as mentions,
             coalesce(pr.citation_count, 0)                   as citations,
             pr.mention_position,
             (coalesce(pr.mention_count, 0) > 0
               or coalesce(pr.citation_count, 0) > 0)         as visible
      from public.prompt_results pr
      join topic_prompts tp on tp.prompt_id = pr.prompt_id
      where pr.brand_id = p_brand_id
        and pr.platform <> 'chatgpt-shopping'
        and pr.created_at >= v_from - (v_to - v_from)
        and pr.created_at <= v_to
    ),
    -- The competitor share is the window's alone, so only the window's
    -- answers are read for their competitor_mentions: half the rows 00156
    -- read, and none of the window before.
    comps as (
      select tp.topic_id,
             cm.value->>'competitor_id'                              as competitor_id,
             min(c.name)                                             as name,
             sum(coalesce((cm.value->>'mention_count')::int, 0))::bigint as mentions
      from public.prompt_results pr
      join topic_prompts tp on tp.prompt_id = pr.prompt_id
      cross join lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
      join public.competitors c on c.id::text = cm.value->>'competitor_id' and c.brand_id = p_brand_id
      where pr.brand_id = p_brand_id
        and pr.platform <> 'chatgpt-shopping'
        and pr.created_at >= v_from
        and pr.created_at <= v_to
      group by tp.topic_id, cm.value->>'competitor_id'
      having sum(coalesce((cm.value->>'mention_count')::int, 0)) > 0
    ),
    comp_totals as (
      select topic_id,
             sum(mentions)::bigint as comp_mentions,
             jsonb_object_agg(competitor_id, jsonb_build_object('name', name, 'sov', mentions))
               as competitors
      from comps
      group by topic_id
    ),
    main as (
      select r.topic_id,
             count(*) filter (where r.in_window)::bigint                          as answers,
             count(*) filter (where r.in_window and r.mentions > 0)::bigint       as mention_answers,
             count(*) filter (where r.in_window and r.citations > 0)::bigint      as citation_answers,
             coalesce(sum(1.0 / r.mention_position)
               filter (where r.in_window and r.mention_position > 0), 0)::double precision
                                                                                   as pos_sum,
             count(*) filter (where r.in_window and r.mention_position > 0)::bigint
                                                                                   as pos_n,
             count(*) filter (where not r.in_window)::bigint                      as prev_answers,
             count(*) filter (where not r.in_window and r.mentions > 0)::bigint   as prev_mention_answers,
             count(*) filter (where not r.in_window and r.citations > 0)::bigint  as prev_citation_answers,
             coalesce(sum(1.0 / r.mention_position)
               filter (where not r.in_window and r.mention_position > 0), 0)::double precision
                                                                                   as prev_pos_sum,
             count(*) filter (where not r.in_window and r.mention_position > 0)::bigint
                                                                                   as prev_pos_n,
             coalesce(sum(r.mentions) filter (where r.in_window), 0)::bigint      as total_mentions,
             coalesce(sum(r.citations) filter (where r.in_window), 0)::bigint     as total_citations,
             count(distinct r.prompt_id) filter (where r.in_window)::bigint       as active_prompts,
             count(distinct r.prompt_id) filter (where r.in_window and r.visible)::bigint
                                                                                   as visible_prompts,
             max(r.created_at) filter (where r.in_window)                         as last_run_at
      from rows r
      group by r.topic_id
    )
    select m.topic_id,
           m.answers, m.mention_answers, m.citation_answers, m.pos_sum, m.pos_n,
           m.prev_answers, m.prev_mention_answers, m.prev_citation_answers, m.prev_pos_sum, m.prev_pos_n,
           m.total_mentions, m.total_citations,
           coalesce(ct.comp_mentions, 0)::bigint,
           m.active_prompts, m.visible_prompts, m.last_run_at,
           coalesce(ct.competitors, '{}'::jsonb),
           '{}'::jsonb
    from main m
    left join comp_totals ct on ct.topic_id = m.topic_id
    where m.answers > 0;
    return;
  end if;

  v_day_to := (v_to at time zone 'UTC')::date;
  v_day_from := v_day_to - (v_days - 1);
  v_prev_from := v_day_from - v_days;
  v_fast := exists (select 1 from public.fast_rollups_ready r where r.brand_id = p_brand_id);

  return query
  with
  topic_prompts as not materialized (
    select p.id as prompt_id, p.topic_id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and p.topic_id is not null
  ),
  prompt_rows as (
    select d.prompt_id, d.day, d.answer_count, d.mention_answers, d.citation_answers,
           d.mentioning_answers, d.total_mentions, d.total_citations,
           d.sum_inv_position, d.position_count, d.max_created_at
    from public.insights_prompt_daily d
    where not v_fast
      and d.brand_id = p_brand_id
      and d.day between v_prev_from and v_day_to
    union all
    -- A ready brand's (fast_rollups_ready): the same columns, every engine
    -- and region already summed per prompt and day (00536).
    select d.prompt_id, d.day, d.answer_count, d.mention_answers, d.citation_answers,
           d.mentioning_answers, d.total_mentions, d.total_citations,
           d.sum_inv_position, d.position_count, d.max_created_at
    from public.topics_prompt_daily d
    where v_fast
      and d.brand_id = p_brand_id
      and d.day between v_prev_from and v_day_to
  ),
  -- One pass over the rows: a row per prompt and window, and one per topic
  -- and day. Everything below reads these few rows, so its cost follows the
  -- prompts, not the prompts times the days.
  rolled as materialized (
    select grouping(r.day) = 0                        as by_day,
           tp.topic_id, r.prompt_id, r.day,
           (r.day >= v_day_from)                      as in_window,
           sum(r.answer_count)::bigint                as answer_count,
           sum(r.mention_answers)::bigint             as mention_answers,
           sum(r.citation_answers)::bigint            as citation_answers,
           sum(r.mentioning_answers)::bigint          as mentioning_answers,
           sum(r.total_mentions)::bigint              as total_mentions,
           sum(r.total_citations)::bigint             as total_citations,
           sum(r.sum_inv_position)                    as sum_inv_position,
           sum(r.position_count)::bigint              as position_count,
           max(r.max_created_at)                      as max_created_at,
           bool_or(r.answer_count > 0)                as answered,
           bool_or(r.mentioning_answers > 0)          as mentioned
    from prompt_rows r
    join topic_prompts tp on tp.prompt_id = r.prompt_id
    group by grouping sets (
      (tp.topic_id, r.prompt_id, (r.day >= v_day_from)),
      (tp.topic_id, r.day)
    )
  ),
  -- Each prompt's competitor mentions over the window, summed before the
  -- topics and names are joined.
  sightings as (
    select x.prompt_id, x.competitor_id, sum(x.mention_count)::bigint as mention_count
    from (
      select cpd.prompt_id, cpd.competitor_id, cpd.mention_count
      from public.insights_competitor_prompt_daily cpd
      where not v_fast
        and cpd.brand_id = p_brand_id
        and cpd.day between v_day_from and v_day_to
      union all
      select cpd.prompt_id, cpd.competitor_id, cpd.mention_count
      from public.topics_competitor_daily cpd
      where v_fast
        and cpd.brand_id = p_brand_id
        and cpd.day between v_day_from and v_day_to
    ) x
    group by x.prompt_id, x.competitor_id
  ),
  comps as (
    select tp.topic_id,
           s.competitor_id,
           min(c.name)                   as name,
           sum(s.mention_count)::bigint  as mentions
    from sightings s
    join topic_prompts tp     on tp.prompt_id = s.prompt_id
    join public.competitors c on c.id::text = s.competitor_id and c.brand_id = p_brand_id
    group by tp.topic_id, s.competitor_id
    having sum(s.mention_count) > 0
  ),
  comp_totals as (
    select topic_id,
           sum(mentions)::bigint as comp_mentions,
           jsonb_object_agg(competitor_id, jsonb_build_object('name', name, 'sov', mentions))
             as competitors
    from comps
    group by topic_id
  ),
  -- A point per UTC day, keyed as the client builds its keys
  -- (Date.toISOString()).
  daily as (
    select topic_id,
           jsonb_object_agg(to_char(day, 'YYYY-MM-DD'),
             jsonb_build_object('visible', mentioning_answers, 'count', answer_count)) as daily
    from rolled
    where by_day and day >= v_day_from
    group by topic_id
  ),
  main as (
    select topic_id,
           coalesce(sum(answer_count) filter (where in_window), 0)::bigint         as answers,
           coalesce(sum(mention_answers) filter (where in_window), 0)::bigint      as mention_answers,
           coalesce(sum(citation_answers) filter (where in_window), 0)::bigint     as citation_answers,
           coalesce(sum(sum_inv_position) filter (where in_window), 0)::double precision
                                                                                   as pos_sum,
           coalesce(sum(position_count) filter (where in_window), 0)::bigint       as pos_n,
           coalesce(sum(answer_count) filter (where not in_window), 0)::bigint     as prev_answers,
           coalesce(sum(mention_answers) filter (where not in_window), 0)::bigint  as prev_mention_answers,
           coalesce(sum(citation_answers) filter (where not in_window), 0)::bigint as prev_citation_answers,
           coalesce(sum(sum_inv_position) filter (where not in_window), 0)::double precision
                                                                                   as prev_pos_sum,
           coalesce(sum(position_count) filter (where not in_window), 0)::bigint   as prev_pos_n,
           coalesce(sum(total_mentions) filter (where in_window), 0)::bigint       as total_mentions,
           coalesce(sum(total_citations) filter (where in_window), 0)::bigint      as total_citations,
           -- A prompt has one row a window here, so a count is a distinct count.
           count(*) filter (where in_window and answered)::bigint                  as active_prompts,
           count(*) filter (where in_window and mentioned)::bigint                 as visible_prompts,
           max(max_created_at) filter (where in_window)                            as last_run_at
    from rolled
    where not by_day
    group by topic_id
  )
  select m.topic_id,
         m.answers, m.mention_answers, m.citation_answers, m.pos_sum, m.pos_n,
         m.prev_answers, m.prev_mention_answers, m.prev_citation_answers, m.prev_pos_sum, m.prev_pos_n,
         m.total_mentions, m.total_citations,
         coalesce(ct.comp_mentions, 0)::bigint,
         m.active_prompts, m.visible_prompts, m.last_run_at,
         coalesce(ct.competitors, '{}'::jsonb),
         coalesce(dl.daily, '{}'::jsonb)
  from main m
  left join comp_totals ct on ct.topic_id = m.topic_id
  left join daily dl       on dl.topic_id = m.topic_id
  where m.answers > 0;
end;
$function$;
