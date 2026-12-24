-- ============================================================================
-- 00621: the staff's log records the agency plans switch (agency PR 1)
-- ============================================================================
-- Ansvisor staff turn a workspace's agency plans on or off from the staff
-- Accounts page (/dashboard/admin/accounts): organizations.agency_plans
-- (00618), which shows Agency 10 and Agency 25 on its Billing to buy through
-- Stripe. Each switch is logged in staff_account_changes like the contract
-- plan changes, so its action check takes two more values:
-- 'agency_plans_turned_on' and 'agency_plans_turned_off' (details: before /
-- after { agency_plans }).
--
-- An agency plan bought in Billing needs no new column: it is the same
-- contract plan a staff assignment writes (plan 'enterprise', plan_overrides
-- the preset, contract_plan), opened by the server once Stripe says it is
-- paid, and Billing tells it apart by its Stripe price.
--
-- Schema only (CLAUDE.md rule 2): one check constraint replaced on a small
-- table, added NOT VALID and then validated, so no long lock is held.

alter table public.staff_account_changes
  drop constraint if exists staff_account_changes_action_check;

alter table public.staff_account_changes
  add constraint staff_account_changes_action_check
  check (action in (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off'
  )) not valid;

alter table public.staff_account_changes
  validate constraint staff_account_changes_action_check;

comment on column public.organizations.agency_plans is
  'Whether the workspace''s Billing offers the agency plans (Agency 10, Agency 25) to buy through Stripe. Set by Ansvisor staff from the staff Accounts page (logged in staff_account_changes); server only (00618, 00621).';

comment on table public.staff_account_changes is
  'Ansvisor staff''s changes to a workspace from the staff Accounts page: its contract plan, and its agency plans switch. Who, when, what (details: before / after). Service role only, read and insert (00618, 00621).';
