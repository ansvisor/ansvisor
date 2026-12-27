-- ============================================================================
-- 00748: Sharp changes compare the same prompts in both periods
-- ============================================================================
-- Change alerts (00691) set the last 3 and 7 days against the 28 days before
-- each, over everything asked in each period. Adding, pausing or moving a
-- batch of prompts changed the figures without any answer changing.
--
-- change_alert_sums now reads the prompt-grain rollups (insights_prompt_daily,
-- insights_competitor_prompt_daily) and counts only the pairs, a prompt on a
-- platform in a location, that both periods of a comparison hold:
--
--   * the recent period: any answer; the 28 days: answers from 3 days or more
--     (Chat's MIN_RUNS), so a prompt's one odd first day is no baseline. A
--     weekly prompt's carried answers (00660) count in the sums, as they do on
--     every page, but not as days it was asked.
--   * each pair weighs the same on both sides. A batch added halfway through
--     the 28 days has few answers there and many since; its baseline answers
--     are weighed up to its share of the recent ones. The weights are scaled
--     so a platform's baseline answers add up to the number really given: a
--     brand whose prompts didn't change gets the sums it got before.
--   * a competitor tracked for less than the 35 days is compared, the same
--     way, over the days since its first answer.
--
-- pairs, new: how many pairs a row stands on. The server compares nothing on
-- fewer than its minimum (MIN_PAIRS, change-alerts.js).
--
-- The planner sees the newest days of the rollups as about one row (00705),
-- so nested loops and sorts are off inside the read: the days are read once
-- and joined and added up by hash.
--
-- One function, replaced (it returns a new column, so it is dropped first):
-- no table, index or data changes. Changes already found stay as they are.

set lock_timeout = '5s';

begin;

drop function if exists public.change_alert_sums(uuid, date);

create function public.change_alert_sums(p_brand_id uuid, p_day date)
returns table (
  subject text,
  platform text,
  time_window text,
  answers bigint,
  mention_answers double precision,
  citation_answers double precision,
  sum_inv_position double precision,
  position_count double precision,
  total_mentions double precision,
  total_citations double precision,
  negative_count double precision,
  sum_position double precision,
  citation_links double precision,
  complete boolean,
  pairs bigint
)
language plpgsql
stable
set search_path = ''
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_nestloop to off
set enable_sort to off
set jit to 'off'
as $$
#variable_conflict use_column
begin
  return query
  -- The days as how long before p_day they are (0 is p_day).
  with windows (name, compare, recent, ago_from, ago_to) as (
    values
      ('3d', 3, true, 0, 2),
      ('base_3d', 3, false, 3, 30),
      ('7d', 7, true, 0, 6),
      ('base_7d', 7, false, 7, 34)
  ),
  prompt_days as materialized (
    select d.prompt_id,
           coalesce(d.platform, d.model_used, 'unknown') as platform,
           coalesce(d.region, '') as region,
           p_day - d.day as ago,
           d.answer_count, d.carried_answers, d.mention_answers, d.citation_answers,
           d.sum_inv_position, d.position_count, d.total_mentions, d.total_citations,
           d.negative_count, d.sum_position, d.citation_links
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day - 34 and p_day
      -- A day not rewritten since 00130 has no counts to compare.
      and d.mention_answers is not null
  ),
  -- How far back each tracked competitor was looked for: the whole time (34),
  -- or since it was added.
  rivals as materialized (
    select c.competitor_id,
           case when max(p_day - c.day) >= (select max(d.ago) from prompt_days d) then 34
                else max(p_day - c.day) end as reach
    from public.insights_competitor_daily c
    join public.competitors k on k.id::text = c.competitor_id and k.brand_id = p_brand_id
    where c.brand_id = p_brand_id
      and c.day between p_day - 34 and p_day
    group by c.competitor_id
  ),
  reaches as (
    select 34 as reach
    union
    select r.reach from rivals r
  ),
  -- Each pair's sums in each window; runs: the days it was really asked.
  pair_sums as materialized (
    select s.reach, w.name, w.compare, w.recent, d.platform, d.prompt_id, d.region,
           sum(d.answer_count) as answers,
           sum(d.mention_answers) as mention_answers,
           sum(d.citation_answers) as citation_answers,
           sum(d.sum_inv_position)::double precision as sum_inv_position,
           sum(d.position_count) as position_count,
           sum(d.total_mentions) as total_mentions,
           sum(d.total_citations) as total_citations,
           sum(d.negative_count) as negative_count,
           sum(d.sum_position)::double precision as sum_position,
           sum(d.citation_links) as citation_links,
           bool_and(d.negative_count is not null and d.citation_links is not null) as complete,
           bit_count(coalesce(bit_or(1::bigint << d.ago)
             filter (where d.answer_count > d.carried_answers), 0)::bit(64)) as runs
    from prompt_days d
    join windows w on d.ago between w.ago_from and w.ago_to
    join reaches s on d.ago <= s.reach
    group by s.reach, w.name, w.compare, w.recent, d.platform, d.prompt_id, d.region
  ),
  shared as (
    select n.reach, n.compare, n.platform, n.prompt_id, n.region,
           n.answers as recent_answers, b.answers as base_answers
    from pair_sums n
    join pair_sums b using (reach, compare, platform, prompt_id, region)
    where n.recent and not b.recent and b.runs >= 3
  ),
  totals as (
    select s.reach, s.compare, s.platform,
           count(*) as pairs,
           sum(s.recent_answers) as recent_answers,
           sum(s.base_answers) as base_answers
    from shared s
    group by s.reach, s.compare, s.platform
  ),
  weights as materialized (
    select s.reach, w.name, s.platform, s.prompt_id, s.region,
           -- One division: exactly 1 where the pair's share is the same in both.
           case when w.recent then 1::double precision
                else (s.recent_answers * t.base_answers)::double precision
                     / (s.base_answers * t.recent_answers)::double precision end as weight
    from shared s
    join totals t using (reach, compare, platform)
    join windows w using (compare)
  ),
  sightings as (
    select c.competitor_id, w.name, x.platform,
           sum(c.mention_answers * x.weight) as mention_answers,
           sum(c.citation_answers * x.weight) as citation_answers,
           sum(c.sum_inv_position * x.weight) as sum_inv_position,
           sum(c.position_count * x.weight) as position_count,
           sum(c.mention_count * x.weight) as total_mentions,
           sum(c.total_citations * x.weight) as total_citations
    from public.insights_competitor_prompt_daily c
    join rivals r using (competitor_id)
    join windows w on p_day - c.day between w.ago_from and w.ago_to
    join weights x
      on x.reach = r.reach
     and x.name = w.name
     and x.platform = coalesce(c.platform, c.model_used, 'unknown')
     and x.prompt_id = c.prompt_id
     and x.region = coalesce(c.region, '')
    where c.brand_id = p_brand_id
      and c.day between p_day - 34 and p_day
    group by c.competitor_id, w.name, x.platform
  )
  select
    'brand'::text, p.platform, p.name,
    sum(p.answers * x.weight)::bigint,
    sum(p.mention_answers * x.weight),
    sum(p.citation_answers * x.weight),
    sum(p.sum_inv_position * x.weight),
    sum(p.position_count * x.weight),
    sum(p.total_mentions * x.weight),
    sum(p.total_citations * x.weight),
    sum(p.negative_count * x.weight),
    sum(p.sum_position * x.weight),
    sum(p.citation_links * x.weight),
    bool_and(p.complete),
    count(*)
  from pair_sums p
  join weights x using (reach, name, platform, prompt_id, region)
  where p.reach = 34
  group by p.platform, p.name
  union all
  -- Every competitor on every platform compared, named or not.
  select
    r.competitor_id, t.platform, w.name,
    (case when w.recent then t.recent_answers else t.base_answers end)::bigint,
    coalesce(s.mention_answers, 0),
    coalesce(s.citation_answers, 0),
    s.sum_inv_position,
    coalesce(s.position_count, 0),
    coalesce(s.total_mentions, 0),
    coalesce(s.total_citations, 0),
    null::double precision,
    null::double precision,
    null::double precision,
    true,
    t.pairs
  from rivals r
  join totals t using (reach)
  join windows w using (compare)
  left join sightings s
    on s.competitor_id = r.competitor_id and s.platform = t.platform and s.name = w.name;
end;
$$;

revoke all on function public.change_alert_sums(uuid, date) from public, anon, authenticated;
grant execute on function public.change_alert_sums(uuid, date) to service_role;

comment on function public.change_alert_sums(uuid, date) is
  'Change alerts (00691): the sums per subject, platform and window (3d, 7d, base_3d, base_7d) the daily check compares, over the pairs (prompt, platform, location) both periods hold, each weighing the same in both (00748). Service role only.';

commit;

notify pgrst, 'reload schema';
