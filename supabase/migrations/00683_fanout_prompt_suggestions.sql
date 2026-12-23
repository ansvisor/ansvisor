-- ============================================================================
-- 00683: Prompt suggestions from ChatGPT's fan-out searches
-- ============================================================================
-- Prompts › Suggestions › Find New Prompts can bring in the web searches
-- ChatGPT ran while answering a brand's tracked prompts
-- (prompt_results.search_queries, 00021) as suggestions, as ChatGPT searched
-- them, with no model call (server/src/lib/fanout-suggestions.js).
--
--   - prompt_suggestions.source gains 'fanout'. Its source_data keeps the
--     search, how many answers ran it and the tracked prompts it ran for.
--   - fanout_suggestion_candidates(): the brand's ChatGPT searches in a
--     window, one row per search (case and spacing aside), most answers
--     first, with up to 20 of the prompts each ran for. Read by the API
--     only (service role).
--
-- A check and a function: schema only, applies in seconds. The check is
-- added NOT VALID and validated after, as 00666 did.

alter table public.prompt_suggestions drop constraint if exists prompt_suggestions_source_check;
alter table public.prompt_suggestions add constraint prompt_suggestions_source_check
  check (source = any (array['llm', 'heuristic', 'gsc', 'ga', 'catalog', 'business_hub', 'chatgpt', 'keyword_import', 'fanout']))
  not valid;
alter table public.prompt_suggestions validate constraint prompt_suggestions_source_check;

comment on column public.prompt_suggestions.source is
  'Where the suggestion came from: llm, heuristic, gsc, ga, catalog, business_hub (00527), chatgpt (a ChatGPT follow-up question, #3530), keyword_import (00666) or fanout (a search ChatGPT ran for a tracked prompt, 00683).';

create or replace function public.fanout_suggestion_candidates(
  p_brand_id uuid,
  p_since timestamptz,
  p_limit integer default 5000
)
returns table (
  query text,
  answers bigint,
  prompt_ids uuid[]
)
language sql
stable
set search_path = public
as $$
  with items as (
    select
      pr.id as result_id,
      pr.prompt_id,
      btrim(regexp_replace(it->>'query', '\s+', ' ', 'g')) as display
    from prompt_results pr
    cross join lateral jsonb_array_elements(pr.search_queries) it
    where pr.brand_id = p_brand_id
      and pr.created_at >= p_since
      and pr.platform like 'chatgpt%'
      and jsonb_typeof(pr.search_queries) = 'array'
      and it->>'query' is not null
  )
  select
    min(display) as query,
    count(distinct result_id) as answers,
    (array_agg(distinct prompt_id) filter (where prompt_id is not null))[1:20] as prompt_ids
  from items
  where display <> ''
  group by lower(display)
  order by count(distinct result_id) desc, min(display)
  limit least(greatest(coalesce(p_limit, 5000), 1), 5000);
$$;

revoke all on function public.fanout_suggestion_candidates(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fanout_suggestion_candidates(uuid, timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
