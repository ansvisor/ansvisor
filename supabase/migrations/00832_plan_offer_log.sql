-- ============================================================================
-- 00832: staff set the plans a handed-over account may buy
-- ============================================================================
-- From the staff Accounts page a handed-over account is offered its own plans
-- and no other. The offer lives in organizations.plan_overrides (offer,
-- bought); this lets staff_account_changes log the change.
-- Schema only: applies in seconds.
-- ============================================================================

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
    'weekly_tracking_changed',
    'pitch_extended',
    'pitch_ended',
    'pitch_deleted',
    'prompt_writing_changed',
    'brand_moved_out',
    'brand_moved_in',
    'account_access_changed',
    'plan_offer_changed'
  )) not valid;

notify pgrst, 'reload schema';
