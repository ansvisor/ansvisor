-- ============================================================================
-- 00753: Signals compare the same prompts week against week
-- ============================================================================
-- The nightly signal pass set this week's rates against last week's over
-- everything asked in each. A batch of prompts added, paused or removed then
-- raised drops, rises and actions with no answer changed. Sharp changes had
-- the same fault (00748).
--
-- ae_same_prompt_weeks reads the prompt-grain rollups and counts only the
-- pairs, a prompt on a platform in a location, that both periods hold:
--
--   * the earlier period: rows on 3 days or more (all of it when shorter),
--     so a prompt's one odd first day is no baseline. A weekly prompt's
--     carried answers (00660) count as its days, as on every page: it is
--     really asked once in seven days.
--   * each pair weighs the same on both sides, as in 00748: its earlier
--     answers are weighed to its share of the recent ones, scaled so a
--     platform's earlier answers add up to the number really given. A brand
--     whose prompts didn't change gets the sums it got before.
--   * a competitor added after the earlier period's start, with no answer
--     from before it, is left out: part of a week is no week to compare.
--
-- One new function: no table, index or data changes.

set lock_timeout = '5s';

create or replace function public.ae_same_prompt_weeks(
  p_brand_id uuid, p_cur_from date, p_cur_to date, p_prev_from date, p_prev_to date
) returns jsonb
language plpgsql
stable
set search_path = ''
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_nestloop to off
set jit to 'off'
as $$
declare
  v_result jsonb;
begin
  if p_prev_from > p_prev_to or p_cur_from > p_cur_to or p_prev_to >= p_cur_from then
    raise exception 'ae_same_prompt_weeks: the earlier period ends before the recent one starts'
      using errcode = '22023';
  end if;

  with sums as materialized (
    select d.prompt_id,
           coalesce(d.platform, d.model_used, 'unknown') as platform,
           coalesce(d.region, '') as region,
           d.day >= p_cur_from as recent,
           count(distinct d.day) as days,
           sum(d.answer_count) as answers,
           sum(d.mention_answers) as mention_answers,
           sum(d.citation_answers) as citation_answers,
           sum(d.sum_inv_position)::double precision as sum_inv_position,
           sum(d.position_count) as position_count
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between p_prev_from and p_cur_to
      and (d.day <= p_prev_to or d.day >= p_cur_from)
      and d.answer_count > 0
      -- A day not rewritten since 00130 has no counts to compare.
      and d.mention_answers is not null
    group by 1, 2, 3, 4
  ),
  shared as (
    select n.platform, n.prompt_id, n.region, n.answers as cur_answers, b.answers as prev_answers
    from sums n
    join sums b using (platform, prompt_id, region)
    where n.recent and not b.recent
      and b.days >= least(3, p_prev_to - p_prev_from + 1)
  ),
  totals as (
    select s.platform, count(*) as pairs,
           sum(s.cur_answers) as cur_answers, sum(s.prev_answers) as prev_answers
    from shared s
    group by s.platform
  ),
  weights as materialized (
    select s.platform, s.prompt_id, s.region, r.recent,
           -- One division: exactly 1 where the pair's share is the same in both.
           case when r.recent then 1::double precision
                else (s.cur_answers * t.prev_answers)::double precision
                     / (s.prev_answers * t.cur_answers)::double precision end as weight
    from shared s
    join totals t using (platform)
    cross join (values (true), (false)) r (recent)
  ),
  platforms as (
    select w.platform as key,
           max(t.pairs) as pairs,
           max(t.cur_answers) as cur_answers,
           max(t.prev_answers) as prev_answers,
           sum(s.mention_answers * w.weight) filter (where w.recent) as cur_mentions,
           sum(s.mention_answers * w.weight) filter (where not w.recent) as prev_mentions,
           sum(s.citation_answers * w.weight) filter (where w.recent) as cur_citations,
           sum(s.citation_answers * w.weight) filter (where not w.recent) as prev_citations,
           sum(s.sum_inv_position * w.weight) filter (where w.recent) as cur_inv_position,
           sum(s.sum_inv_position * w.weight) filter (where not w.recent) as prev_inv_position,
           sum(s.position_count * w.weight) filter (where w.recent) as cur_positions,
           sum(s.position_count * w.weight) filter (where not w.recent) as prev_positions
    from weights w
    join sums s using (platform, prompt_id, region, recent)
    join totals t using (platform)
    group by w.platform
  ),
  rivals as (
    select k.id::text as competitor_id, k.name
    from public.competitors k
    where k.brand_id = p_brand_id
      and (
        k.created_at < p_prev_from + 1
        or exists (
          select 1 from public.insights_competitor_daily o
          where o.brand_id = p_brand_id and o.competitor_id = k.id::text and o.day <= p_prev_from
        )
      )
  ),
  sightings as (
    select c.competitor_id as key,
           sum(c.mention_answers * w.weight) filter (where w.recent) as cur_mentions,
           sum(c.mention_answers * w.weight) filter (where not w.recent) as prev_mentions,
           sum(c.citation_answers * w.weight) filter (where w.recent) as cur_citations,
           sum(c.citation_answers * w.weight) filter (where not w.recent) as prev_citations,
           sum(c.sum_inv_position * w.weight) filter (where w.recent) as cur_inv_position,
           sum(c.sum_inv_position * w.weight) filter (where not w.recent) as prev_inv_position,
           sum(c.position_count * w.weight) filter (where w.recent) as cur_positions,
           sum(c.position_count * w.weight) filter (where not w.recent) as prev_positions
    from public.insights_competitor_prompt_daily c
    join weights w
      on w.platform = coalesce(c.platform, c.model_used, 'unknown')
     and w.prompt_id = c.prompt_id
     and w.region = coalesce(c.region, '')
     and w.recent = (c.day >= p_cur_from)
    where c.brand_id = p_brand_id
      and c.day between p_prev_from and p_cur_to
      and (c.day <= p_prev_to or c.day >= p_cur_from)
    group by c.competitor_id
  )
  select jsonb_build_object(
    'prompts', (select count(distinct s.prompt_id) from shared s),
    'platforms', (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from platforms p),
    'competitors', (
      select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('name', r.name)), '[]'::jsonb)
      from sightings s
      join rivals r on r.competitor_id = s.key
      where s.prev_mentions is not null
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.ae_same_prompt_weeks(uuid, date, date, date, date) from public, anon, authenticated;
grant execute on function public.ae_same_prompt_weeks(uuid, date, date, date, date) to service_role;

comment on function public.ae_same_prompt_weeks(uuid, date, date, date, date) is
  'The signal pass (00753): one period against the one before over the pairs (prompt, platform, location) both hold, each weighing the same in both, per platform and per tracked competitor. Service role only.';

notify pgrst, 'reload schema';
