-- ============================================================================
-- 00827: free days of customer simulation
-- ============================================================================
-- An Enterprise account made by hand has a few prompts to try customer
-- simulation, once, until Ansvisor staff say what it is
-- (server/src/config/simulation-access.js): no row in `simulation_allowances`
-- means just that, so none is written here. A row with 0 keeps it closed.
--
-- `free_from`: when staff opened it for free. Then `monthly_prompts` is a
-- number for all of its 14 days, not for a month. Null: a number a month.
--
-- Schema only.

set lock_timeout = '3s';

alter table public.simulation_allowances
  add column if not exists free_from timestamptz;

comment on column public.simulation_allowances.free_from is
  'When staff opened simulation for free, for 14 days (00827); monthly_prompts is then their whole number. Null: a number a month.';

reset lock_timeout;

notify pgrst, 'reload schema';
