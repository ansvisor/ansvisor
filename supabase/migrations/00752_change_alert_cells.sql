-- ============================================================================
-- 00752: The prompts behind a sharp change
-- ============================================================================
-- "See why" on a sharp change (00691) asks Chat about one row: a competitor's
-- or the brand's own metric, on one platform, the last 3 or 7 days against the
-- 28 before. chat_why_cells (00423) can't answer it: it sums every competitor
-- together, and doesn't tell the days a prompt was really asked from the
-- weekly answers carried onto a day (00660), which change_alert_sums' rule for
-- "asked in both periods" (00748) stands on.
--
-- change_alert_cells sums the same prompt-grain rollups over any two periods,
-- a row per pair (a prompt on a platform in a location) and period:
--
--   * the brand's counts, as change_alert_sums sums them; runs: the days the
--     prompt was really asked;
--   * all_mentions: every tracked competitor's mentions (share of voice);
--   * rival_*: one competitor's counts, when p_competitor_id names one of the
--     brand's; nothing for any other id.
--   * a_from: the first day compared. A competitor tracked for less than the
--     whole time is compared from its first answer, as 00748 does.
--
-- The web weighs the pairs and picks what to show (lib/chat/why/change.ts).
-- One call a question; periods are 92 days at most. The planner sees the
-- newest days as about one row (00705), so nested loops are off, as in 00748.
--
-- One new function: no table, index or data changes.

set lock_timeout = '5s';

create or replace function public.change_alert_cells(
  p_brand_id uuid,
  p_a_from date,
  p_a_to date,
  p_b_from date,
  p_b_to date,
  p_competitor_id text default null,
  p_platforms text[] default null,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null
)
returns jsonb
language plpgsql
stable
set search_path = ''
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_nestloop to off
set jit to 'off'
as $$
declare
  v_a_from date := p_a_from;
  v_first date;
  v_since date;
  v_result jsonb;
begin
  if p_brand_id is null or p_a_from is null or p_a_to is null or p_b_from is null or p_b_to is null then
    raise exception 'change_alert_cells: the brand and every date are needed' using errcode = '22023';
  end if;
  if p_a_from > p_a_to or p_b_from > p_b_to or p_a_to >= p_b_from then
    raise exception 'change_alert_cells: period a ends before period b starts' using errcode = '22023';
  end if;
  if p_a_to - p_a_from > 92 or p_b_to - p_b_from > 92 then
    raise exception 'change_alert_cells: a period is over 92 days' using errcode = '22023';
  end if;

  if p_competitor_id is not null then
    select min(d.day) into v_first
    from public.insights_brand_daily d
    where d.brand_id = p_brand_id and d.day between p_a_from and p_b_to;
    select min(c.day) into v_since
    from public.insights_competitor_daily c
    where c.brand_id = p_brand_id
      and c.competitor_id = p_competitor_id
      and c.day between p_a_from and p_b_to;
    if v_since > v_first then
      v_a_from := v_since;
    end if;
  end if;

  with brand_pairs as (
    select d.prompt_id,
           coalesce(d.platform, d.model_used, 'unknown') as platform,
           coalesce(d.region, '') as region,
           case when d.day >= p_b_from then 'b' else 'a' end as period,
           count(distinct d.day) filter (where d.answer_count > d.carried_answers) as runs,
           sum(d.answer_count) as answers,
           sum(d.mention_answers) as mention_answers,
           sum(d.citation_answers) as citation_answers,
           sum(d.sum_inv_position) as sum_inv_position,
           sum(d.position_count) as position_count,
           sum(d.sum_position) as sum_position,
           sum(d.total_mentions) as mentions,
           sum(d.total_citations) as citations,
           sum(d.negative_count) as negative,
           sum(d.citation_links) as citation_links,
           bool_and(d.negative_count is not null and d.citation_links is not null) as complete,
           max(d.max_created_at) as last_at
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between v_a_from and p_b_to
      and (d.day <= p_a_to or d.day >= p_b_from)
      -- A day not rewritten since 00130 has no counts to compare.
      and d.mention_answers is not null
      and (p_platforms is null or coalesce(d.platform, d.model_used, 'unknown') = any (p_platforms))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (p_topic_id is null
           or d.prompt_id in (select p.id from public.prompts p where p.topic_id = p_topic_id))
    group by 1, 2, 3, 4
  ),
  rival_pairs as (
    select c.prompt_id,
           coalesce(c.platform, c.model_used, 'unknown') as platform,
           coalesce(c.region, '') as region,
           case when c.day >= p_b_from then 'b' else 'a' end as period,
           sum(c.mention_count) as all_mentions,
           sum(c.mention_count) filter (where c.competitor_id = p_competitor_id) as mentions,
           sum(c.mention_answers) filter (where c.competitor_id = p_competitor_id) as mention_answers,
           sum(c.citation_answers) filter (where c.competitor_id = p_competitor_id) as citation_answers,
           sum(c.sum_inv_position) filter (where c.competitor_id = p_competitor_id) as sum_inv_position,
           sum(c.position_count) filter (where c.competitor_id = p_competitor_id) as position_count,
           sum(c.total_citations) filter (where c.competitor_id = p_competitor_id) as citations
    from public.insights_competitor_prompt_daily c
    -- Tracked competitors only: a deleted one's rows count for nobody.
    join public.competitors k on k.id::text = c.competitor_id and k.brand_id = p_brand_id
    where c.brand_id = p_brand_id
      and c.day between v_a_from and p_b_to
      and (c.day <= p_a_to or c.day >= p_b_from)
      and (p_platforms is null or coalesce(c.platform, c.model_used, 'unknown') = any (p_platforms))
      and (p_models is null or c.model_used = any (p_models))
      and (p_region is null or c.region = p_region)
    group by 1, 2, 3, 4
  )
  select jsonb_build_object(
    'a_from', v_a_from,
    'complete', coalesce(bool_and(b.complete), true),
    'last_at', max(b.last_at),
    'cells', coalesce(jsonb_agg(jsonb_build_object(
      'prompt_id', b.prompt_id,
      'platform', b.platform,
      'region', b.region,
      'period', b.period,
      'runs', b.runs,
      'answers', b.answers,
      'mention_answers', b.mention_answers,
      'citation_answers', b.citation_answers,
      'sum_inv_position', b.sum_inv_position,
      'position_count', b.position_count,
      'sum_position', b.sum_position,
      'mentions', b.mentions,
      'citations', b.citations,
      'negative', b.negative,
      'citation_links', b.citation_links,
      'all_mentions', coalesce(r.all_mentions, 0),
      'rival_mentions', coalesce(r.mentions, 0),
      'rival_mention_answers', coalesce(r.mention_answers, 0),
      'rival_citation_answers', coalesce(r.citation_answers, 0),
      'rival_sum_inv_position', coalesce(r.sum_inv_position, 0),
      'rival_position_count', coalesce(r.position_count, 0),
      'rival_citations', coalesce(r.citations, 0)
    )), '[]'::jsonb)
  )
  into v_result
  from brand_pairs b
  left join rival_pairs r using (prompt_id, platform, region, period);

  return v_result;
end;
$$;

comment on function public.change_alert_cells(uuid, date, date, date, date, text, text[], text[], text, uuid) is
  'See why on a sharp change (00752): the prompt-grain rollups summed per prompt × platform × location and period, for the brand, every tracked competitor together and one of them. Service role only: the web checks the brand is the caller''s first.';

revoke all on function public.change_alert_cells(uuid, date, date, date, date, text, text[], text[], text, uuid)
  from public, anon, authenticated;
grant execute on function public.change_alert_cells(uuid, date, date, date, date, text, text[], text[], text, uuid)
  to service_role;

notify pgrst, 'reload schema';
