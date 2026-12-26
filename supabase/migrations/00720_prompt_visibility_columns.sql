-- Every prompt's Visibility figures in one read, for a chosen date range.
--
-- prompt_visibility_summaries (00025, 00434) gives a row per prompt, and
-- PostgREST returns 1,000 rows a request, each one running the whole sum
-- again: 11 runs for 10,000 prompts, one after the other. Tracked Prompts on
-- any range but its stored 30 days, its location columns and the Topics map
-- all waited for them.
--
-- prompt_visibility_summaries_columns gives the same rows as one JSON value,
-- an array per column (as 00716 does), so the sum runs once. The rows are
-- prompt_visibility_summaries' own, so the figures and who may read them are
-- its own too; it stays for a web app deployed before this.
--
-- A function only: no table, index or data changes.

create or replace function public.prompt_visibility_summaries_columns(
  p_brand_id  uuid,
  p_date_from timestamptz default null,
  p_date_to   timestamptz default null,
  p_region    text        default null
)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set jit to 'off'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return (
    select json_build_object(
      'prompt_id',              coalesce(json_agg(s.prompt_id), '[]'::json),
      'avg_visibility',         coalesce(json_agg(s.avg_visibility), '[]'::json),
      'avg_visibility_visible', coalesce(json_agg(s.avg_visibility_visible), '[]'::json),
      'total_mentions',         coalesce(json_agg(s.total_mentions), '[]'::json),
      'total_citations',        coalesce(json_agg(s.total_citations), '[]'::json),
      'runs',                   coalesce(json_agg(s.runs), '[]'::json),
      'visible_runs',           coalesce(json_agg(s.visible_runs), '[]'::json),
      'mention_answers',        coalesce(json_agg(s.mention_answers), '[]'::json),
      'citation_answers',       coalesce(json_agg(s.citation_answers), '[]'::json),
      'position_factor',        coalesce(json_agg(s.position_factor), '[]'::json),
      'last_run_at',            coalesce(json_agg(s.last_run_at), '[]'::json)
    )
    from public.prompt_visibility_summaries(p_brand_id, p_date_from, p_date_to, p_region) s
  );
end;
$$;

comment on function public.prompt_visibility_summaries_columns(uuid, timestamptz, timestamptz, text) is
  'prompt_visibility_summaries'' rows as one JSON value with an array per column (00720), so a brand past 1,000 prompts takes one read. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.prompt_visibility_summaries_columns(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.prompt_visibility_summaries_columns(uuid, timestamptz, timestamptz, text) to authenticated, service_role;

notify pgrst, 'reload schema';
