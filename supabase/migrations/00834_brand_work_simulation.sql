-- ============================================================================
-- 00834: a brand isn't handed over while a simulation is under way
-- ============================================================================
-- move_brand_to_organization (00830) asks brand_work_running what keeps a
-- brand busy. This is 00830's function with one case more: a customer
-- simulation waiting or running. One silent for 10 minutes is over, as its
-- hold on the allowance is (00823).
-- A function only: applies in seconds.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.brand_work_running(p_brand_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.tracking_runs r
      where r.brand_id = p_brand_id and r.completed_at is null
        and r.started_at > now() - interval '3 hours'
    ) or exists (
      select 1 from public.cloro_pending_tasks c
      where c.brand_id = p_brand_id and c.submitted_at > now() - interval '3 hours'
    ) then 'tracking'
    when exists (
      select 1 from public.jobs j
      where j.brand_id = p_brand_id and j.status in ('waiting', 'active')
        and j.created_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.keyword_imports k
      where k.brand_id = p_brand_id and k.status in ('uploading', 'grouping', 'writing')
        and k.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.prompt_fills f
      where f.brand_id = p_brand_id and f.status = 'writing'
        and f.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.content_draft_queue q
      where q.brand_id = p_brand_id and q.status in ('preparing', 'waiting', 'writing')
        and q.updated_at > now() - interval '1 day'
    ) or exists (
      select 1 from public.chat_agent_runs a
      where a.brand_id = p_brand_id and a.status in ('queued', 'running')
        and a.queued_at > now() - interval '1 day'
    ) then 'jobs'
    when exists (
      select 1 from public.simulation_runs s
      where s.brand_id = p_brand_id and s.status in ('waiting', 'running')
        and s.beat_at > now() - interval '10 minutes'
    ) then 'simulation'
  end;
$$;

revoke all on function public.brand_work_running(uuid) from public, anon, authenticated;
grant execute on function public.brand_work_running(uuid) to service_role;

notify pgrst, 'reload schema';
