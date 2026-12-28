-- ============================================================================
-- 00757: which way of counting mentions a brand's stored answers have
-- ============================================================================
-- An answer's mentions are counted when it is saved. When the counting itself
-- changes (a mention counted once, Google AI Mode's sources left out), stored
-- answers keep the old counts, and every trend shows a step on the day of the
-- change. The server now counts each brand's last 90 days again after such a
-- change, in the background and brand by brand
-- (server/src/lib/mention-recount-fill.js), and notes here that it did, so a
-- restart goes on where the last one stopped.
--
-- One small table, written by the server only. Nothing is backfilled here; it
-- applies in seconds.

create table if not exists public.mention_recounts (
  brand_id   uuid primary key references public.brands(id) on delete cascade,
  -- MENTION_COUNT_VERSION of the counting the brand's answers were last read with.
  version    integer not null,
  counted_at timestamptz not null default now()
);

comment on table public.mention_recounts is
  'The version of the mention counting each brand''s stored answers were last counted with (00757). A brand without a row, or with a lower version, is counted again on the server''s next start. Server only.';

alter table public.mention_recounts enable row level security;
revoke all on public.mention_recounts from public, anon, authenticated;
grant select, insert, update, delete on public.mention_recounts to service_role;
