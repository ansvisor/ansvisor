-- ============================================================================
-- 00608: Prompt suggestions — the funnel stage they were written for
-- ============================================================================
-- Prompt suggestions by funnel stage (owner, 2026-12-11): when a person asks
-- for new prompt suggestions, they may pick a stage of the buyer's funnel,
-- the same three the Visibility page filters by (web lib/funnel-stages.ts):
--
--   * learn   (TOFU): how-to, what-is and problem-solving questions
--   * compare (MOFU): comparisons and X vs Y questions
--   * choose  (BOFU): best-of and recommendation questions
--
-- or "balanced", a third of each. Each suggestion written for a stage keeps
-- it here, so the list can tag it and filter by it. Null for a suggestion
-- written without one: every suggestion from before this, and every refresh
-- where no stage is picked (the default, as before).
--
-- Schema only: one nullable column, no default, nothing backfilled. The
-- check is added NOT VALID, so the existing rows (all null) are not scanned;
-- new and updated rows are checked. Read and written by the API (service
-- role); the members' policies on prompt_suggestions already cover the row.

alter table public.prompt_suggestions
  add column if not exists funnel_stage text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'prompt_suggestions_funnel_stage_check'
  ) then
    alter table public.prompt_suggestions
      add constraint prompt_suggestions_funnel_stage_check
      check (funnel_stage is null or funnel_stage in ('learn', 'compare', 'choose'))
      not valid;
  end if;
end $$;

comment on column public.prompt_suggestions.funnel_stage is
  'The funnel stage the suggestion was written for (learn, compare, choose), when the person picked one; null otherwise and before 00608.';

notify pgrst, 'reload schema';
