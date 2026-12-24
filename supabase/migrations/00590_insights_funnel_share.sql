-- ============================================================================
-- 00590: Overview's "Share of funnel" card
-- ============================================================================
-- Your share of the brand mentions at each funnel stage, against the stage's
-- leader. A prompt's stage is its intent (prompt_volumes.intent, one row a
-- prompt), grouped in the web (lib/funnel-stages.ts): Learn, Compare and
-- Choose. This function returns the sums by intent; a prompt with no intent
-- yet comes back under a null intent.
--
-- Read from the prompt-grain rollups, as the topic heat map reads them
-- (insights_topic_competitors_daily, 00152 and 00434):
--   * the brand's mentions: insights_prompt_daily.total_mentions (00130),
--     NULL until refresh_insights_daily rewrites the day, so `complete` says
--     whether every row read has it;
--   * each live competitor's mentions: insights_competitor_prompt_daily.
--     mention_count (00098), the same counts the Share of voice card adds up.
-- The share of mentions is Share of voice's (lib/insights-kpis.ts): yours
-- over yours plus every competitor's. Deleted competitors are left out, as
-- the leaderboard and the heat map leave them out.
--
-- A topic is read through prompts.topic_id at read time (00164), so a prompt
-- moved to another topic takes its history along.
--
-- Security definer with can_access_brand (00388), as 00434 made the other
-- Insights functions: the service role reads any brand, a signed-in person
-- only a brand they can see. Nothing is written and no table changes.

create or replace function public.insights_funnel_share_daily(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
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
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with brand_prompts as (
    select p.id as prompt_id, pv.intent
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    left join public.prompt_volumes pv on pv.prompt_id = p.id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  brand_rows as (
    select bp.intent, d.prompt_id, d.answer_count, d.total_mentions
    from public.insights_prompt_daily d
    join brand_prompts bp on bp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to is null or d.day <= p_day_to)
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
  ),
  competitor_rows as (
    select bp.intent, c.id as competitor_id, cpd.mention_count
    from public.insights_competitor_prompt_daily cpd
    join brand_prompts bp on bp.prompt_id = cpd.prompt_id
    -- Live competitors only, like the leaderboard.
    join public.competitors c on c.id::text = cpd.competitor_id and c.brand_id = p_brand_id
    where cpd.brand_id = p_brand_id
      and (p_day_from is null or cpd.day >= p_day_from)
      and (p_day_to is null or cpd.day <= p_day_to)
      and (p_models is null or cpd.model_used = any (p_models))
      and (p_region is null or cpd.region = p_region)
  ),
  brand as (
    select intent,
           count(distinct prompt_id) as prompts,
           sum(answer_count)         as answers,
           sum(total_mentions)       as mentions
    from brand_rows
    group by intent
  ),
  competitor as (
    select intent, competitor_id, sum(mention_count) as mentions
    from competitor_rows
    group by intent, competitor_id
  ),
  -- Each intent's competitors, folded once and joined to its row below.
  competitor_lists as (
    select intent,
           jsonb_agg(jsonb_build_object(
             'competitor_id', competitor_id,
             'mentions',      mentions)) as competitors
    from competitor
    group by intent
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from brand_rows where total_mentions is null),
    'intents', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'intent',      b.intent,
                'prompts',     b.prompts,
                'answers',     b.answers,
                'mentions',    b.mentions,
                'competitors', coalesce(cl.competitors, '[]'::jsonb)))
       from brand b
       left join competitor_lists cl on cl.intent is not distinct from b.intent),
      '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

comment on function public.insights_funnel_share_daily(uuid, date, date, text[], text, uuid) is
  'Overview''s Share of funnel (00590): the brand''s and each live competitor''s mentions by prompt intent, from the prompt-grain rollups. Null for a brand the caller can''t see.';
