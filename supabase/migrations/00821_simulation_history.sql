-- ============================================================================
-- 00821: Every prompt a customer simulation was run for, a page at a time
-- ============================================================================
-- One row for each prompt, not for each run: the predictions of its latest
-- finished run, and when each of its runs finished. A deleted prompt keeps
-- its row by its words. Some brands track more than a thousand prompts, so
-- the list is searched and cut into pages here.
--
-- Schema only: one function over the brand's own predictions, which are
-- indexed by brand and run.

set lock_timeout = '3s';

create or replace function public.simulation_history(
  p_brand_id uuid,
  p_search   text,
  p_topic_id uuid,
  p_limit    integer,
  p_offset   integer
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with made as (
    select p.id, p.run_id, p.prompt_text, p.topic_id, r.finished_at,
           coalesce(p.prompt_id::text, p.prompt_text) as key
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
  ),
  runs as (
    select key, run_id, max(finished_at) as ran_at
    from made
    group by key, run_id
  ),
  prompts as (
    select key, count(*) as times, max(ran_at) as ran_at,
           (array_agg(run_id order by ran_at desc))[1] as run_id,
           jsonb_agg(ran_at order by ran_at desc) as dates
    from runs
    group by key
  ),
  latest as (
    select p.key, p.times, p.ran_at, p.dates,
           min(m.prompt_text) as prompt_text,
           (array_agg(m.topic_id))[1] as topic_id,
           jsonb_agg(m.id order by m.id) as ids
    from prompts p
    join made m on m.key = p.key and m.run_id = p.run_id
    group by p.key, p.times, p.ran_at, p.dates
  ),
  found as (
    select *
    from latest
    where (coalesce(p_search, '') = ''
           or strpos(lower(prompt_text), lower(p_search)) > 0)
      and (p_topic_id is null or topic_id = p_topic_id)
  ),
  page as (
    select *
    from found
    order by ran_at desc, prompt_text, key
    limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'topics', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name),
                      '[]'::jsonb)
      from public.topics t
      where t.id in (select l.topic_id from latest l)
    ),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'times', g.times, 'dates', g.dates, 'ids', g.ids)
               order by g.ran_at desc, g.prompt_text, g.key), '[]'::jsonb)
      from page g
    )
  )
$$;

revoke all on function public.simulation_history(uuid, text, uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.simulation_history(uuid, text, uuid, integer, integer)
  to service_role;

comment on function public.simulation_history(uuid, text, uuid, integer, integer) is
  'Customer simulation (00821): each simulated prompt once, with its latest finished run''s predictions and every run''s date. For the API only.';

reset lock_timeout;

notify pgrst, 'reload schema';
