-- ============================================================================
-- 00656: A catalog source's read in progress
-- ============================================================================
-- A product feed added in Settings › Integrations › Product catalog is read
-- in the background (POST /api/catalog/sources/:id/sync?background=1): a
-- large feed can take minutes, and the person may leave the page. The
-- source's row says a read is running, so the card can show it in any
-- browser and after a reload:
--
--   - sync_started_at: when the running read started; null when none runs.
--     Set by the API as a read starts and cleared when its outcome is
--     recorded (last_synced_at, last_status, last_counts). One left behind
--     by a server that stopped mid-read is overwritten by the next read; the
--     card treats one older than 15 minutes as no read.
--
-- A column with no default on a small table: applies in seconds. Members read
-- it through the table's existing select grant; only the API (service role)
-- writes it.

alter table public.catalog_sources
  add column if not exists sync_started_at timestamptz;

comment on column public.catalog_sources.sync_started_at is
  'Catalog read in progress (00656): when the running read started, null when none runs. Written by the API only.';
