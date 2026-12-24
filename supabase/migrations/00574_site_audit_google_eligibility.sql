-- ============================================================================
-- 00574: Site Audit — Google AI Overviews & AI Mode eligibility
-- ============================================================================
-- Each audited page gets a group of Google's basics for AI Overviews and AI
-- Mode (the owner's spec, 2026-12-01): indexable, snippet allowed, Googlebot
-- can read the page, main text in the page's HTML, dates agree. It is shown
-- as its own section of the report and is never part of the page's score
-- or the 49 signals, so it lives beside them, not in audit_signal_results.
--
--   * google_eligibility: the group as the audit found it
--     (server lib/audit/google-eligibility.js): its checks, each with a
--     status, findings and fixes; the line that isn't a check; the main
--     text's hash and dateModified, which the page's next audit compares
--     with. "Mark fixed" reads the page again and writes it back with
--     `recheckedAt`. Null for an audit from before this, or one whose group
--     couldn't be worked out.
--
-- Schema only: one nullable column, no default, nothing backfilled; older
-- audits show no group until the page is audited again. Read and written
-- by the API (service role); the members' policies on site_audits (00017)
-- already cover the row.

alter table public.site_audits
  add column if not exists google_eligibility jsonb;

comment on column public.site_audits.google_eligibility is
  'Google AI Overviews & AI Mode eligibility (lib/audit/google-eligibility.js): checks with status, findings and fixes, the info line, the main-text hash and dateModified for the next audit; recheckedAt after Mark fixed. Not part of the score. Null before 00574.';

notify pgrst, 'reload schema';
