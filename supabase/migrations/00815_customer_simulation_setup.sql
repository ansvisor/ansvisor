-- ============================================================================
-- 00815: Customer simulation: where a brand stands on each prompt
-- ============================================================================
-- For the set-up screen, which offers the prompts where a competitor is named
-- and the brand is not. One row per prompt and platform over the days, from
-- the daily rollups: its answers, how many name the brand, and whether one
-- names a tracked competitor. As one jsonb value, since PostgREST's max_rows
-- would cut a large brand's rows.
--
-- A function only, for the API: no table, index or data is touched.

set lock_timeout = '3s';

create or replace function public.simulation_prompt_standing(
  p_brand_id uuid,
  p_day_from date,
  p_day_to   date
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with own as (
    select d.prompt_id, d.platform,
           sum(d.answer_count) as answers,
           sum(coalesce(d.mention_answers, 0)) as named
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day_from and p_day_to
    group by d.prompt_id, d.platform
  ),
  rival as (
    select distinct c.prompt_id, c.platform
    from public.insights_competitor_prompt_daily c
    where c.brand_id = p_brand_id
      and c.day between p_day_from and p_day_to
      and c.mention_answers > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'prompt_id', o.prompt_id,
           'platform', o.platform,
           'answers', o.answers,
           'named', o.named,
           'rival', r.prompt_id is not null)), '[]'::jsonb)
  from own o
  left join rival r on r.prompt_id = o.prompt_id and r.platform = o.platform
$$;

revoke all on function public.simulation_prompt_standing(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.simulation_prompt_standing(uuid, date, date) to service_role;

comment on function public.simulation_prompt_standing(uuid, date, date) is
  'Customer simulation (00815): per prompt and platform over the days, the answers, those naming the brand and whether one names a tracked competitor. For the API only.';

reset lock_timeout;

notify pgrst, 'reload schema';
