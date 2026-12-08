-- ============================================================================
-- 00588: "Trial tips" in Settings › Notifications
-- ============================================================================
-- The free trial's e-mails (server/src/lib/lifecycle-emails): a few during
-- the trial, the first on day 2 with the account's own 100 prompt ideas.
-- Each person can turn them off in "Your e-mails", so the kinds a person may
-- save (00554) gain trial_tips: on or off, for the workspace (brand_id null),
-- on by default.
--
-- Schema only: the check is replaced on a small table, no row changes.

alter table public.notification_preferences
  drop constraint if exists notification_preferences_kind_check;

alter table public.notification_preferences
  add constraint notification_preferences_kind_check check (
    kind in (
      'daily_pulse',
      'traffic_digest',
      'critical_action',
      'due_actions',
      'weekly_actions',
      'run_finished',
      'audit_finished',
      'score_dropped',
      'drafts_review',
      'ai_usage',
      'trial_tips'
    )
  );
