-- ============================================================================
-- 00648: The monthly summary for people outside the workspace
-- ============================================================================
-- Settings › Notifications, "Send to people outside the workspace": a brand's
-- addresses (pulse_settings.recipients) that belong to no one in the
-- workspace may also get the brand's monthly summary (00647), when an Admin
-- or a Manager ticks it. They have no account, so notification_sends can't
-- keep their e-mail once: the brand's row keeps the month it last went to
-- them, claimed by the sender before it sends.
--
-- Schema only: two columns, a constant default and a null; no row changes.

alter table public.pulse_settings
  add column if not exists monthly_summary boolean not null default false,
  add column if not exists monthly_summary_sent text;

comment on column public.pulse_settings.monthly_summary is
  'Whether the brand''s outside recipients get its monthly summary (00648). Off until ticked.';
comment on column public.pulse_settings.monthly_summary_sent is
  'The month (YYYY-MM) the monthly summary last went to the outside recipients; null before any.';
