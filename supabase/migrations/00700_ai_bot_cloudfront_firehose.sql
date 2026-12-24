-- ============================================================================
-- 00700: AWS CloudFront for AI bot traffic (#2166)
-- ============================================================================
-- CloudFront standard logging v2 sends JSON log lines to an Amazon Data
-- Firehose stream, whose HTTP endpoint destination posts them to /bots/ingest.
-- Firehose sends the connection's secret as the destination's access key, in
-- the X-Amz-Firehose-Access-Key header. Its records are read by
-- server/src/lib/bot-log-formats.js; the existing verification pipeline still
-- checks the user agent and published source IP ranges before storage.
-- Schema only: a check constraint swap on a small table.

alter table public.ai_bot_connections
  drop constraint if exists ai_bot_connections_kind_check;
alter table public.ai_bot_connections
  add constraint ai_bot_connections_kind_check check (
    kind in (
      'cloudflare_worker', 'cloudflare_logpush', 'vercel_drain',
      'log_webhook', 'log_upload', 'fastly_log_stream', 'netlify_log_drain',
      'akamai_datastream', 'cloudfront_firehose'
    )
  );

notify pgrst, 'reload schema';
