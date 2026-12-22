-- ============================================================================
-- 00649: Tracked Prompts › Won: the prompts the brand gained on an engine
-- ============================================================================
-- Tracked Prompts' Performance menu offers Lost and Won. Lost lists the
-- prompts Visibility › Lost lists (visibility_lost_period, 00598). Won is its
-- opposite over the same pair of windows (a day against the day before, 7
-- days against the 7 before, or 30 against 30, the latest ending on the
-- brand's latest rollup day). A cell is a prompt on one engine; it is won
-- when the brand wasn't named there in the earlier window and is in the
-- latest ('new'), or is named at least 2 places higher on average ('up'):
-- 00598's rule turned round.
--
--   * visibility_won_period(brand, period, region, topic): the access check,
--     then the won cells, read live from the prompt-grain rollups as
--     visibility_lost_window_live reads the lost ones. Two windows only, and
--     no rival: 2 days, 14 or 60 of rollups. 30 days for a brand with more
--     than 1,000 prompts answer 'too_large' instead, as 00598's live 30 days
--     do, since that read takes seconds there.
--
-- Schema and functions only (CLAUDE.md rule 2): nothing is stored or filled.

create or replace function public.visibility_won_period(
  p_brand_id uuid,
  p_period text default 'week',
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
as $$
declare
  v_days   integer;
  v_to     date;
  v_large  boolean;
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  v_days := case p_period when 'day' then 1 when 'week' then 7 when 'month' then 30 end;
  if v_days is null then
    return null;
  end if;

  if v_days = 30 then
    -- 30 days read live take seconds past a thousand prompts or so (00598).
    select count(*) > 1000 into v_large
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id;
    if v_large then
      return jsonb_build_object(
        'period', p_period, 'days', v_days, 'as_of', null,
        'cells', '[]'::jsonb, 'too_large', true);
    end if;
  end if;

  select max(d.day) into v_to
  from public.insights_prompt_daily d
  where d.brand_id = p_brand_id;

  if v_to is null then
    return jsonb_build_object(
      'period', p_period, 'days', v_days, 'as_of', null, 'cells', '[]'::jsonb);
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
           -- 0: the latest window, 1: the one before.
           ((v_to - d.day) / v_days) as week,
           d.answer_count,
           coalesce(d.mention_answers, 0) as mention_answers,
           coalesce(d.sum_position, 0) as sum_position,
           coalesce(d.position_count, 0) as position_count
    from public.insights_prompt_daily d
    join brand_prompts bp on bp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and d.day between v_to - (2 * v_days - 1) and v_to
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
             / nullif(sum(r.position_count) filter (where r.week = 1), 0) as position1
    from brand_rows r
    group by r.prompt_id, r.platform
  ),
  won as (
    select c.prompt_id, c.platform,
           case
             when coalesce(c.answers1, 0) > 0 and coalesce(c.answers0, 0) > 0
                  and coalesce(c.mentions0, 0) > 0 then
               case
                 when coalesce(c.mentions1, 0) = 0 then 'new'
                 when round(c.position1) - round(c.position0) >= 2 then 'up'
               end
           end as kind
    from cells c
  )
  select jsonb_build_object(
    'period', p_period,
    'days', v_days,
    'as_of', v_to,
    'cells', coalesce((
      select jsonb_agg(jsonb_build_object(
               'prompt_id', w.prompt_id, 'platform', w.platform, 'kind', w.kind)
             order by w.prompt_id, w.platform)
      from won w
      where w.kind is not null
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.visibility_won_period(uuid, text, text, uuid) from public, anon;
grant execute on function public.visibility_won_period(uuid, text, text, uuid)
  to authenticated, service_role;

comment on function public.visibility_won_period(uuid, text, text, uuid) is
  'Tracked Prompts › Won by period (00649): the prompt × engine cells where the brand is named in the latest window and wasn''t in the one before (new), or is named at least 2 places higher on average (up); visibility_lost_period''s pairs of windows (day, week, month). too_large for 30 days past 1,000 prompts. Null for a brand the caller can''t see.';
