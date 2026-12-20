-- Playbooks (Action Center): a target the team sets for the goal.
--
-- The goal card shows a target from the brand's data (the share of the
-- next brand above it in the goal's questions, web/src/lib/playbooks/
-- target.ts). An admin or manager may set their own instead: kept here
-- with the goal it was set for, so a switch to another goal goes back to
-- the one from the data. Null is "use the data's". Nullable columns, no
-- backfill; the existing admin/manager update policy (00584) covers them.

alter table public.brand_playbooks
  add column if not exists target_value numeric(4, 1)
    check (target_value is null or (target_value > 0 and target_value <= 100)),
  add column if not exists target_option text
    check (target_option is null or target_option ~ '^[a-z_]{1,40}$'),
  add column if not exists target_set_by uuid references public.profiles(id) on delete set null,
  add column if not exists target_set_at timestamptz;

comment on column public.brand_playbooks.target_value is
  'The team''s target for the goal, a share in % (one decimal); null uses the one from the brand''s data.';
comment on column public.brand_playbooks.target_option is
  'The goal (option) target_value was set for: on another goal it is not shown.';
comment on column public.brand_playbooks.target_set_by is
  'Who set target_value.';
comment on column public.brand_playbooks.target_set_at is
  'When target_value was set.';
