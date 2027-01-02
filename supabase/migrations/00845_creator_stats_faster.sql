-- ============================================================================
-- 00845: Influencers: the counts per person, faster
-- ============================================================================
-- citation_creator_stats (00838) went through each answer's competitors again
-- for every creator the answer cites, and once more for each platform's own
-- count, which never uses them. On a brand with tens of thousands of answers
-- a month that took most of the 8 seconds a signed-in person's query may
-- take, and the page opened late or not at all.
--
-- An answer's competitors are now read once, and not counted for the
-- platform groups (keys starting with "="). Everything else it returns is
-- as before. One function, no data touched.

set lock_timeout = '5s';

create or replace function public.citation_creator_stats(
  p_brand_id uuid,
  p_date_from timestamptz,
  p_date_to timestamptz,
  p_groups jsonb,
  p_with_prompts boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  with groups as materialized (
    select distinct g.key, i.value::bigint as url_id
    from jsonb_each(case when jsonb_typeof(p_groups) = 'object' then p_groups else '{}'::jsonb end) g,
    lateral jsonb_array_elements_text(
      case when jsonb_typeof(g.value) = 'array' then g.value else '[]'::jsonb end
    ) i
    where i.value ~ '^[0-9]{1,18}$'
  ),
  cited as materialized (
    select distinct g.key, c.prompt_result_id as rid
    from groups g
    join public.prompt_result_citations c on c.url_id = g.url_id and c.brand_id = p_brand_id
    where c.created_at >= p_date_from and c.created_at < p_date_to
  ),
  -- Each answer once, by its key: LIMIT 1 keeps the planner from starting at
  -- the brand's answers (00611).
  answers as materialized (
    select c.rid, r.named, r.prompt_id, r.model_used, r.rivals
    from (select distinct rid from cited) c
    cross join lateral (
      select coalesce(pr.mention_count, 0) > 0 as named,
             pr.prompt_id, pr.model_used, pr.competitor_mentions as rivals
      from public.prompt_results pr
      where pr.id = c.rid
        and pr.brand_id = p_brand_id
        and pr.platform <> 'chatgpt-shopping'
      limit 1
    ) r
  ),
  totals as (
    select c.key,
           count(*)::bigint as answers,
           (count(*) filter (where a.named))::bigint as named,
           count(distinct a.prompt_id)::bigint as prompts,
           array_agg(distinct a.model_used) filter (where a.model_used is not null) as models,
           mode() within group (order by p.topic_id) as topic_id
    from cited c
    join answers a on a.rid = c.rid
    left join public.prompts p on p.id = a.prompt_id
    group by c.key
  ),
  -- The competitors each answer names, read once however many creators it cites.
  rivals as (
    select c.key, n.id, count(*)::bigint as answers
    from cited c
    join (
      select a.rid, array(
        select distinct x.e ->> 'competitor_id'
        from jsonb_array_elements(
          case when jsonb_typeof(a.rivals) = 'array' then a.rivals else '[]'::jsonb end
        ) x(e)
        where coalesce((x.e ->> 'mention_count')::numeric, 0) > 0
          and x.e ->> 'competitor_id' is not null
      ) as ids
      from answers a
    ) r on r.rid = c.rid,
    lateral unnest(r.ids) n(id)
    where left(c.key, 1) <> '='
    group by c.key, n.id
  ),
  per_prompt as (
    select c.key, a.prompt_id, p.text,
           count(*)::bigint as answers,
           (count(*) filter (where a.named))::bigint as named,
           array_agg(distinct a.model_used) filter (where a.model_used is not null) as models
    from cited c
    join answers a on a.rid = c.rid
    join public.prompts p on p.id = a.prompt_id
    where p_with_prompts
    group by c.key, a.prompt_id, p.text
  )
  select coalesce(jsonb_object_agg(t.key, jsonb_build_object(
           'answers', t.answers,
           'named', t.named,
           'prompts', t.prompts,
           'models', coalesce(to_jsonb(t.models), '[]'::jsonb),
           'topic', (select tp.name from public.topics tp where tp.id = t.topic_id),
           'rivals', coalesce((
             select jsonb_object_agg(r.id, r.answers) from rivals r where r.key = t.key
           ), '{}'::jsonb),
           'prompt_list', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', pp.prompt_id, 'text', pp.text, 'answers', pp.answers,
                      'named', pp.named, 'models', coalesce(to_jsonb(pp.models), '[]'::jsonb)
                    ) order by pp.answers desc, pp.text)
             from per_prompt pp where pp.key = t.key
           ), '[]'::jsonb)
         )), '{}'::jsonb)
  into result
  from totals t;

  return result;
end;
$$;

reset lock_timeout;

notify pgrst, 'reload schema';
