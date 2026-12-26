-- Overview reads its window's rows once instead of about twenty times.
--
-- A new range sent sixteen reads side by side that each added up the same
-- two rollups, insights_prompt_daily and insights_competitor_prompt_daily,
-- over the window, the one before it, or both. On 90 days they took turns on
-- the database for longer than any of them needs alone.
--
-- Two functions now answer fourteen of them: each adds the rows up to one per
-- prompt (or competitor and prompt), engine and window, and folds every
-- answer from those. Each key holds exactly what the function named beside
-- it returns; those functions stay, for a topic, a funnel stage, All time and
-- the pages that read one of them alone. Sorting millions of rows spilled to
-- disk, so grouping hashes instead, for these two functions alone.
--
-- Functions only: no table, index or data is touched.

-- ── The brand's side: coverage, platforms, why it changed ───────────────────

create or replace function public.insights_window_prompts_daily(
  p_brand_id  uuid,
  p_cur_from  date,
  p_cur_to    date,
  p_prev_from date,
  p_prev_to   date,
  p_models    text[] default null,
  p_region    text   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_sort to 'off'
set jit to 'off'
as $function$
declare
  v_result jsonb;
  -- Both windows in one range of days, for the (brand, day) indexes.
  v_from   date := p_prev_from;
  v_to     date := p_cur_to;
  -- The usual case: no day between the two, so the range alone picks the rows.
  v_joined boolean := p_prev_to = p_cur_from - 1;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;
  -- The previous window ends before this one starts, as the page asks for it.
  if p_prev_to >= p_cur_from then
    raise exception 'insights windows overlap' using errcode = '22023';
  end if;

  -- One row per prompt, engine and window: everything below reads these.
  with per_engine as materialized (
    select d.prompt_id, d.model_used, d.platform,
           (d.day >= p_cur_from)    as cur,
           sum(d.answer_count)                        as answers,
           sum(d.mention_answers)                     as mention_answers,
           sum(d.citation_answers)                    as citation_answers,
           sum(d.sum_inv_position)                    as sum_inv_position,
           sum(d.position_count)                      as position_count,
           sum(d.sum_position)                        as sum_position,
           bool_or(d.has_mention or d.has_citation)   as visible,
           bool_or(d.mention_answers is null)         as mentions_stale,
           bool_or(d.negative_count is null)          as sentiment_stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day between v_from and v_to
      and (v_joined or d.day between p_cur_from and p_cur_to or d.day between p_prev_from and p_prev_to)
    group by 1, 2, 3, 4
  ),
  by_prompt as materialized (
    select prompt_id, cur,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count,
           bool_or(visible)      as visible
    from per_engine
    group by prompt_id, cur
  ),
  presence as materialized (
    select prompt_id,
           bool_or(cur)     as in_cur,
           bool_or(not cur) as in_prev
    from by_prompt
    group by prompt_id
  ),
  -- visible_prompt_stats_daily and tracked_prompt_count_daily, per window.
  brand_rows as (
    select (bd.day >= p_cur_from) as cur,
           sum(bd.mentioning_answers)               as mentioning_answers,
           sum(bd.sum_visibility_visible)           as sum_visibility_visible
    from public.insights_brand_daily bd
    where bd.brand_id = p_brand_id
      and (p_models is null or bd.model_used = any (p_models))
      and (p_region is null or bd.region = p_region)
      and bd.day between v_from and v_to
      and (v_joined or bd.day between p_cur_from and p_cur_to or bd.day between p_prev_from and p_prev_to)
    group by 1
  ),
  coverage as (
    select w.cur,
           (select count(*) filter (where p.visible) from by_prompt p where p.cur = w.cur) as visible,
           (select count(*)::integer from by_prompt p where p.cur = w.cur)                 as tracked,
           coalesce(b.mentioning_answers, 0)     as mentioning_answers,
           coalesce(b.sum_visibility_visible, 0) as sum_visibility_visible
    from (values (true), (false)) w(cur)
    left join brand_rows b on b.cur = w.cur
  ),
  -- insights_platform_compare_daily, over every prompt and over the ones
  -- answered in both windows.
  scopes as (
    select false as same_prompts, e.* from per_engine e
    union all
    select true, e.*
    from per_engine e
    join presence p using (prompt_id)
    where p.in_cur and p.in_prev
  ),
  platforms as materialized (
    select same_prompts, model_used, platform, cur,
           sum(answers)          as answers,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count,
           sum(sum_position)     as sum_position,
           case when cur then coalesce(array_agg(prompt_id) filter (where visible), '{}') end
                                 as visible_prompt_ids,
           case when cur then array_agg(prompt_id) end
                                 as active_prompt_ids
    from scopes
    group by same_prompts, model_used, platform, cur
  ),
  platform_reads as (
    select s.same_prompts,
           jsonb_build_object(
             'complete', not exists (select 1 from per_engine where mentions_stale or sentiment_stale),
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
                from platforms p where p.same_prompts = s.same_prompts),
               '[]'::jsonb)) as read
    from (values (true), (false)) s(same_prompts)
  ),
  -- insights_change_drivers_daily, over the prompts answered in both windows.
  driver_prompts as (
    select b.* from by_prompt b join presence p using (prompt_id) where p.in_cur and p.in_prev
  ),
  added as (
    select p.created_at
    from presence pr
    join public.prompts p on p.id = pr.prompt_id
    where pr.in_cur and not pr.in_prev
  )
  select jsonb_build_object(
    'visible', (select jsonb_object_agg(case when c.cur then 'cur' else 'prev' end,
                         jsonb_build_object(
                           'visible_prompts',        c.visible,
                           'visible_results',        c.mentioning_answers,
                           'sum_visibility_visible', c.sum_visibility_visible))
                from coverage c),
    'tracked', (select jsonb_object_agg(case when c.cur then 'cur' else 'prev' end, c.tracked)
                from coverage c),
    'platforms',      (select r.read from platform_reads r where not r.same_prompts),
    'platforms_same', (select r.read from platform_reads r where r.same_prompts),
    'drivers', jsonb_build_object(
      'complete', not exists (select 1 from per_engine where mentions_stale),
      'prompts', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'prompt_id',        b.prompt_id,
                  'win',              case when b.cur then 'cur' else 'prev' end,
                  'answers',          b.answers,
                  'mention_answers',  b.mention_answers,
                  'citation_answers', b.citation_answers,
                  'sum_inv_position', b.sum_inv_position,
                  'position_count',   b.position_count))
         from driver_prompts b),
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
         from platforms e where e.same_prompts),
        '[]'::jsonb),
      'prompt_info', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'id',         p.id,
                  'text',       p.text,
                  'topic_id',   p.topic_id,
                  'topic_name', t.name))
         from presence pr
         join public.prompts p on p.id = pr.prompt_id
         left join public.topics t on t.id = p.topic_id
         where pr.in_cur and pr.in_prev),
        '[]'::jsonb),
      'new_prompts', (select jsonb_build_object(
                        'count',       count(*),
                        'first_added', min(created_at) filter (
                                         where created_at >= (p_cur_from::timestamp at time zone 'utc')),
                        'last_added',  max(created_at) filter (
                                         where created_at >= (p_cur_from::timestamp at time zone 'utc')))
                      from added))
  )
  into v_result;

  return v_result;
end;
$function$;

revoke all on function public.insights_window_prompts_daily(uuid, date, date, date, date, text[], text) from public, anon;
grant execute on function public.insights_window_prompts_daily(uuid, date, date, date, date, text[], text) to authenticated, service_role;
comment on function public.insights_window_prompts_daily(uuid, date, date, date, date, text[], text) is
  $c$Overview's reads over the brand's prompt rows, for a window and the one before it, in one pass (00726): visible (visible_prompt_stats_daily) and tracked (tracked_prompt_count_daily) by window, platforms and platforms_same (insights_platform_compare_daily, every prompt and the ones answered in both windows) and drivers (insights_change_drivers_daily, same prompts). Null for a caller without access to the brand.$c$;

-- ── The competitors' side ──────────────────────────────────────────────────

create or replace function public.insights_window_competitors_daily(
  p_brand_id  uuid,
  p_cur_from  date,
  p_cur_to    date,
  p_prev_from date,
  p_prev_to   date,
  p_models    text[] default null,
  p_region    text   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_sort to 'off'
set jit to 'off'
as $function$
declare
  v_result jsonb;
  -- Both windows in one range of days, for the (brand, day) indexes.
  v_from   date := p_prev_from;
  v_to     date := p_cur_to;
  -- The usual case: no day between the two, so the range alone picks the rows.
  v_joined boolean := p_prev_to = p_cur_from - 1;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;
  -- The previous window ends before this one starts, as the page asks for it.
  if p_prev_to >= p_cur_from then
    raise exception 'insights windows overlap' using errcode = '22023';
  end if;

  with windows(win, cur) as (values ('cur', true), ('prev', false)),
  live as materialized (
    select c.id, c.id::text as competitor_id, c.name
    from public.competitors c
    where c.brand_id = p_brand_id
  ),
  -- One row per prompt, engine and window, and one per competitor beside:
  -- everything below reads these, never the per-day rows again.
  prompt_engine as materialized (
    select d.prompt_id, d.model_used, d.platform,
           (d.day >= p_cur_from)    as cur,
           sum(d.answer_count)                        as answers,
           sum(d.mention_answers)                     as mention_answers,
           sum(d.citation_answers)                    as citation_answers,
           sum(d.sum_inv_position)                    as sum_inv_position,
           sum(d.position_count)                      as position_count,
           sum(d.total_mentions)                      as total_mentions,
           sum(d.total_citations)                     as total_citations,
           sum(d.positive_count)                      as positive_count,
           sum(d.mentioning_answers)                  as mentioning_answers,
           sum(d.negative_count)                      as negative_count,
           sum(d.sum_position)                        as sum_position,
           sum(d.first_place_answers)                 as first_place_answers,
           sum(d.citation_links)                      as citation_links,
           bool_or(d.has_mention or d.has_citation)   as visible,
           bool_or(d.mention_answers is null)         as mentions_stale,
           bool_or(d.negative_count is null)          as sentiment_stale,
           bool_or(d.total_mentions is null)          as totals_stale,
           bool_or(d.citation_links is null)          as rank_stale
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day between v_from and v_to
      and (v_joined or d.day between p_cur_from and p_cur_to or d.day between p_prev_from and p_prev_to)
    group by 1, 2, 3, 4
  ),
  competitor_engine as materialized (
    select cpd.competitor_id, cpd.prompt_id, cpd.model_used, cpd.platform,
           (cpd.day >= p_cur_from) as cur,
           sum(cpd.mention_count)                    as mentions,
           sum(cpd.mention_answers)                  as mention_answers,
           sum(cpd.citation_answers)                 as citation_answers,
           sum(cpd.sum_inv_position)                 as sum_inv_position,
           sum(cpd.position_count)                   as position_count,
           bool_or(cpd.mention_answers is null)      as stale
    from public.insights_competitor_prompt_daily cpd
    where cpd.brand_id = p_brand_id
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
      and cpd.day between v_from and v_to
      and (v_joined or cpd.day between p_cur_from and p_cur_to or cpd.day between p_prev_from and p_prev_to)
    group by 1, 2, 3, 4, 5
  ),
  prompt_sums as materialized (
    select prompt_id, cur,
           sum(answers)             as answers,
           sum(mention_answers)     as mention_answers,
           sum(citation_answers)    as citation_answers,
           sum(sum_inv_position)    as sum_inv_position,
           sum(position_count)      as position_count,
           sum(total_mentions)      as total_mentions,
           sum(total_citations)     as total_citations,
           sum(positive_count)      as positive_count,
           sum(mentioning_answers)  as mentioning_answers,
           sum(negative_count)      as negative_count,
           sum(sum_position)        as sum_position,
           sum(first_place_answers) as first_place_answers,
           sum(citation_links)      as citation_links,
           bool_or(visible)         as visible,
           bool_or(mentions_stale)  as mentions_stale,
           bool_or(sentiment_stale) as sentiment_stale,
           bool_or(totals_stale)    as totals_stale,
           bool_or(rank_stale)      as rank_stale
    from prompt_engine
    group by prompt_id, cur
  ),
  competitor_sums as materialized (
    select competitor_id, prompt_id, cur,
           sum(mentions)         as mentions,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count,
           bool_or(stale)        as stale
    from competitor_engine
    group by competitor_id, prompt_id, cur
  ),
  prompt_info as materialized (
    select p.id as prompt_id, pv.intent, t.id as topic_id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    left join public.prompt_volumes pv on pv.prompt_id = p.id
    left join public.topics t on t.id = p.topic_id and t.is_active
    where ps.brand_id = p_brand_id
  ),

  -- ── competitor_aggregates_daily, per window ─────────────────────────────
  brand_engine as materialized (
    select (d.day >= p_cur_from) as cur, d.model_used, d.platform,
           sum(d.answer_count)    as row_count,
           sum(d.sum_visibility)  as sum_visibility,
           sum(d.total_mentions)  as total_mentions,
           sum(d.total_citations) as total_citations
    from public.insights_brand_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day between v_from and v_to
      and (v_joined or d.day between p_cur_from and p_cur_to or d.day between p_prev_from and p_prev_to)
    group by 1, 2, 3
  ),
  prompt_engine_counts as (
    select cur, model_used, platform,
           count(*)                        as prompt_count,
           count(*) filter (where visible) as visible_prompts
    from prompt_engine
    group by cur, model_used, platform
  ),
  live_engine as materialized (
    select (cd.day >= p_cur_from) as cur,
           cd.competitor_id, c.name, cd.model_used, cd.platform,
           sum(cd.sum_visibility)  as sum_visibility,
           sum(cd.answer_count)    as row_count,
           sum(cd.total_mentions)  as total_mentions,
           sum(cd.total_citations) as total_citations
    from public.insights_competitor_daily cd
    join live c on c.competitor_id = cd.competitor_id
    where cd.brand_id = p_brand_id
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and cd.day between v_from and v_to
      and (v_joined or cd.day between p_cur_from and p_cur_to or cd.day between p_prev_from and p_prev_to)
    group by 1, 2, 3, 4, 5
  ),
  competitor_engine_counts as (
    select cur, competitor_id, model_used, platform, count(*) as visible_prompts
    from competitor_engine
    group by cur, competitor_id, model_used, platform
  ),
  competitor_counts as (
    select cur, competitor_id, count(*) as visible_prompts
    from competitor_sums
    group by cur, competitor_id
  ),
  aggregates as (
    select w.win, jsonb_build_object(
      'brand_row_count',       coalesce(b.row_count, 0),
      'brand_sum_visibility',  coalesce(b.sum_visibility, 0),
      'brand_total_mentions',  coalesce(b.total_mentions, 0),
      'brand_total_citations', coalesce(b.total_citations, 0),
      'brand_prompt_count',    coalesce(p.prompt_count, 0),
      'brand_visible_prompts', coalesce(p.visible_prompts, 0),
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
         from (
           select le.competitor_id, max(le.name) as name,
                  sum(le.sum_visibility) as sum_visibility,
                  sum(le.row_count)      as row_count,
                  coalesce(sum(le.total_mentions), 0)::bigint  as total_mentions,
                  coalesce(sum(le.total_citations), 0)::bigint as total_citations,
                  coalesce(max(v.visible_prompts), 0)          as visible_prompts
           from live_engine le
           left join competitor_counts v on v.cur = le.cur and v.competitor_id = le.competitor_id
           where le.cur = w.cur
           group by le.competitor_id
         ) bc),
        '[]'::jsonb),
      'by_brand_provider', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'model_used',      be.model_used,
                  'platform',        be.platform,
                  'sum_visibility',  be.sum_visibility,
                  'row_count',       be.row_count,
                  'prompt_count',    pc.prompt_count,
                  'visible_prompts', pc.visible_prompts)
                order by be.platform nulls last, be.model_used nulls last)
         from brand_engine be
         join prompt_engine_counts pc
           on pc.cur = be.cur
          and pc.model_used is not distinct from be.model_used
          and pc.platform is not distinct from be.platform
         where be.cur = w.cur),
        '[]'::jsonb),
      'by_competitor_provider', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'model_used',      le.model_used,
                  'platform',        le.platform,
                  'competitor_id',   le.competitor_id,
                  'competitor_name', le.name,
                  'sum_visibility',  le.sum_visibility,
                  'row_count',       le.row_count,
                  'visible_prompts', coalesce(v.visible_prompts, 0))
                order by le.platform nulls last, le.model_used nulls last, le.competitor_id)
         from live_engine le
         left join competitor_engine_counts v
           on v.cur = le.cur
          and v.competitor_id = le.competitor_id
          and v.model_used is not distinct from le.model_used
          and v.platform is not distinct from le.platform
         where le.cur = w.cur),
        '[]'::jsonb)) as read
    from windows w
    left join (
      select cur, sum(row_count) as row_count, sum(sum_visibility) as sum_visibility,
             sum(total_mentions) as total_mentions, sum(total_citations) as total_citations
      from brand_engine group by cur
    ) b on b.cur = w.cur
    left join (
      select cur, count(*) as prompt_count, count(*) filter (where visible) as visible_prompts
      from prompt_sums group by cur
    ) p on p.cur = w.cur
  ),

  -- ── share_of_voice_leads_daily, this window ─────────────────────────────
  ranked as (
    select ep.entity, ep.named,
           max(ep.named) over (partition by ep.prompt_id)      as most,
           count(*) over (partition by ep.prompt_id, ep.named) as level
    from (
      select ''::text as entity, s.prompt_id, s.mention_answers as named
      from prompt_sums s where s.cur
      union all
      select s.competitor_id, s.prompt_id, s.mention_answers
      from competitor_sums s join live l using (competitor_id) where s.cur
    ) ep
    where ep.named > 0
  ),
  leads as materialized (
    select entity, count(*)::integer as prompts
    from ranked
    where named = most and level = 1
    group by entity
  ),

  -- ── insights_topic_competitors_daily, this window ───────────────────────
  topic_brand as materialized (
    select i.topic_id,
           count(*)                as prompts,
           sum(s.answers)          as answers,
           sum(s.mention_answers)  as mention_answers,
           sum(s.citation_answers) as citation_answers,
           sum(s.sum_inv_position) as sum_inv_position,
           sum(s.position_count)   as position_count,
           bool_or(s.mentions_stale) as stale
    from prompt_sums s
    join prompt_info i using (prompt_id)
    where s.cur and i.topic_id is not null
    group by i.topic_id
  ),
  -- Live competitors only, like the leaderboard.
  topic_competitor as materialized (
    select i.topic_id, l.id as competitor_id,
           sum(s.mention_answers)  as mention_answers,
           sum(s.citation_answers) as citation_answers,
           sum(s.sum_inv_position) as sum_inv_position,
           sum(s.position_count)   as position_count,
           bool_or(s.stale)        as stale
    from competitor_sums s
    join prompt_info i using (prompt_id)
    join live l using (competitor_id)
    where s.cur and i.topic_id is not null
    group by i.topic_id, l.id
  ),
  topic_lists as (
    select topic_id,
           jsonb_agg(jsonb_build_object(
             'competitor_id',    competitor_id,
             'mention_answers',  mention_answers,
             'citation_answers', citation_answers,
             'sum_inv_position', sum_inv_position,
             'position_count',   position_count)) as competitors
    from topic_competitor
    group by topic_id
  ),

  -- ── insights_funnel_share_daily, per window ─────────────────────────────
  intent_brand as materialized (
    select s.cur, i.intent,
           count(*)                as prompts,
           sum(s.answers)          as answers,
           sum(s.total_mentions)   as mentions,
           bool_or(s.totals_stale) as stale
    from prompt_sums s
    join prompt_info i using (prompt_id)
    group by s.cur, i.intent
  ),
  intent_lists as (
    select x.cur, x.intent,
           jsonb_agg(jsonb_build_object(
             'competitor_id', x.competitor_id,
             'mentions',      x.mentions)) as competitors
    from (
      select s.cur, i.intent, l.id as competitor_id, sum(s.mentions) as mentions
      from competitor_sums s
      join prompt_info i using (prompt_id)
      join live l using (competitor_id)
      group by s.cur, i.intent, l.id
    ) x
    group by x.cur, x.intent
  ),
  funnel as (
    select w.win, jsonb_build_object(
      'complete', not exists (select 1 from intent_brand b where b.cur = w.cur and b.stale),
      'intents', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'intent',      b.intent,
                  'prompts',     b.prompts,
                  'answers',     b.answers,
                  'mentions',    b.mentions,
                  'competitors', coalesce(cl.competitors, '[]'::jsonb)))
         from intent_brand b
         left join intent_lists cl on cl.cur = b.cur and cl.intent is not distinct from b.intent
         where b.cur = w.cur),
        '[]'::jsonb)) as read
    from windows w
  ),

  -- ── insights_same_prompt_compare_daily ──────────────────────────────────
  presence as materialized (
    select prompt_id,
           bool_or(cur and answers > 0)     as in_cur,
           bool_or(not cur and answers > 0) as in_prev
    from prompt_sums
    group by prompt_id
  ),
  same_brand as (
    select s.cur,
           sum(s.answers)            as answers,
           sum(s.mention_answers)    as mention_answers,
           sum(s.citation_answers)   as citation_answers,
           sum(s.sum_inv_position) / nullif(sum(s.position_count), 0) as position_factor,
           sum(s.total_mentions)     as total_mentions,
           sum(s.total_citations)    as total_citations,
           sum(s.positive_count)     as positive_count,
           sum(s.mentioning_answers) as mentioning_answers,
           sum(s.negative_count)     as negative_count,
           sum(s.sum_position)       as sum_position,
           sum(s.position_count)     as position_count,
           sum(s.first_place_answers) as first_place_answers,
           sum(s.citation_links)     as citation_links,
           count(*) filter (where s.visible) as visible_prompts
    from prompt_sums s
    join presence p using (prompt_id)
    where p.in_cur and p.in_prev
    group by s.cur
  ),
  same_competitor as materialized (
    select s.cur, s.competitor_id,
           sum(s.mention_answers)  as mention_answers,
           sum(s.citation_answers) as citation_answers,
           sum(s.sum_inv_position) / nullif(sum(s.position_count), 0) as position_factor,
           sum(s.mentions)         as mentions,
           bool_or(s.stale)        as stale
    from competitor_sums s
    join presence p using (prompt_id)
    where p.in_cur and p.in_prev
    group by s.cur, s.competitor_id
  ),
  -- Competitors tracked in each window, from the dense day-grain table: one
  -- added during the period then has no previous value.
  same_lists as (
    select t.cur,
           jsonb_agg(jsonb_build_object(
             'competitor_id',    t.competitor_id,
             'name',             t.name,
             'mention_answers',  coalesce(s.mention_answers, 0),
             'citation_answers', coalesce(s.citation_answers, 0),
             'position_factor',  s.position_factor)
           order by coalesce(s.mention_answers, 0) desc, t.competitor_id) as competitors
    from (select distinct cur, competitor_id, name from live_engine) t
    left join same_competitor s on s.cur = t.cur and s.competitor_id = t.competitor_id
    group by t.cur
  )
  select jsonb_build_object(
    'competitors', (select jsonb_object_agg(a.win, a.read) from aggregates a),
    'leads', jsonb_build_object(
      'brand', coalesce((select l.prompts from leads l where l.entity = ''), 0),
      'competitors', coalesce(
        (select jsonb_object_agg(l.entity, l.prompts) from leads l where l.entity <> ''),
        '{}'::jsonb)),
    'topics', jsonb_build_object(
      'complete', not exists (select 1 from topic_brand where stale)
                  and not exists (select 1 from topic_competitor where stale),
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
         from topic_brand b
         join public.topics t on t.id = b.topic_id
         left join topic_lists cl on cl.topic_id = b.topic_id),
        '[]'::jsonb)),
    'funnel', (select jsonb_object_agg(f.win, f.read) from funnel f),
    'same_prompts', jsonb_build_object(
      'complete', not exists (select 1 from prompt_sums where mentions_stale or sentiment_stale)
                  and not exists (select 1 from same_competitor where stale),
      'rank_complete',   not exists (select 1 from prompt_sums where rank_stale),
      'same_prompts',    (select count(*) from presence where in_cur and in_prev),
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
        -- Every competitor's, live or not, as share of voice counts them.
        'competitor_mentions', coalesce(
          (select sum(s.mentions) from same_competitor s where s.cur = w.cur), 0),
        'by_competitor',      coalesce(
          (select l.competitors from same_lists l where l.cur = w.cur), '[]'::jsonb)))
      from windows w
      left join same_brand b on b.cur = w.cur
    )
  )
  into v_result;

  return v_result;
end;
$function$;

revoke all on function public.insights_window_competitors_daily(uuid, date, date, date, date, text[], text) from public, anon;
grant execute on function public.insights_window_competitors_daily(uuid, date, date, date, date, text[], text) to authenticated, service_role;
comment on function public.insights_window_competitors_daily(uuid, date, date, date, date, text[], text) is
  $c$Overview's reads that set the brand beside its competitors, for a window and the one before it, in one pass (00726): competitors (competitor_aggregates_daily) and funnel (insights_funnel_share_daily) by window, leads (share_of_voice_leads_daily) and topics (insights_topic_competitors_daily) for the window, and same_prompts (insights_same_prompt_compare_daily). Null for a caller without access to the brand.$c$;
