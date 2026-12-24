-- 00636: who the tracking alerts e-mail, kept with the staff Tracking health
-- page's other settings (00632) so staff change it there instead of on the
-- API server. Empty means the server's own list (TRACKING_ALERT_RECIPIENTS,
-- else HEALTH_REPORT_RECIPIENTS). Schema only: a column with a constant
-- default on a one-row table.

ALTER TABLE public.tracking_alert_settings
  ADD COLUMN IF NOT EXISTS alert_recipients text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(alert_recipients) <= 20);

COMMENT ON COLUMN public.tracking_alert_settings.alert_recipients IS
  'E-mail addresses the tracking alerts go to, set on the staff Tracking health page; empty uses the API server''s list (00636).';
