-- Tracked Prompts › Competitor (owner, 29 Dec 2026): the prompts each tracked
-- competitor is ahead of the brand on, over the table's days.
--
-- rival_leads_daily(brand, from, to, region, platform) reads the prompt-grain
-- rollups (insights_prompt_daily, insights_competitor_prompt_daily) for the
-- UTC days between the two, both included. A competitor is ahead on a prompt
-- when the answers name it and none names the brand, or when its average
-- place is better. An average place is position_count / sum_inv_position for
-- both sides, as ae_competitor_positions reads it (00142); to two decimals,
-- so rounding in the sums can't make a tie a lead.
--
-- Answers null for a brand the caller can't see. Function only: nothing is
-- stored or filled, so it applies in seconds.

create or replace function public.rival_leads_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to   date,
  p_region   text default null,
  p_platform text default null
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
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with brand as (
    select d.prompt_id,
           sum(coalesce(d.mention_answers, 0))  as named,
           sum(coalesce(d.position_count, 0))   as ranked,
           sum(coalesce(d.sum_inv_position, 0)) as inv
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day_from and p_day_to
      and (p_region is null or d.region = p_region)
      and (p_platform is null or d.platform = p_platform)
    group by d.prompt_id
  ),
  rival as (
    select c.competitor_id, c.prompt_id,
           sum(coalesce(c.mention_answers, 0))  as named,
           sum(coalesce(c.position_count, 0))   as ranked,
           sum(coalesce(c.sum_inv_position, 0)) as inv
    from public.insights_competitor_prompt_daily c
    where c.brand_id = p_brand_id
      and c.day between p_day_from and p_day_to
      and (p_region is null or c.region = p_region)
      and (p_platform is null or c.platform = p_platform)
    group by c.competitor_id, c.prompt_id
  ),
  leads as (
    select r.competitor_id, jsonb_agg(r.prompt_id order by r.prompt_id) as prompt_ids
    from rival r
    join brand b on b.prompt_id = r.prompt_id
    where r.named > 0
      and (b.named = 0
           or (r.inv > 0 and b.inv > 0
               and round(r.ranked / r.inv, 2) < round(b.ranked / b.inv, 2)))
    group by r.competitor_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'prompt_ids', l.prompt_ids)), '[]'::jsonb)
  into v_result
  from leads l
  join public.competitors c on c.id::text = l.competitor_id and c.brand_id = p_brand_id;

  return v_result;
end;
$$;

revoke all on function public.rival_leads_daily(uuid, date, date, text, text) from public, anon;
grant execute on function public.rival_leads_daily(uuid, date, date, text, text)
  to authenticated, service_role;

comment on function public.rival_leads_daily(uuid, date, date, text, text) is
  'Tracked Prompts › Competitor (00766): per tracked competitor, the prompts it is ahead of the brand on over the days: named where the brand is not, or with the better average place. Null for a brand the caller can''t see.';
