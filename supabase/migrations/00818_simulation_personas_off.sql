-- ============================================================================
-- 00818: Which personas read a customer simulation
-- ============================================================================
-- The set-up lets a person leave some of the brand's personas out. Those left
-- out are kept, as '<audience id>:<persona id>', so a persona added later
-- reads without being picked.
--
-- Schema only: one column with a constant default, applied in milliseconds.

set lock_timeout = '5s';

alter table public.simulation_settings
  add column if not exists personas_off text[] not null default '{}'::text[];

comment on column public.simulation_settings.personas_off is
  'Personas left out of the next simulation (00818), as ''<audience id>:<persona id>''.';

notify pgrst, 'reload schema';
