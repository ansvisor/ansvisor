-- ============================================================================
-- 00603: how many days each tracked prompt has answers on, per platform
-- ============================================================================
-- Content › Opportunities and Plan show a brand's first week as a preview
-- and firm the ranking up once every tracked prompt × platform has answers on
-- seven days (server/src/lib/brand-answer-days.js). The Action Center's data
-- maturity reads the same count.
--
-- Read from the Insights rollups (00066), as brand_prompt_opportunity_metrics
-- is: one row per prompt, engine and day. The answer is one jsonb array, so a
-- brand with thousands of prompt × platform pairs isn't cut at PostgREST's
-- row cap. Models and regions of one platform count as that platform.
--
-- A function only (CLAUDE.md rule 2): no table, no backfill. STABLE: it reads.

create or replace function public.brand_prompt_answer_days(
  p_brand_id uuid,
  p_since date
)
returns jsonb
language sql
stable
set search_path = public
set jit to 'off'
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'prompt_id', d.prompt_id,
    'platform', d.platform,
    'days', d.days
  )), '[]'::jsonb)
  from (
    select prompt_id, platform, count(distinct day)::int as days
    from insights_prompt_daily
    where brand_id = p_brand_id and day >= p_since and platform is not null
    group by prompt_id, platform
  ) d;
$$;

revoke all on function public.brand_prompt_answer_days(uuid, date) from public, anon, authenticated;
grant execute on function public.brand_prompt_answer_days(uuid, date) to service_role;

comment on function public.brand_prompt_answer_days(uuid, date) is
  'Distinct answer days per prompt and platform since p_since, from insights_prompt_daily (brand-answer-days.js).';
