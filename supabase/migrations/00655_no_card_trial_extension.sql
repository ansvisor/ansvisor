-- ============================================================================
-- 00655: The no-card trial's one-time extension
-- ============================================================================
-- The hybrid trial (owner, 2026-12-22): a trial without a card (00582) can be
-- extended once per workspace while it runs. An admin adds a card; the trial
-- runs 7 more days (14 in all) with larger limits (50 prompts on the
-- platforms of the plan chosen; config/plans NO_CARD_TRIAL.extension), and
-- the plan is charged on that card when it ends.
--
--   - no_card_trial_extended_at: when the extension was claimed. Set once,
--     kept for good: a workspace gets one extension, and the Stripe webhook's
--     retries never extend it twice (lib/billing/no-card-extend.ts).
--
-- A column with no default on a small table: applies in seconds. Server only,
-- in 00582's guard with the trial's other columns.

alter table public.organizations
  add column if not exists no_card_trial_extended_at timestamptz;

comment on column public.organizations.no_card_trial_extended_at is
  'No-card trial extension (00655): when a card extended the trial without a card by 7 days, with 50 prompts on the chosen plan''s platforms; once per workspace, kept for good. Server only.';

create or replace function public.guard_organization_no_card_trial_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if (tg_op = 'INSERT' and (new.trial_without_card is distinct from false
                            or new.no_card_trial_started_at is not null
                            or new.no_card_trial_email is not null
                            or new.no_card_trial_card_at is not null
                            or new.no_card_trial_plan is not null
                            or new.no_card_trial_extended_at is not null))
     or (tg_op = 'UPDATE' and (new.trial_without_card is distinct from old.trial_without_card
                               or new.no_card_trial_started_at is distinct from old.no_card_trial_started_at
                               or new.no_card_trial_email is distinct from old.no_card_trial_email
                               or new.no_card_trial_card_at is distinct from old.no_card_trial_card_at
                               or new.no_card_trial_plan is distinct from old.no_card_trial_plan
                               or new.no_card_trial_extended_at is distinct from old.no_card_trial_extended_at))
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
