-- ============================================================================
-- 00820: Which prompts a customer simulation was run for
-- ============================================================================
-- The set-up shows beside each prompt whether it was simulated and when, so
-- that nobody spends their allowance on the same one twice without meaning to.
-- A run that failed gives no result, so it doesn't count.
--
-- Schema only: one function over the brand's own predictions, which are
-- indexed by brand and run.

set lock_timeout = '3s';

create or replace function public.simulation_prompts_done(p_brand_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(d.prompt_id, d.at), '{}'::jsonb)
  from (
    select p.prompt_id, max(r.finished_at) as at
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
      and p.prompt_id is not null
    group by p.prompt_id
  ) d
$$;

revoke all on function public.simulation_prompts_done(uuid) from public, anon, authenticated;
grant execute on function public.simulation_prompts_done(uuid) to service_role;

comment on function public.simulation_prompts_done(uuid) is
  'Customer simulation (00820): when each prompt was last in a finished run. For the API only.';

reset lock_timeout;

notify pgrst, 'reload schema';
