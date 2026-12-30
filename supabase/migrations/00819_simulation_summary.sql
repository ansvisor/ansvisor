-- ============================================================================
-- 00819: What a customer simulation's results list of each prediction
-- ============================================================================
-- The results open on every prompt, topic, persona and own page of a run at
-- once. What they list is worked out with the prediction and kept beside it,
-- so opening them reads no answer and plays no customer again: the reasons,
-- each persona's part, the brand's own pages among the sources, and what the
-- answers say of the brand. Words and counts only.
--
-- Schema only: one column with a constant default, applied in milliseconds.
-- The table is empty so far: the feature is off everywhere.

set lock_timeout = '5s';

alter table public.simulation_predictions
  add column if not exists summary jsonb not null default '{}'::jsonb
    check (jsonb_typeof(summary) = 'object');

comment on column public.simulation_predictions.summary is
  'What the results list of it (00819, server lib/simulation/summary.js).';

notify pgrst, 'reload schema';
