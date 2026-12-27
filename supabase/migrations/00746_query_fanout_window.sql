-- Prompts > Fan-outs: one window of a brand's fan-out, added up here.
--
-- The page read every answer of the range a thousand at a time, one page
-- after another, and counted them in the web app: about fifteen seconds for
-- seven days of a brand with 2,500 prompts, and past 50,000 answers the rest
-- was left out. This adds a window up where the answers are. The web app asks
-- for a range in short windows side by side and adds those together
-- (web/src/lib/fanout-windows.ts), so no call has the whole range to read.
--
-- Two lists, as rows without names, to stay small:
--   answers: [prompt id, platform, answers, answers that ran a search]
--   queries: [the search, answers that ran it, platforms, prompt ids]
-- A search is grouped as the web app does: spaces collapsed, trimmed, case
-- ignored; an answer that ran it twice counts once.
--
-- Null for a brand the caller can't open. A function only: no table, index
-- or data changes.
create or replace function public.query_fanout_window(
  p_brand_id  uuid,
  p_from      timestamptz,
  p_to        timestamptz default null,
  p_platforms text[] default null
)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
declare
  v_result json;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with
  answers as materialized (
    select pr.id, pr.prompt_id, pr.platform, pr.search_queries
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.created_at >= p_from
      and pr.created_at < coalesce(p_to, 'infinity'::timestamptz)
      and (p_platforms is null or pr.platform = any (p_platforms))
  ),
  searches as materialized (
    select a.id,
           a.prompt_id,
           coalesce(
             case when jsonb_typeof(it -> 'source_platform') = 'string'
                  then nullif(it ->> 'source_platform', '') end,
             a.platform
           ) as platform,
           btrim(regexp_replace(it ->> 'query', '\s+', ' ', 'g')) as query
    from answers a
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(a.search_queries) = 'array'
           then a.search_queries else '[]'::jsonb end
    ) it
    where jsonb_typeof(it) = 'object'
      and jsonb_typeof(it -> 'query') = 'string'
  ),
  by_query as (
    select min(query)         as query,
           count(distinct id) as answers,
           coalesce(array_agg(distinct platform) filter (where platform is not null), '{}')
                              as platforms,
           coalesce(array_agg(distinct prompt_id) filter (where prompt_id is not null), '{}')
                              as prompts
    from searches
    where query <> ''
    group by lower(query)
  ),
  by_prompt as (
    select a.prompt_id, a.platform, count(*) as answers, count(s.id) as searched
    from answers a
    left join (select distinct id from searches where query <> '') s on s.id = a.id
    group by a.prompt_id, a.platform
  )
  select json_build_object(
    'answers', coalesce(
      (select json_agg(json_build_array(prompt_id, platform, answers, searched)) from by_prompt),
      '[]'::json),
    'queries', coalesce(
      (select json_agg(json_build_array(query, answers, platforms, prompts)) from by_query),
      '[]'::json)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.query_fanout_window(uuid, timestamptz, timestamptz, text[])
  from public, anon;
grant execute on function public.query_fanout_window(uuid, timestamptz, timestamptz, text[])
  to authenticated, service_role;

comment on function public.query_fanout_window(uuid, timestamptz, timestamptz, text[]) is
  'A brand''s observed query fan-out over [p_from, p_to), per search and per prompt and platform (00746). Read by Prompts > Fan-outs.';
