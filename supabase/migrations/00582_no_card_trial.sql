-- ============================================================================
-- 00582: The free trial without a card
-- ============================================================================
-- A free trial can start without a card (web/src/lib/billing/no-card-trial.ts):
-- Stripe keeps the subscription trialing and cancels it at the trial's end
-- unless a card is added. Until then the workspace tracks less than the plan
-- (config/plans no-card limits). Five columns on organizations:
--   - trial_without_card: true while the trial runs with no card; the card
--     added sets it back to false, and the plan's own limits apply;
--   - no_card_trial_started_at: when such a trial started, kept for good, so
--     a workspace gets one, and a day's starts can be counted;
--   - no_card_trial_email: who started it (lowercased), kept for good, so the
--     same address, or a company's domain, doesn't get a second one;
--   - no_card_trial_card_at: when a card was saved to it. The trial keeps its
--     smaller limits (more is paid for, owner 2026-12-04) and Starter starts
--     on the saved card when the trial ends;
--   - no_card_trial_plan: the plan clicked to start it, starter or growth. A
--     Growth trial also tracks Google AI Overviews (owner, 2026-12-04).
--
-- Columns with a constant default or none, on a small table: applies in
-- seconds. Server only: a session can't set them (their own guard, as
-- 00546's columns).

alter table public.organizations
  add column if not exists trial_without_card boolean not null default false,
  add column if not exists no_card_trial_started_at timestamptz,
  add column if not exists no_card_trial_email text,
  add column if not exists no_card_trial_card_at timestamptz,
  add column if not exists no_card_trial_plan text
    check (no_card_trial_plan is null or no_card_trial_plan in ('starter', 'growth'));

comment on column public.organizations.trial_without_card is
  'Free trial without a card (00582): true while the trial runs with no card (smaller limits), false once a card is added or for any other workspace. Written by the billing routes and the Stripe webhook; server only.';
comment on column public.organizations.no_card_trial_started_at is
  'Free trial without a card (00582): when it started; kept after the trial, so a workspace has one, and the day''s starts are counted. Server only.';

comment on column public.organizations.no_card_trial_email is
  'Free trial without a card (00582): the address that started it, lowercased; kept after the trial, so the address or its company domain gets one. Server only.';

comment on column public.organizations.no_card_trial_card_at is
  'Free trial without a card (00582): when a card was saved to it; the trial keeps its smaller limits and Starter starts on the card at its end. Server only.';

comment on column public.organizations.no_card_trial_plan is
  'Free trial without a card (00582): the plan clicked to start it (starter or growth); a Growth trial also tracks Google AI Overviews. Server only.';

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
                            or new.no_card_trial_plan is not null))
     or (tg_op = 'UPDATE' and (new.trial_without_card is distinct from old.trial_without_card
                               or new.no_card_trial_started_at is distinct from old.no_card_trial_started_at
                               or new.no_card_trial_email is distinct from old.no_card_trial_email
                               or new.no_card_trial_card_at is distinct from old.no_card_trial_card_at
                               or new.no_card_trial_plan is distinct from old.no_card_trial_plan))
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists organizations_guard_no_card_trial_columns on public.organizations;

create trigger organizations_guard_no_card_trial_columns
  before insert or update on public.organizations
  for each row
  execute function public.guard_organization_no_card_trial_columns();

-- The day's no-card trials are counted by when they started.
create index if not exists organizations_no_card_trial_started_at_idx
  on public.organizations (no_card_trial_started_at)
  where no_card_trial_started_at is not null;

-- One no-card trial an address, or a company's domain.
create index if not exists organizations_no_card_trial_email_idx
  on public.organizations (no_card_trial_email)
  where no_card_trial_email is not null;
