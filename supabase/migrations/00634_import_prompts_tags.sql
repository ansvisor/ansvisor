-- ============================================================================
-- 00634: Bulk import — each row's custom tags
-- ============================================================================
-- Scale plan PR 10. Bulk import (PROMPT-005) reads an optional "Tags" column,
-- so a list of thousands of prompts keeps the tags it was sorted by.
-- import_prompts (00122, 00535, 00610) is the same, and also writes each
-- row's `tags` (an array of text, as prompts.tags has it since 00497); a row
-- without them gets the column's default, no tags.
--
-- Functions only: nothing is backfilled and no row is touched. Callers that
-- send no `tags` key (Chat, Generate by topic, older web builds) behave as
-- before.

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
       funnel_stage, tags)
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
        then v_row ->> 'funnel_stage' end,
      -- The row's custom tags (00634); none when absent.
      case when jsonb_typeof(v_row -> 'tags') = 'array'
        then array(select jsonb_array_elements_text(v_row -> 'tags'))
        else '{}'::text[] end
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
  'Bulk-inserts prompts [{idx, text, category, topic_id, platforms, models, regions, funnel_stage?, tags?}] in order under a per-organization advisory lock, up to p_max_locations tracked locations for the org (-1 = unlimited). Past the limit: p_over_limit ''skip'' (default) stops there, ''wait'' saves the rest waiting for a spot (inactive, waiting_since now; 00535). funnel_stage: learn, compare or choose, else null (00610). tags: text array, else none (00634). Returns (idx, id, waiting) for each saved row. PROMPT-005.';

notify pgrst, 'reload schema';
