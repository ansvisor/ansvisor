-- Overview's competitors read, one window at a time.
--
-- insights_window_competitors_daily (00726) adds up the competitors' rows of
-- the window and the one before it in one pass. That pass is now the read the
-- page waits for, and most of its time goes to grouping the rows, which a
-- single connection does one row after another.
--
-- insights_window_competitors_side_daily answers one window. The page asks for
-- both at once, so each groups half the rows. Only the same-prompt comparison
-- looks across: each side says which of its prompts the other window answered
-- too, from one index probe a prompt, and the page puts the halves together
-- (web/src/lib/insights-window-reads.ts). The figures are the same.
--
-- 00726's function stays: the page falls back to it until this one is there.
-- Function only: no table, index or data is touched.

create or replace function public.insights_window_competitors_side_daily(
  p_brand_id   uuid,
  p_day_from   date,
  p_day_to     date,
  p_other_from date,
  p_other_to   date,
  p_models     text[]  default null,
  p_region     text    default null,
  p_current    boolean default true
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
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with live as materialized (
    select c.id, c.id::text as competitor_id, c.name
    from public.competitors c
    where c.brand_id = p_brand_id
  ),
  -- One row per prompt and engine, and one per competitor beside:
  -- everything below reads these, never the per-day rows again.
  prompt_engine as materialized (
    select d.prompt_id, d.model_used, d.platform,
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
      and d.day between p_day_from and p_day_to
    group by 1, 2, 3
  ),
  competitor_engine as materialized (
    select cpd.competitor_id, cpd.prompt_id, cpd.model_used, cpd.platform,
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
      and cpd.day between p_day_from and p_day_to
    group by 1, 2, 3, 4
  ),
  prompt_sums as materialized (
    select prompt_id,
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
    group by prompt_id
  ),
  competitor_sums as materialized (
    select competitor_id, prompt_id,
           sum(mentions)         as mentions,
           sum(mention_answers)  as mention_answers,
           sum(citation_answers) as citation_answers,
           sum(sum_inv_position) as sum_inv_position,
           sum(position_count)   as position_count,
           bool_or(stale)        as stale
    from competitor_engine
    group by competitor_id, prompt_id
  ),
  prompt_info as materialized (
    select p.id as prompt_id, pv.intent, t.id as topic_id
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    left join public.prompt_volumes pv on pv.prompt_id = p.id
    left join public.topics t on t.id = p.topic_id and t.is_active
    where ps.brand_id = p_brand_id
  ),

  -- ── competitor_aggregates_daily ────────────────────────────────────────
  brand_engine as materialized (
    select d.model_used, d.platform,
           sum(d.answer_count)    as row_count,
           sum(d.sum_visibility)  as sum_visibility,
           sum(d.total_mentions)  as total_mentions,
           sum(d.total_citations) as total_citations
    from public.insights_brand_daily d
    where d.brand_id = p_brand_id
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.day between p_day_from and p_day_to
    group by 1, 2
  ),
  prompt_engine_counts as (
    select model_used, platform,
           count(*)                        as prompt_count,
           count(*) filter (where visible) as visible_prompts
    from prompt_engine
    group by model_used, platform
  ),
  live_engine as materialized (
    select cd.competitor_id, c.name, cd.model_used, cd.platform,
           sum(cd.sum_visibility)  as sum_visibility,
           sum(cd.answer_count)    as row_count,
           sum(cd.total_mentions)  as total_mentions,
           sum(cd.total_citations) as total_citations
    from public.insights_competitor_daily cd
    join live c on c.competitor_id = cd.competitor_id
    where cd.brand_id = p_brand_id
      and (p_models is null or cd.model_used = any (p_models))
      and (p_region is null or cd.region = p_region)
      and cd.day between p_day_from and p_day_to
    group by 1, 2, 3, 4
  ),
  competitor_engine_counts as (
    select competitor_id, model_used, platform, count(*) as visible_prompts
    from competitor_engine
    group by competitor_id, model_used, platform
  ),
  competitor_counts as (
    select competitor_id, count(*) as visible_prompts
    from competitor_sums
    group by competitor_id
  ),

  -- ── share_of_voice_leads_daily, the current window ─────────────────────
  ranked as (
    select ep.entity, ep.named,
           max(ep.named) over (partition by ep.prompt_id)      as most,
           count(*) over (partition by ep.prompt_id, ep.named) as level
    from (
      select ''::text as entity, s.prompt_id, s.mention_answers as named
      from prompt_sums s where p_current
      union all
      select s.competitor_id, s.prompt_id, s.mention_answers
      from competitor_sums s join live l using (competitor_id) where p_current
    ) ep
    where ep.named > 0
  ),
  leads as materialized (
    select entity, count(*)::integer as prompts
    from ranked
    where named = most and level = 1
    group by entity
  ),

  -- ── insights_topic_competitors_daily, the current window ───────────────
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
    where p_current and i.topic_id is not null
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
    where p_current and i.topic_id is not null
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

  -- ── insights_funnel_share_daily ────────────────────────────────────────
  intent_brand as materialized (
    select i.intent,
           count(*)                as prompts,
           sum(s.answers)          as answers,
           sum(s.total_mentions)   as mentions,
           bool_or(s.totals_stale) as stale
    from prompt_sums s
    join prompt_info i using (prompt_id)
    group by i.intent
  ),
  intent_lists as (
    select x.intent,
           jsonb_agg(jsonb_build_object(
             'competitor_id', x.competitor_id,
             'mentions',      x.mentions)) as competitors
    from (
      select i.intent, l.id as competitor_id, sum(s.mentions) as mentions
      from competitor_sums s
      join prompt_info i using (prompt_id)
      join live l using (competitor_id)
      group by i.intent, l.id
    ) x
    group by x.intent
  ),

  -- ── insights_same_prompt_compare_daily, this window's side ─────────────
  -- Each answered prompt, and whether it was answered in the other window
  -- too: one probe of the (brand, prompt, day) index a prompt, not a second
  -- pass over the other window's rows.
  presence as materialized (
    select s.prompt_id, o.found is not null as in_both
    from prompt_sums s
    left join lateral (
      select true as found
      from public.insights_prompt_daily d
      where d.brand_id = p_brand_id
        and (p_models is null or d.model_used = any (p_models))
        and (p_region is null or d.region = p_region)
        and d.day between p_other_from and p_other_to
        and d.prompt_id = s.prompt_id
        and d.answer_count > 0
      limit 1
    ) o on true
    where s.answers > 0
  ),
  same_brand as (
    select sum(s.answers)            as answers,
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
    where p.in_both
  ),
  same_competitor as materialized (
    select s.competitor_id,
           sum(s.mention_answers)  as mention_answers,
           sum(s.citation_answers) as citation_answers,
           sum(s.sum_inv_position) / nullif(sum(s.position_count), 0) as position_factor,
           sum(s.mentions)         as mentions,
           bool_or(s.stale)        as stale
    from competitor_sums s
    join presence p using (prompt_id)
    where p.in_both
    group by s.competitor_id
  )
  select jsonb_build_object(
    'competitors', (
      select jsonb_build_object(
        'brand_row_count',       coalesce(b.row_count, 0),
        'brand_sum_visibility',  coalesce(b.sum_visibility, 0),
        'brand_total_mentions',  coalesce(b.total_mentions, 0),
        'brand_total_citations', coalesce(b.total_citations, 0),
        'brand_prompt_count',    p.prompt_count,
        'brand_visible_prompts', p.visible_prompts,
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
             left join competitor_counts v on v.competitor_id = le.competitor_id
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
             on pc.model_used is not distinct from be.model_used
            and pc.platform is not distinct from be.platform),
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
             on v.competitor_id = le.competitor_id
            and v.model_used is not distinct from le.model_used
            and v.platform is not distinct from le.platform),
          '[]'::jsonb))
      from (
        select sum(row_count) as row_count, sum(sum_visibility) as sum_visibility,
               sum(total_mentions) as total_mentions, sum(total_citations) as total_citations
        from brand_engine
      ) b
      cross join (
        select count(*) as prompt_count, count(*) filter (where visible) as visible_prompts
        from prompt_sums
      ) p),
    'funnel', jsonb_build_object(
      'complete', not exists (select 1 from intent_brand b where b.stale),
      'intents', coalesce(
        (select jsonb_agg(jsonb_build_object(
                  'intent',      b.intent,
                  'prompts',     b.prompts,
                  'answers',     b.answers,
                  'mentions',    b.mentions,
                  'competitors', coalesce(cl.competitors, '[]'::jsonb)))
         from intent_brand b
         left join intent_lists cl on cl.intent is not distinct from b.intent),
        '[]'::jsonb)),
    'same_prompts', jsonb_build_object(
      'complete', not exists (select 1 from prompt_sums where mentions_stale or sentiment_stale)
                  and not exists (select 1 from same_competitor where stale),
      'rank_complete', not exists (select 1 from prompt_sums where rank_stale),
      'both', (select count(*) from presence where in_both),
      'only', (select count(*) from presence where not in_both),
      'side', (
        select jsonb_build_object(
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
          'competitor_mentions', coalesce((select sum(s.mentions) from same_competitor s), 0),
          -- Competitors tracked in this window, from the dense day-grain
          -- table: one added during the period then has no previous value.
          'by_competitor', coalesce(
            (select jsonb_agg(jsonb_build_object(
                      'competitor_id',    t.competitor_id,
                      'name',             t.name,
                      'mention_answers',  coalesce(s.mention_answers, 0),
                      'citation_answers', coalesce(s.citation_answers, 0),
                      'position_factor',  s.position_factor)
                    order by coalesce(s.mention_answers, 0) desc, t.competitor_id)
             from (select distinct competitor_id, name from live_engine) t
             left join same_competitor s using (competitor_id)),
            '[]'::jsonb))
        from same_brand b))
  ) || case when p_current then jsonb_build_object(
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
        '[]'::jsonb))
  ) else '{}'::jsonb end
  into v_result;

  return v_result;
end;
$function$;

revoke all on function public.insights_window_competitors_side_daily(uuid, date, date, date, date, text[], text, boolean) from public, anon;
grant execute on function public.insights_window_competitors_side_daily(uuid, date, date, date, date, text[], text, boolean) to authenticated, service_role;
comment on function public.insights_window_competitors_side_daily(uuid, date, date, date, date, text[], text, boolean) is
  $c$Overview's reads that set the brand beside its competitors, for one window (00727): competitors (competitor_aggregates_daily), funnel (insights_funnel_share_daily) and same_prompts, this window's side of insights_same_prompt_compare_daily (both: prompts the other window answered too, only: the rest); with p_current also leads (share_of_voice_leads_daily) and topics (insights_topic_competitors_daily). Null for a caller without access to the brand.$c$;
