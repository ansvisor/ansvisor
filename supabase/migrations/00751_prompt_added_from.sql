-- ============================================================================
-- 00751: Where each tracked prompt was added from
-- ============================================================================
-- Prompts › Tracked gets an optional Source column and a filter: typed by
-- hand, imported, written for a topic, accepted from a suggestion (and which
-- data it came from), added in Chat or over MCP.
--
--   * prompts.added_from: { "source": "gsc", "detail"?: text, "count"?: int,
--     "kind"?: "category" | "product" }, written with the prompt. The names
--     are the web app's (web/src/lib/prompt-origin.ts); one it doesn't know
--     reads as no source. Null: added before this, or not known.
--     prompts.source_data (00525) stays what it is, the catalog category or
--     products that online-store plays and measurement read.
--
--   * import_prompts (00677's) also writes each row's `added_from`. Callers
--     that send none behave as before.
--
--   * brand_prompt_sources(brand): every prompt's source, for the column and
--     the filter, read only while one of them is on. A prompt without
--     added_from takes it from the suggestion it was accepted from
--     (prompt_suggestions.added_prompt_id), so older prompts need no
--     backfill. A suggestion made after the prompt says nothing about it and
--     is left out. The brand's suggestions are found by the index on
--     (brand_id, status, generated_at) (00048): no new index.
--
-- A column without a default and functions: nothing is backfilled, no row is
-- touched. The check is added not valid, then validated, so the table is
-- never held while its rows are read.

set lock_timeout = '5s';

alter table public.prompts
  add column if not exists added_from jsonb;

-- Admins and managers write prompts through their own rules (00001), so the
-- column checks itself: a small object naming a source.
alter table public.prompts drop constraint if exists prompts_added_from_check;
alter table public.prompts add constraint prompts_added_from_check check (
  added_from is null
  or (
    jsonb_typeof(added_from) = 'object'
    and octet_length(added_from::text) <= 2048
    -- coalesce: a check passes on null, so a missing source must read as no.
    and coalesce(added_from ->> 'source' ~ '^[a-z_]{2,32}$', false)
  )
) not valid;
alter table public.prompts validate constraint prompts_added_from_check;

comment on column public.prompts.added_from is
  'Where the prompt was added from (00751): {source, detail?, count?, kind?}, the names in web/src/lib/prompt-origin.ts. Null for a prompt added before 00751 or from an unknown source; brand_prompt_sources then reads the suggestion it was accepted from.';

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
  v_max integer := p_max_locations;
  v_brand uuid;
  v_pitch timestamptz;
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

  select b.id, b.pitch_expires_at
    into v_brand, v_pitch
  from public.prompt_sets ps
  join public.brands b on b.id = ps.brand_id
  where ps.id = p_prompt_set_id;

  if v_pitch is not null then
    -- A pitch (00677): its own active prompts against its own allowance.
    select count(*) into v_used
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = v_brand and p.is_active;
    v_max := public.pitch_prompt_cap();
  else
    select coalesce(sum(u.locations), 0) into v_used
    from public.org_prompt_location_usage(p_organization_id) u;
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_regions := array(select jsonb_array_elements_text(v_row -> 'regions'));
    if v_pitch is not null then
      v_regions := v_regions[1:1];
    end if;
    -- Same unit as org_prompt_location_usage: one per region, minimum one.
    v_cost := greatest(coalesce(array_length(v_regions, 1), 0), 1);
    v_over := v_over or (v_max <> -1 and v_used + v_cost > v_max);
    exit when v_over and p_over_limit = 'skip';

    insert into public.prompts
      (prompt_set_id, text, category, topic_id, platforms, models, regions, is_active, waiting_since,
       funnel_stage, tags, added_from)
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
        else '{}'::text[] end,
      -- Where it came from (00751); none when absent or not as the column's
      -- check takes it, so a source never stops a prompt from being saved.
      case when jsonb_typeof(v_row -> 'added_from') = 'object'
             and octet_length((v_row -> 'added_from')::text) <= 2048
             and coalesce(v_row -> 'added_from' ->> 'source' ~ '^[a-z_]{2,32}$', false)
        then v_row -> 'added_from' end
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

comment on function public.import_prompts(uuid, uuid, integer, jsonb, text) is
  'Bulk-inserts prompts [{idx, text, category, topic_id, platforms, models, regions, funnel_stage?, tags?, added_from?}] in order under a per-organization advisory lock, up to p_max_locations tracked locations for the org (-1 = unlimited); into a pitch project, up to pitch_prompt_cap() of its own, each in its first location (00677). Past the limit: p_over_limit ''skip'' (default) stops there, ''wait'' saves the rest waiting for a spot (inactive, waiting_since now; 00535). funnel_stage: learn, compare or choose, else null (00610). tags: text array, else none (00634). added_from: {source, ...} as prompts.added_from takes it, else null (00751). Returns (idx, id, waiting) for each saved row. PROMPT-005.';

create or replace function public.brand_prompt_sources(p_brand_id uuid)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return (
    with roster as (
      select p.id, p.added_from, p.created_at
      from public.prompt_sets s
      join public.prompts p on p.prompt_set_id = s.id
      where s.brand_id = p_brand_id
    ),
    accepted as (
      select distinct on (g.added_prompt_id)
             g.added_prompt_id, g.source, g.source_data, g.generated_at
      from public.prompt_suggestions g
      where g.brand_id = p_brand_id
        and g.status = 'added'
        and g.added_prompt_id is not null
      order by g.added_prompt_id, g.generated_at
    )
    select json_build_object(
      'id',                coalesce(json_agg(o.id), '[]'::json),
      'added_from',        coalesce(json_agg(o.added_from), '[]'::json),
      'suggestion_source', coalesce(json_agg(o.suggestion_source), '[]'::json),
      'suggestion_data',   coalesce(json_agg(o.suggestion_data), '[]'::json)
    )
    from (
      select r.id, r.added_from,
             a.source      as suggestion_source,
             a.source_data as suggestion_data
      from roster r
      left join accepted a
        on r.added_from is null
       and a.added_prompt_id = r.id
       and a.generated_at <= r.created_at
    ) o
  );
end;
$$;

comment on function public.brand_prompt_sources(uuid) is
  'Where each of a brand''s prompts was added from (00751), as one JSON value with an array per column: added_from, or for a prompt without it the source and source_data of the suggestion it was accepted from. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.brand_prompt_sources(uuid) from public, anon;
grant execute on function public.brand_prompt_sources(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
