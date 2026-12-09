-- ============================================================================
-- 00591: Visibility › Lost this week
-- ============================================================================
-- The prompts the brand lost on an engine this week (development plan, item
-- 01): for each prompt × engine (prompt_results.platform), the last 7 days
-- against the 7 before them. A cell is lost when the brand was named there
-- last week and this week, with answers, it either
--   * isn't named at all ('gone'), or
--   * is named at least 2 places lower on average ('dropped'; a position is
--     where it was named, 1 = first, as insights_prompt_daily.sum_position
--     and position_count count it).
-- The week ends on the brand's latest rollup day, not today, so a brand
-- whose run hasn't come yet today still compares two full weeks; or on
-- p_to when given (the Monday summary e-mail's Sunday), so it matches the
-- week the e-mail describes.
--
-- Beside each lost cell, the live competitor that took its place: the one
-- named in more of this week's answers there than last week's, the most
-- first; deleted competitors are left out, as the leaderboard leaves them.
--
-- Also last week's losses (the week before against it) and how many of
-- them are back this week: named again, and no longer 2 places lower than
-- the week before.
--
-- Read from the prompt-grain rollups (insights_prompt_daily and
-- insights_competitor_prompt_daily) on their (brand_id, day) index, 21 days
-- at most, so a call stays small. The old and new answers themselves are
-- read by the web from prompt_results, under row-level security.
--
-- A topic is read through prompts.topic_id at read time (00164).
--
-- Security definer with can_access_brand (00388), as 00434 made the other
-- Insights functions: the service role reads any brand, a signed-in person
-- only a brand they can see. Nothing is written and no table changes.

create or replace function public.visibility_lost_prompts(
  p_brand_id uuid,
  p_region text default null,
  p_topic_id uuid default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_to date;
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  v_to := p_to;
  if v_to is null then
    select max(d.day) into v_to
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id;
  end if;

  if v_to is null then
    return jsonb_build_object(
      'complete', true, 'as_of', null, 'cells', '[]'::jsonb,
      'last_week_lost', 0, 'regained', 0);
  end if;

  with brand_prompts as (
    select p.id as prompt_id, p.text
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  brand_rows as (
    select d.prompt_id, d.platform,
           -- 0: this week, 1: last week, 2: the week before.
           ((v_to - d.day) / 7) as week,
           d.answer_count,
           coalesce(d.mention_answers, 0) as mention_answers,
           coalesce(d.sum_position, 0) as sum_position,
           coalesce(d.position_count, 0) as position_count,
           -- A row the daily refresh hasn't rewritten since 00130/00131, as
           -- chat_why_cells (00423) tells one.
           (d.mention_answers is null or d.negative_count is null) as stale
    from public.insights_prompt_daily d
    join brand_prompts bp on bp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and d.day between v_to - 20 and v_to
      and d.platform is not null
      and (p_region is null or d.region = p_region)
  ),
  cells as (
    select r.prompt_id, r.platform,
           sum(r.answer_count) filter (where r.week = 0)::integer as answers0,
           sum(r.mention_answers) filter (where r.week = 0)::integer as mentions0,
           sum(r.sum_position) filter (where r.week = 0)
             / nullif(sum(r.position_count) filter (where r.week = 0), 0) as position0,
           sum(r.answer_count) filter (where r.week = 1)::integer as answers1,
           sum(r.mention_answers) filter (where r.week = 1)::integer as mentions1,
           sum(r.sum_position) filter (where r.week = 1)
             / nullif(sum(r.position_count) filter (where r.week = 1), 0) as position1,
           sum(r.answer_count) filter (where r.week = 2)::integer as answers2,
           sum(r.mention_answers) filter (where r.week = 2)::integer as mentions2,
           sum(r.sum_position) filter (where r.week = 2)
             / nullif(sum(r.position_count) filter (where r.week = 2), 0) as position2
    from brand_rows r
    group by r.prompt_id, r.platform
  ),
  judged as (
    select c.*,
           case
             when coalesce(c.answers1, 0) > 0 and coalesce(c.mentions1, 0) > 0
                  and coalesce(c.answers0, 0) > 0 then
               case
                 when coalesce(c.mentions0, 0) = 0 then 'gone'
                 when round(c.position0) - round(c.position1) >= 2 then 'dropped'
               end
           end as lost_now,
           case
             when coalesce(c.answers2, 0) > 0 and coalesce(c.mentions2, 0) > 0
                  and coalesce(c.answers1, 0) > 0
                  and (coalesce(c.mentions1, 0) = 0
                       or round(c.position1) - round(c.position2) >= 2) then true
             else false
           end as lost_last_week
    from cells c
  ),
  lost as (
    select j.* from judged j where j.lost_now is not null
  ),
  competitor_rows as (
    select cpd.prompt_id, cpd.platform, cpd.competitor_id,
           ((v_to - cpd.day) / 7) as week,
           coalesce(cpd.mention_answers, cpd.mention_count, 0) as mention_answers
    from public.insights_competitor_prompt_daily cpd
    join lost l on l.prompt_id = cpd.prompt_id and l.platform = cpd.platform
    where cpd.brand_id = p_brand_id
      and cpd.day between v_to - 13 and v_to
      and (p_region is null or cpd.region = p_region)
  ),
  competitor_cells as (
    select r.prompt_id, r.platform, r.competitor_id, c.name,
           coalesce(sum(r.mention_answers) filter (where r.week = 0), 0)::integer as mentions0,
           coalesce(sum(r.mention_answers) filter (where r.week = 1), 0)::integer as mentions1
    from competitor_rows r
    -- Live competitors only.
    join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id
    group by r.prompt_id, r.platform, r.competitor_id, c.name
  ),
  rivals as (
    select distinct on (cc.prompt_id, cc.platform)
           cc.prompt_id, cc.platform, cc.competitor_id, cc.name, cc.mentions0, cc.mentions1
    from competitor_cells cc
    where cc.mentions0 > 0
    order by cc.prompt_id, cc.platform,
             (cc.mentions0 - cc.mentions1) desc, cc.mentions0 desc, cc.name, cc.competitor_id
  )
  select jsonb_build_object(
    -- As insights_kpi_series: false while a row read predates 00130/00131's columns.
    'complete', not exists (select 1 from brand_rows r where r.stale),
    'as_of', v_to,
    'cells', coalesce((
      select jsonb_agg(x.cell order by x.gone desc, x.rate desc, x.text, x.platform)
      from (
        select l.lost_now = 'gone' as gone,
               l.mentions1::numeric / l.answers1 as rate,
               bp.text, l.platform,
               jsonb_build_object(
                 'prompt_id', l.prompt_id,
                 'text', bp.text,
                 'platform', l.platform,
                 'kind', l.lost_now,
                 'before', jsonb_build_object(
                   'answers', l.answers1, 'mentions', l.mentions1,
                   'position', round(l.position1, 1)),
                 'now', jsonb_build_object(
                   'answers', l.answers0, 'mentions', coalesce(l.mentions0, 0),
                   'position', round(l.position0, 1)),
                 'rival', case when rv.competitor_id is null then null else jsonb_build_object(
                   'competitor_id', rv.competitor_id, 'name', rv.name,
                   'mentions', rv.mentions0, 'before_mentions', rv.mentions1) end
               ) as cell
        from lost l
        join brand_prompts bp on bp.prompt_id = l.prompt_id
        left join rivals rv on rv.prompt_id = l.prompt_id and rv.platform = l.platform
        order by gone desc, rate desc, bp.text, l.platform
        limit 200
      ) x
    ), '[]'::jsonb),
    'last_week_lost', (select count(*) from judged j where j.lost_last_week),
    'regained', (
      select count(*) from judged j
      where j.lost_last_week
        and coalesce(j.answers0, 0) > 0
        and coalesce(j.mentions0, 0) > 0
        and (j.position0 is null or j.position2 is null
             or round(j.position0) - round(j.position2) < 2))
  )
  into v_result;

  return v_result;
end;
$$;

comment on function public.visibility_lost_prompts(uuid, text, uuid, date) is
  'Visibility › Lost this week (00591): each prompt × engine where the brand was named last week and this week isn''t, or is named 2 places lower, with the live competitor that took its place, from the prompt-grain rollups. The week ends on the latest rollup day, or on p_to. Null for a brand the caller can''t see.';
