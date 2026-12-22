-- ============================================================================
-- 00643: Akamai DataStream 2 for AI bot traffic (#2165)
-- ============================================================================
-- Akamai DataStream 2 posts JSON log lines to /bots/ingest from a custom HTTPS
-- destination. DataStream won't send a custom Authorization header, so the
-- connection's secret arrives as the password of Basic authentication. Its
-- records are read by server/src/lib/bot-log-formats.js; the existing
-- verification pipeline still checks the user agent and published source IP
-- ranges before storage.

alter table public.ai_bot_connections
  drop constraint if exists ai_bot_connections_kind_check;
alter table public.ai_bot_connections
  add constraint ai_bot_connections_kind_check check (
    kind in (
      'cloudflare_worker', 'cloudflare_logpush', 'vercel_drain',
      'log_webhook', 'log_upload', 'fastly_log_stream', 'netlify_log_drain',
      'akamai_datastream'
    )
  );

notify pgrst, 'reload schema';
