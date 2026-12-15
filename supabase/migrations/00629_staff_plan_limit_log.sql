-- Custom limits, per account: Ansvisor staff set a hand-made Enterprise
-- contract's own limits (brands, prompts, AI platforms, team members,
-- domains per brand) from the staff Accounts page, in
-- organizations.plan_overrides, which they set with SQL until now (scale
-- PR 8). The column is there already, and guard_organization_server_columns
-- (00618) keeps it the server's: the page writes with the service role.
--
-- The staff's log (staff_account_changes, 00618) takes the new action,
-- 'plan_limit_changed', as 00625 added its own. Added NOT VALID, then
-- validated: the log is small, and every row it has is one of the earlier
-- actions.
--
-- Schema only (CLAUDE.md rule 2): no backfill; every account stays as it is.

ALTER TABLE public.staff_account_changes
  DROP CONSTRAINT IF EXISTS staff_account_changes_action_check;

ALTER TABLE public.staff_account_changes
  ADD CONSTRAINT staff_account_changes_action_check
  CHECK (action IN (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off',
    'brand_sentiment_turned_off',
    'brand_sentiment_turned_on',
    'brand_stopped',
    'brand_started',
    'account_stopped',
    'account_started',
    'plan_limit_changed'
  )) NOT VALID;

ALTER TABLE public.staff_account_changes
  VALIDATE CONSTRAINT staff_account_changes_action_check;
