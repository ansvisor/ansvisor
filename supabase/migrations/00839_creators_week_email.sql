-- Influencers, part 2: an e-mail choice for the people a brand follows.
--
-- notification_preferences gains creators_week: on Mondays, in the weekly
-- summary, the followed people and communities (brand_creators, 00838) whose
-- new piece AI answers cited. Off until a person turns it on, like the other
-- optional e-mails.

set lock_timeout = '5s';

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
      'monthly_summary',
      'change_alerts',
      'creators_week'
    )
  );

reset lock_timeout;

notify pgrst, 'reload schema';
