-- ============================================================================
-- 00661: the staff's log names weekly tracking changes (#3639)
-- ============================================================================
-- Ansvisor staff can give weekly tracking (00659) to an account whose plan
-- doesn't have it, or take it from one, on the staff Accounts page
-- (organizations.weekly_tracking). Each change is logged with the account's
-- other staff changes, as 'weekly_tracking_changed', before and after
-- giving the override (null for the plan's).
--
-- Schema only, applied in seconds: the check is replaced and validated
-- apart from the lock (the table is a few hundred rows).

set lock_timeout = '5s';

alter table public.staff_account_changes
  drop constraint if exists staff_account_changes_action_check;

alter table public.staff_account_changes
  add constraint staff_account_changes_action_check
  check (action in (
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
    'plan_limit_changed',
    'automation_settings_changed',
    'daily_runs_changed',
    'sso_connected',
    'sso_changed',
    'sso_disconnected',
    'weekly_tracking_changed'
  )) not valid;

alter table public.staff_account_changes
  validate constraint staff_account_changes_action_check;

notify pgrst, 'reload schema';
