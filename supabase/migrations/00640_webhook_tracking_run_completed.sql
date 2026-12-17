-- ============================================================================
-- 00640: "data ready" webhook event (Scale PR 19)
-- ============================================================================
-- A brand's webhook may subscribe to `tracking_run.completed`, sent when its
-- full tracking run is stamped, so a pipeline pulls the day's answers from
-- the API without polling. Opt-in: existing webhooks keep their selection.
-- Schema only: a constraint and a comment, no data touched.

alter table public.webhook_configs
  drop constraint if exists webhook_configs_events_allowed;

alter table public.webhook_configs
  add constraint webhook_configs_events_allowed
  check (
    events <@ array[
      'opportunity.sent', 'daily_pulse.created', 'action_task.sent', 'content_draft.sent',
      'tracking_run.completed'
    ]::text[]
  );

comment on column public.webhook_configs.events is
  'Event types subscribed to by this webhook (opportunity.sent, daily_pulse.created, action_task.sent, content_draft.sent, tracking_run.completed). webhook.test is always sent by the test action and is not stored here.';

notify pgrst, 'reload schema';
