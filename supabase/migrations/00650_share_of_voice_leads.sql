-- ============================================================================
-- 00650: AI share of voice: on how many prompts each brand leads
-- ============================================================================
-- Visibility's Overview gets an AI share of voice card (owner's mockup,
-- 21 Dec 2026) whose leaderboard says, for the brand and each competitor,
-- on how many prompts it leads: the prompts whose answers name it more often
-- than any other tracked brand over the window. A tie leads for nobody.
--
--   * share_of_voice_leads_daily(brand, models, region, day_from, day_to, topic,
--     intents): read live from the prompt-grain rollups
--     (insights_prompt_daily, insights_competitor_prompt_daily), with the
--     filters the leaderboard's competitor_aggregates_daily takes. Live
--     competitors only. Security invoker: the rollups' row-level security
--     decides what the caller sees, as competitor_aggregates_daily.
--
-- Schema and functions only (CLAUDE.md rule 2): nothing is stored or filled.

create or replace function public.share_of_voice_leads_daily(
  p_brand_id uuid,
  p_models text[] default null,
  p_region text default null,
  p_day_from date default null,
  p_day_to date default null,
  p_topic_id uuid default null,
  p_intents text[] default null
)
returns jsonb
language sql
stable
set search_path to 'public'
set work_mem to '64MB'
as $$
  with filtered as (
    select case
             when p_topic_id is null and p_intents is null then null::uuid[]
             when p_intents is null then
               array(select p.id from public.prompts p where p.topic_id = p_topic_id)
             else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents)
           end as ids
  ),
  entity_prompts as (
    -- The brand's answers naming it, per prompt ('' stands for the brand).
    select ''::text as entity, d.prompt_id, sum(coalesce(d.mention_answers, 0)) as named
    from public.insights_prompt_daily d, filtered f
    where d.brand_id = p_brand_id
      and (f.ids is null or d.prompt_id = any (f.ids))
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
    group by d.prompt_id
    union all
    select cpd.competitor_id, cpd.prompt_id, sum(coalesce(cpd.mention_answers, 0))
    from public.insights_competitor_prompt_daily cpd
    join public.competitors c
      on c.id::text = cpd.competitor_id and c.brand_id = p_brand_id
    cross join filtered f
    where cpd.brand_id = p_brand_id
      and (f.ids is null or cpd.prompt_id = any (f.ids))
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
      and (p_day_from is null or cpd.day >= p_day_from)
      and (p_day_to is null or cpd.day <= p_day_to)
    group by cpd.competitor_id, cpd.prompt_id
  ),
  ranked as (
    select ep.entity, ep.prompt_id, ep.named,
           rank() over (partition by ep.prompt_id order by ep.named desc) as place,
           count(*) over (partition by ep.prompt_id, ep.named) as level
    from entity_prompts ep
    where ep.named > 0
  ),
  leads as (
    select r.entity, count(*)::integer as prompts
    from ranked r
    where r.place = 1 and r.level = 1
    group by r.entity
  )
  select jsonb_build_object(
    'brand', coalesce((select l.prompts from leads l where l.entity = ''), 0),
    'competitors', coalesce((
      select jsonb_object_agg(l.entity, l.prompts)
      from leads l
      where l.entity <> ''
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.share_of_voice_leads_daily(uuid, text[], text, date, date, uuid, text[])
  from public, anon;
grant execute on function public.share_of_voice_leads_daily(uuid, text[], text, date, date, uuid, text[])
  to authenticated, service_role;

comment on function public.share_of_voice_leads_daily(uuid, text[], text, date, date, uuid, text[]) is
  'AI share of voice (00650): on how many prompts the brand and each live competitor lead, the prompts whose answers name it more often than any other tracked brand over the window (a tie leads for nobody), from the prompt-grain rollups, with competitor_aggregates_daily''s filters. {brand, competitors: {id: prompts}}.';
