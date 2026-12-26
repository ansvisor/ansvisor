-- Mentions' figures for a brand with 10,000 prompts (Visibility > Mentions).
--
-- mentions_overview (00434) kept every rollup row of both windows in a
-- working list and read that list again for each figure, sorting it by prompt
-- to count the prompts: a list of prompts times platforms times days. With
-- 10,000 prompts on two platforms (92 days of synthetic rollups, a local
-- Postgres 14) it took 1.4 s for 7 days, 11.7 s for 30 and 17.4 s for 90.
--
-- It now adds the rows up in one pass, to one row per prompt, window and
-- platform and one per day, and takes every figure from those: 0.4 s, 1.5 s
-- and 2.3 s. The brand's prompts are looked up in an array rather than joined
-- a row at a time, and the competitors' rows are summed before their names
-- are read. The arguments, the answer and who may call it are unchanged.
--
-- A function only: no table, index or data changes.

create or replace function public.mentions_overview(
  p_brand_id  uuid,
  p_date_from timestamptz,
  p_date_to   timestamptz default null,
  p_platform  text        default null,
  p_region    text        default null,
  p_topic_id  uuid        default null,
  p_search    text        default null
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
  v_to        timestamptz := coalesce(p_date_to, now());
  v_from      timestamptz := least(p_date_from, coalesce(p_date_to, now()));
  v_span      interval;
  -- Whole days the window spans, at least one, with an hour of slack: a
  -- rolling 7 days ends at now(), a moment after the browser started it.
  v_days      integer;
  -- Under two days the answers are read directly.
  v_raw       boolean;
  v_day_to    date;
  v_day_from  date;
  v_prev_from date;
  v_search    text := nullif(btrim(lower(coalesce(p_search, ''))), '');
  -- The brand's prompts (the topic's, the search's), resolved once: the rollups
  -- keep a deleted prompt's days, which no figure counts. An array is looked
  -- up in a hash, cheaper than a join a row.
  v_ids       uuid[];
  v_result    jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  v_span      := v_to - v_from;
  v_days      := greatest(1, ceil(extract(epoch from v_span) / 86400.0 - 1.0 / 24)::integer);
  v_raw       := v_days < 2;
  v_day_to    := (v_to at time zone 'utc')::date;
  v_day_from  := v_day_to - (v_days - 1);
  v_prev_from := v_day_from - v_days;

  v_ids := array(
    select p.id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
      and (v_search is null or position(v_search in lower(p.text)) > 0));

  with
  facts as (
    select (d.day >= v_day_from)            as cur,
           d.day,
           d.prompt_id,
           d.platform,
           d.answer_count                    as answers,
           d.mention_answers                 as mentions,
           d.mention_occurrences             as occurrences,
           d.positive_answers                as positive,
           d.negative_answers                as negative,
           d.position_sum,
           d.position_count                  as position_count,
           d.last_answer_at
    from public.mentions_prompt_daily d
    where not v_raw
      and d.brand_id = p_brand_id
      and d.prompt_id = any (v_ids)
      and d.day between v_prev_from and v_day_to
      and (p_platform is null or d.platform = p_platform)
      and (p_region is null or d.region = p_region)
    union all
    select (pr.created_at >= v_from),
           (pr.created_at at time zone 'utc')::date,
           pr.prompt_id,
           pr.platform,
           1,
           (pr.mention_count > 0)::int,
           coalesce(pr.mention_count, 0),
           (pr.mention_count > 0 and pr.sentiment = 'positive')::int,
           (pr.mention_count > 0 and pr.sentiment = 'negative')::int,
           case when pr.mention_count > 0 then coalesce(pr.mention_position, 0) else 0 end,
           (pr.mention_count > 0 and pr.mention_position is not null)::int,
           pr.created_at
    from public.prompt_results pr
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any (v_ids)
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_from - v_span
      and pr.created_at <= v_to
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
  ),
  -- One pass over the rows: a row per prompt, window and platform, and one per
  -- day of the current window. Everything below reads these few rows, so its
  -- cost follows the prompts, not the prompts times the days.
  rolled as materialized (
    select grouping(day) = 0                 as by_day,
           day, cur, prompt_id, platform,
           sum(answers)::bigint              as answers,
           sum(mentions)::bigint             as mentions,
           sum(occurrences)::bigint          as occurrences,
           sum(positive)::bigint             as positive,
           sum(negative)::bigint             as negative,
           sum(position_sum)::bigint         as position_sum,
           sum(position_count)::bigint       as position_count,
           max(last_answer_at)               as last_answer_at
    from facts
    group by grouping sets ((cur, prompt_id, platform), (cur, day))
  ),
  per_prompt as materialized (
    select prompt_id, cur,
           sum(answers)          as answers,
           sum(mentions)         as mentions,
           sum(occurrences)      as occurrences,
           sum(positive)         as positive,
           sum(negative)         as negative,
           sum(position_sum)     as position_sum,
           sum(position_count)   as position_count,
           max(last_answer_at)   as last_answer_at
    from rolled
    where not by_day
    group by prompt_id, cur
  ),
  -- Prompts answered in both windows: every change is taken on them, as
  -- Insights takes its changes (insights_same_prompt_compare_daily, 00164),
  -- so adding or removing prompts doesn't read as a rise or a fall.
  presence as materialized (
    select prompt_id,
           coalesce(bool_or(cur and answers > 0), false)     as in_cur,
           coalesce(bool_or(not cur and answers > 0), false) as in_prev
    from per_prompt
    group by prompt_id
  ),
  same_totals as (
    select t.cur,
           sum(t.answers)::bigint                      as answers,
           sum(t.mentions)::bigint                     as mentions,
           sum(t.occurrences)::bigint                  as occurrences,
           sum(t.positive)::bigint                     as positive,
           sum(t.negative)::bigint                     as negative,
           count(*)                                    as prompts,
           count(*) filter (where t.mentions > 0)      as prompts_with_mentions
    from per_prompt t
    join presence p using (prompt_id)
    where p.in_cur and p.in_prev
    group by t.cur
  ),
  totals as (
    select cur,
           sum(answers)::bigint                        as answers,
           sum(mentions)::bigint                       as mentions,
           sum(occurrences)::bigint                    as occurrences,
           sum(positive)::bigint                       as positive,
           sum(negative)::bigint                       as negative,
           sum(position_sum)::bigint                   as position_sum,
           sum(position_count)::bigint                 as position_count,
           count(*)                                    as prompts,
           count(*) filter (where mentions > 0)        as prompts_with_mentions,
           max(last_answer_at)                         as last_answer_at
    from per_prompt
    group by cur
  ),
  flagged as (
    select r.*, (p.in_cur and p.in_prev) as shared
    from rolled r
    join presence p using (prompt_id)
    where not r.by_day
  ),
  platforms as (
    select platform,
           coalesce(sum(answers)  filter (where cur), 0)::bigint      as answers,
           coalesce(sum(mentions) filter (where cur), 0)::bigint      as mentions,
           coalesce(sum(occurrences) filter (where cur), 0)::bigint   as occurrences,
           coalesce(sum(positive) filter (where cur), 0)::bigint      as positive,
           coalesce(sum(negative) filter (where cur), 0)::bigint      as negative,
           coalesce(sum(answers)  filter (where not cur), 0)::bigint  as prev_answers,
           coalesce(sum(mentions) filter (where not cur), 0)::bigint  as prev_mentions,
           coalesce(sum(positive) filter (where not cur), 0)::bigint  as prev_positive,
           coalesce(sum(negative) filter (where not cur), 0)::bigint  as prev_negative,
           -- The same on the shared prompts, for the platform's change.
           coalesce(sum(answers)  filter (where cur and shared), 0)::bigint      as same_answers,
           coalesce(sum(mentions) filter (where cur and shared), 0)::bigint      as same_mentions,
           coalesce(sum(positive) filter (where cur and shared), 0)::bigint      as same_positive,
           coalesce(sum(negative) filter (where cur and shared), 0)::bigint      as same_negative,
           coalesce(sum(answers)  filter (where not cur and shared), 0)::bigint  as same_prev_answers,
           coalesce(sum(mentions) filter (where not cur and shared), 0)::bigint  as same_prev_mentions,
           coalesce(sum(positive) filter (where not cur and shared), 0)::bigint  as same_prev_positive,
           coalesce(sum(negative) filter (where not cur and shared), 0)::bigint  as same_prev_negative
    from flagged
    group by platform
  ),
  daily as (
    select day, answers, mentions, occurrences, positive, negative
    from rolled
    where by_day and cur
  ),
  comp_facts as (
    select (c.day >= v_day_from)              as cur,
           c.competitor_id,
           c.mention_answers                    as mentions,
           c.co_mention_answers                 as co_mentions
    from public.mentions_competitor_daily c
    where not v_raw
      and c.brand_id = p_brand_id
      and c.prompt_id = any (v_ids)
      and c.day between v_prev_from and v_day_to
      and (p_platform is null or c.platform = p_platform)
      and (p_region is null or c.region = p_region)
    union all
    select (pr.created_at >= v_from),
           cm.value->>'competitor_id',
           1,
           (pr.mention_count > 0)::int
    from public.prompt_results pr
    cross join lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any (v_ids)
      and pr.platform <> 'chatgpt-shopping'
      and pr.created_at >= v_from - v_span
      and pr.created_at <= v_to
      and (p_platform is null or pr.platform = p_platform)
      and (p_region is null or pr.region = p_region)
      and cm.value ? 'competitor_id'
      and coalesce((cm.value->>'mention_count')::int, 0) > 0
  ),
  -- Summed before the names are joined: one row per competitor and window.
  comp_sums as (
    select competitor_id, cur,
           sum(mentions)::bigint    as mentions,
           sum(co_mentions)::bigint as co_mentions
    from comp_facts
    group by competitor_id, cur
  ),
  competitors as (
    select co.id::text                                                 as competitor_id,
           co.name,
           coalesce(sum(f.mentions)    filter (where f.cur), 0)::bigint     as mentions,
           coalesce(sum(f.co_mentions) filter (where f.cur), 0)::bigint     as co_mentions,
           coalesce(sum(f.mentions)    filter (where not f.cur), 0)::bigint as prev_mentions
    from public.competitors co
    left join comp_sums f on f.competitor_id = co.id::text
    where co.brand_id = p_brand_id
    group by co.id, co.name
  )
  select jsonb_build_object(
    'window', jsonb_build_object(
      'from', v_from, 'to', v_to, 'days', v_days,
      'source', case when v_raw then 'answers' else 'days' end,
      'day_from', v_day_from, 'day_to', v_day_to),
    'current',     (select to_jsonb(t) - 'cur' from totals t where t.cur),
    'previous',    (select to_jsonb(t) - 'cur' from totals t where not t.cur),
    'same',        jsonb_build_object(
                     'prompts',         (select count(*) from presence where in_cur and in_prev),
                     'new_prompts',     (select count(*) from presence where in_cur and not in_prev),
                     'dropped_prompts', (select count(*) from presence where in_prev and not in_cur),
                     'current',  (select to_jsonb(t) - 'cur' from same_totals t where t.cur),
                     'previous', (select to_jsonb(t) - 'cur' from same_totals t where not t.cur)),
    -- In the order of the column the table shows: occurrences, then responses.
    'platforms',   coalesce((select jsonb_agg(to_jsonb(p)
                                              order by p.occurrences desc, p.mentions desc, p.platform)
                             from platforms p), '[]'::jsonb),
    'daily',       coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from daily d),
                            '[]'::jsonb),
    'competitors', coalesce((select jsonb_agg(to_jsonb(c) order by c.mentions desc, c.name)
                             from competitors c), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$function$;
