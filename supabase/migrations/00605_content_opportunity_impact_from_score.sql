-- ============================================================================
-- 00605: a content opportunity's impact follows its score
-- ============================================================================
-- Content › Opportunities showed two ratings that could disagree: Impact,
-- which the model picked freely when it wrote the opportunity, and Score,
-- the 0–100 formula (opportunity-limits.js: demand, visibility gap,
-- competitor gap, intent). An opportunity scored 47 could read High and one
-- scored 71 Low. Impact is now read from the score, with the Action Center's
-- priority cut-offs: 75 and up High, 50 and up Medium, below 50 Low
-- (server/src/lib/opportunity-limits.js impactOfScore says the same).
--
-- A trigger keeps every writer in step: the generator, a merge, a task sent
-- from the Action Center, the demo. A row without a score keeps its impact.
--
-- Rows written before this are put right by the server on start, brand by
-- brand (opportunity-impact-fill.js), through the two functions below. No
-- backfill here (CLAUDE.md rule 2): functions and a trigger only.

create or replace function public.content_opportunity_impact(p_score numeric)
returns text
language sql
immutable
as $$
  -- Rounded first, as the page shows the score: 74.6 reads 75, so High.
  select case
    when round(p_score) >= 75 then 'high'
    when round(p_score) >= 50 then 'medium'
    else 'low'
  end
$$;

create or replace function public.content_opportunities_impact_from_score()
returns trigger
language plpgsql
as $$
begin
  if new.opportunity_score is not null then
    new.impact := public.content_opportunity_impact(new.opportunity_score);
  end if;
  return new;
end
$$;

drop trigger if exists content_opportunities_impact_from_score on public.content_opportunities;
create trigger content_opportunities_impact_from_score
  before insert or update of opportunity_score, impact on public.content_opportunities
  for each row execute function public.content_opportunities_impact_from_score();

-- The brands that still have an opportunity whose impact isn't its score's:
-- what the start-up fill works through. Empty once every row is in step.
create or replace function public.content_opportunity_impact_brands_left()
returns setof uuid
language sql
stable
as $$
  select distinct co.brand_id
  from public.content_opportunities co
  where co.opportunity_score is not null
    and co.impact is distinct from public.content_opportunity_impact(co.opportunity_score)
$$;

-- One brand's rows put in step; answers how many changed. Idempotent: a
-- second call changes none. updated_at is left alone, so a dismissed
-- opportunity's block (DISMISSED_BLOCK_DAYS) runs from when it was dismissed.
create or replace function public.fill_content_opportunity_impact(p_brand uuid)
returns integer
language sql
volatile
as $$
  with changed as (
    update public.content_opportunities co
    set impact = public.content_opportunity_impact(co.opportunity_score)
    where co.brand_id = p_brand
      and co.opportunity_score is not null
      and co.impact is distinct from public.content_opportunity_impact(co.opportunity_score)
    returning 1
  )
  select count(*)::integer from changed
$$;

revoke all on function public.content_opportunity_impact_brands_left() from public, anon, authenticated;
grant execute on function public.content_opportunity_impact_brands_left() to service_role;
revoke all on function public.fill_content_opportunity_impact(uuid) from public, anon, authenticated;
grant execute on function public.fill_content_opportunity_impact(uuid) to service_role;
