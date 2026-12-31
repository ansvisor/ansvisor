-- ============================================================================
-- 00822: The simulated prompts to switch between, in short
-- ============================================================================
-- "What if?" goes from any simulated prompt to any other, not only within the
-- last run. One row for each prompt: its words, topic, countries and tags, and its
-- latest finished run's prediction on each platform. The results themselves
-- are read when a prompt is opened.
--
-- Schema only: one function over the brand's own predictions, which are
-- indexed by brand and run.

set lock_timeout = '3s';

create or replace function public.simulation_tried_prompts(p_brand_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with made as (
    select p.id, p.prompt_id, p.prompt_text, p.topic_id, p.stage, p.platform,
           coalesce(p.prompt_id::text, p.prompt_text) as key,
           rank() over (
             partition by coalesce(p.prompt_id::text, p.prompt_text)
             order by r.finished_at desc, r.id
           ) as nth
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
  ),
  latest as (
    select key,
           (array_agg(prompt_id))[1] as prompt_id,
           min(prompt_text) as prompt_text,
           (array_agg(topic_id))[1] as topic_id,
           min(stage) as stage,
           jsonb_object_agg(platform, id) as platforms
    from made
    where nth = 1
    group by key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', l.key,
           'text', l.prompt_text,
           'topic', case when t.id is null then null
                         else jsonb_build_object('id', t.id, 'name', t.name) end,
           'regions', coalesce(to_jsonb(q.regions), '[]'::jsonb),
           'tags', coalesce(to_jsonb(q.tags), '[]'::jsonb),
           'stage', l.stage,
           'platforms', l.platforms)
           order by t.name nulls last, l.prompt_text, l.key), '[]'::jsonb)
  from latest l
  left join public.topics t on t.id = l.topic_id
  left join public.prompts q on q.id = l.prompt_id
$$;

revoke all on function public.simulation_tried_prompts(uuid) from public, anon, authenticated;
grant execute on function public.simulation_tried_prompts(uuid) to service_role;

comment on function public.simulation_tried_prompts(uuid) is
  'Customer simulation (00822): each simulated prompt once, with its latest finished run''s prediction on each platform. For the API only.';

reset lock_timeout;

notify pgrst, 'reload schema';
