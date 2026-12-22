-- ============================================================================
-- 00647: "Monthly summary" in Settings › Notifications
-- ============================================================================
-- On the 1st of each month, one e-mail per brand with last month on one
-- screen (server/src/lib/notifications/monthly-summary-send.js): the
-- visibility score and place among rivals, AI visits and revenue, the
-- changes proven that month and the next goal. Each person can turn it off
-- in "Your e-mails", per brand, so the kinds a person may save (00554) gain
-- monthly_summary: on or off; on for Admins, off for others, until they save.
--
-- Schema only: the check is replaced on a small table, no row changes.

alter table public.notification_preferences
  drop constraint if exists notification_preferences_kind_check;

alter table public.notification_preferences
  add constraint notification_preferences_kind_check check (
    kind in (
      'daily_pulse',
      'traffic_digest',
      'visibility_threshold',
      'critical_action',
      'due_actions',
      'weekly_actions',
      'run_finished',
      'audit_finished',
      'score_dropped',
      'drafts_review',
      'ai_usage',
      'trial_tips',
      'monthly_summary'
    )
  );
