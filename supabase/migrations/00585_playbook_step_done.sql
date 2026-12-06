-- Playbooks (Action Center): when a step was first seen done.
--
-- A step's done state is still worked out from the brand's data on every
-- read (00584). done_at only records the first time the playbook page found
-- it done, so the step's playbook_step_done event is sent once
-- (web/src/lib/actions/playbooks.ts recordPlaybookProgress). Nullable, no
-- backfill: steps already done are recorded on the next visit.

alter table public.brand_playbook_steps
  add column if not exists done_at timestamptz;

comment on column public.brand_playbook_steps.done_at is
  'When the playbook page first found the step done (its data shows it): the step''s playbook_step_done event is sent once. Done itself is never stored.';
