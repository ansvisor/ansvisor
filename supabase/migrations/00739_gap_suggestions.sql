-- ============================================================================
-- 00739: Prompt suggestions from visibility gaps
-- ============================================================================
-- Prompts › Suggestions › Find New Prompts can write a list from the brand's
-- gaps: tracked prompts whose answers keep naming its competitors and rarely
-- or never the brand (server/src/lib/gap-suggestions.js).
--
--   - prompt_suggestions.source gains 'gap'. Its source_data keeps the
--     tracked prompt, how many of its answers named competitors and the
--     brand, which competitors, and Google Trends' change when it's rising.
--   - gap_suggestion_candidates(): the brand's gaps in a window, widest
--     first. The daily rollup narrows the prompts to the ones that rarely
--     name the brand; only those prompts' answers are then read. Read by the
--     API only (service role).
--
-- A check and a function: schema only, applies in seconds. The check is
-- added NOT VALID and validated after, as 00683 did.

alter table public.prompt_suggestions drop constraint if exists prompt_suggestions_source_check;
alter table public.prompt_suggestions add constraint prompt_suggestions_source_check
  check (source = any (array['llm', 'heuristic', 'gsc', 'ga', 'catalog', 'business_hub', 'chatgpt', 'keyword_import', 'fanout', 'gap']))
  not valid;
alter table public.prompt_suggestions validate constraint prompt_suggestions_source_check;

comment on column public.prompt_suggestions.source is
  'Where the suggestion came from: llm, heuristic, gsc, ga, catalog, business_hub (00527), chatgpt (a ChatGPT follow-up question, #3530), keyword_import (00666), fanout (a search ChatGPT ran for a tracked prompt, 00683) or gap (a tracked prompt whose answers name competitors and not the brand, 00739).';

create or replace function public.gap_suggestion_candidates(
  p_brand_id uuid,
  p_since date,
  p_min_answers integer default 4,
  p_max_brand_share numeric default 0.2,
  p_min_rival_share numeric default 0.5,
  p_limit integer default 200
)
returns table (
  prompt_id uuid,
  prompt_text text,
  topic_id uuid,
  answers bigint,
  brand_answers bigint,
  rival_answers bigint,
  rivals text[],
  trends jsonb,
  trend_keyword text
)
language sql
stable
set search_path = public
as $$
  with quiet as (
    -- Active prompts answered on two days or more that rarely name the brand.
    select d.prompt_id
    from insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day >= p_since
    group by d.prompt_id
    having count(distinct d.day) >= 2
       and sum(d.answer_count) >= p_min_answers
       and sum(d.mention_answers) <= p_max_brand_share * sum(d.answer_count)
    order by sum(d.answer_count) desc, d.prompt_id
    limit 1000
  ),
  answer as (
    select r.id, r.prompt_id, coalesce(r.mention_count, 0) > 0 as brand, m.names
    from quiet q
    join prompt_results r on r.prompt_id = q.prompt_id
    cross join lateral (
      select array_agg(distinct c->>'name') as names
      from jsonb_array_elements(
        case when jsonb_typeof(r.competitor_mentions) = 'array' then r.competitor_mentions else '[]'::jsonb end
      ) c
      where jsonb_typeof(c->'mention_count') = 'number'
        and (c->>'mention_count')::numeric > 0
        and coalesce(c->>'name', '') <> ''
    ) m
    where r.brand_id = p_brand_id
      and r.created_at >= p_since::timestamp at time zone 'utc'
      and r.platform <> 'chatgpt-shopping'
  ),
  counted as (
    select a.prompt_id,
      count(*) as answers,
      count(*) filter (where a.brand) as brand_answers,
      count(*) filter (where a.names is not null) as rival_answers
    from answer a
    group by a.prompt_id
  ),
  gap as (
    select c.*
    from counted c
    where c.answers >= p_min_answers
      and c.brand_answers <= p_max_brand_share * c.answers
      and c.rival_answers >= p_min_rival_share * c.answers
  )
  select g.prompt_id, p.text, p.topic_id, g.answers, g.brand_answers, g.rival_answers,
    (
      select array_agg(x.name order by x.n desc, x.name)
      from (
        select n.name, count(*) as n
        from answer a cross join lateral unnest(a.names) n(name)
        where a.prompt_id = g.prompt_id
        group by n.name
        order by count(*) desc, n.name
        limit 3
      ) x
    ),
    d.trends, d.keyword
  from gap g
  join prompts p on p.id = g.prompt_id and p.is_active
  join prompt_sets s on s.id = p.prompt_set_id and s.brand_id = p_brand_id
  left join prompt_demand d on d.prompt_id = g.prompt_id
  order by (g.rival_answers - g.brand_answers)::numeric / g.answers desc, g.answers desc, g.prompt_id
  limit greatest(0, p_limit)
$$;

comment on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer) is
  'Find New Prompts › Gaps (00739): the brand''s active prompts whose answers since p_since name competitors in at least p_min_rival_share and the brand in at most p_max_brand_share of them, answered on two days or more, widest gap first, with the competitors named most and Google Trends as last read for the prompt. Service role only.';

revoke all on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer)
  from public, anon, authenticated;
grant execute on function public.gap_suggestion_candidates(uuid, date, integer, numeric, numeric, integer)
  to service_role;

notify pgrst, 'reload schema';
