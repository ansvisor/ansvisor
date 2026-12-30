-- ============================================================================
-- 00811: What a workspace's prompts were asked today
-- ============================================================================
-- org_prompts_asked_today: the prompt locations a workspace's prompts were
-- asked in today (UTC, as "one answer a day" counts), for the limit on what
-- can be tracked at once on a plan without an on-demand run limit
-- (server/src/lib/on-demand-ceiling.js). Two numbers, no prompt in both:
--
--   * on_demand: prompts named by today's on-demand runs (jobs.data: the run's
--     promptIds, its one promptId, or `counted`, what a full run was measured
--     on), whether their answers are in or not, and deleted since or not;
--   * scheduled: every other prompt with an answer today, or a task on its way.
--
-- A prompt counts once however many platforms or times it was asked, in each
-- of its locations. The demo brand never counts.
--
-- A function only: no row is touched. It reads one day by the indexes on
-- (brand_id, created_at) and on the brand.

set lock_timeout = '5s';

create or replace function public.org_prompts_asked_today(p_organization_id uuid)
returns table (scheduled bigint, on_demand bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with today as (
    select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as start
  ),
  own_brands as (
    select b.id from public.brands b
    where b.organization_id = p_organization_id and not b.is_demo
  ),
  runs as (
    select j.data
    from public.jobs j
    where j.brand_id in (select id from own_brands)
      and j.type = 'tracking'
      and j.created_at >= (select start from today)
      and j.data @> '{"onDemand": true}'::jsonb
  ),
  named as (
    select distinct ids.id
    from runs r
    cross join lateral (
      select jsonb_array_elements_text(r.data -> 'promptIds') as id
      where jsonb_typeof(r.data -> 'promptIds') = 'array'
      union all
      select jsonb_array_elements_text(r.data -> 'counted')
      where jsonb_typeof(r.data -> 'counted') = 'array'
      union all
      select r.data ->> 'promptId'
    ) ids
    where ids.id is not null
  ),
  asked as (
    select r.prompt_id::text as id
    from public.prompt_results r
    where r.brand_id in (select id from own_brands)
      and r.created_at >= (select start from today)
    union
    select t.prompt_id::text
    from public.cloro_pending_tasks t
    where t.brand_id in (select id from own_brands)
      and t.submitted_at >= (select start from today)
  ),
  every_one as (
    select n.id, true as by_hand from named n
    union all
    select a.id, false from asked a
    where a.id is not null and not exists (select 1 from named n where n.id = a.id)
  ),
  counted as (
    -- A prompt deleted since counts as one location.
    select e.by_hand, greatest(coalesce(array_length(p.regions, 1), 0), 1) as locations
    from every_one e
    left join public.prompts p on p.id::text = e.id
  )
  select coalesce(sum(c.locations) filter (where not c.by_hand), 0)::bigint,
         coalesce(sum(c.locations) filter (where c.by_hand), 0)::bigint
  from counted c;
$$;

revoke all on function public.org_prompts_asked_today(uuid) from public, anon, authenticated;
grant execute on function public.org_prompts_asked_today(uuid) to service_role;

comment on function public.org_prompts_asked_today(uuid) is
  'The prompt locations a workspace''s prompts were asked in today (UTC), each prompt once (00811): on_demand for those today''s on-demand runs named, scheduled for the rest. Service role only.';

notify pgrst, 'reload schema';
