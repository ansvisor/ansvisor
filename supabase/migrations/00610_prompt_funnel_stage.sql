-- ============================================================================
-- 00610: Prompts — the funnel stage they were written for
-- ============================================================================
-- A prompt added from a suggestion, from "By topic" or from setup carries the
-- funnel stage it was written for (owner, 2026-12-11): learn (TOFU), compare
-- (MOFU) or choose (BOFU), as prompt_suggestions.funnel_stage (00608) has it.
-- Tracked Prompts' Stage column shows it until the prompt's volume analysis
-- reads its intent; that reading wins once it is in. Null for a prompt typed
-- in, imported or added before this.
--
-- Schema and functions only: one nullable column, no default, nothing
-- backfilled, so adding it touches no row. The check is added NOT VALID, so
-- the existing rows (all null) are not scanned; new and updated rows are
-- checked. The members' policies on prompts already cover the column.
--
-- import_prompts (00122, 00535) is the same, and also writes each row's
-- funnel_stage when it is one of the three; any other value, or none, is null.

alter table public.prompts
  add column if not exists funnel_stage text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'prompts_funnel_stage_check'
  ) then
    alter table public.prompts
      add constraint prompts_funnel_stage_check
      check (funnel_stage is null or funnel_stage in ('learn', 'compare', 'choose'))
      not valid;
  end if;
end $$;

comment on column public.prompts.funnel_stage is
  'The funnel stage the prompt was written for (learn, compare, choose), when it came from a staged suggestion, By topic or setup; null otherwise and before 00610.';

create or replace function public.import_prompts(
  p_prompt_set_id uuid,
  p_organization_id uuid,
  p_max_locations integer,
  p_rows jsonb,
  p_over_limit text default 'skip'
)
returns table (idx integer, id uuid, waiting boolean)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_used bigint;
  v_row jsonb;
  v_regions text[];
  v_cost integer;
  v_id uuid;
  v_over boolean := false;
begin
  if p_over_limit is null or p_over_limit not in ('skip', 'wait') then
    raise exception 'p_over_limit must be skip or wait' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('import_prompts:' || p_organization_id::text, 0));

  select coalesce(sum(u.locations), 0) into v_used
  from public.org_prompt_location_usage(p_organization_id) u;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_regions := array(select jsonb_array_elements_text(v_row -> 'regions'));
    -- Same unit as org_prompt_location_usage: one per region, minimum one.
    v_cost := greatest(coalesce(array_length(v_regions, 1), 0), 1);
    v_over := v_over or (p_max_locations <> -1 and v_used + v_cost > p_max_locations);
    exit when v_over and p_over_limit = 'skip';

    insert into public.prompts
      (prompt_set_id, text, category, topic_id, platforms, models, regions, is_active, waiting_since,
       funnel_stage)
    values (
      p_prompt_set_id,
      v_row ->> 'text',
      nullif(v_row ->> 'category', ''),
      nullif(v_row ->> 'topic_id', '')::uuid,
      array(select jsonb_array_elements_text(v_row -> 'platforms')),
      array(select jsonb_array_elements_text(v_row -> 'models')),
      v_regions,
      not v_over,
      case when v_over then now() end,
      -- The stage it was written for; none when absent or unknown (00610).
      case when v_row ->> 'funnel_stage' in ('learn', 'compare', 'choose')
        then v_row ->> 'funnel_stage' end
    )
    returning prompts.id into v_id;

    if not v_over then
      v_used := v_used + v_cost;
    end if;
    idx := (v_row ->> 'idx')::integer;
    id := v_id;
    waiting := v_over;
    return next;
  end loop;
end;
$$;

revoke all on function public.import_prompts(uuid, uuid, integer, jsonb, text) from public, anon;
grant execute on function public.import_prompts(uuid, uuid, integer, jsonb, text) to authenticated, service_role;

comment on function public.import_prompts(uuid, uuid, integer, jsonb, text) is
  'Bulk-inserts prompts [{idx, text, category, topic_id, platforms, models, regions, funnel_stage?}] in order under a per-organization advisory lock, up to p_max_locations tracked locations for the org (-1 = unlimited). Past the limit: p_over_limit ''skip'' (default) stops there, ''wait'' saves the rest waiting for a spot (inactive, waiting_since now; 00535). funnel_stage: learn, compare or choose, else null (00610). Returns (idx, id, waiting) for each saved row. PROMPT-005.';

notify pgrst, 'reload schema';
