-- ============================================================================
-- 00604: Site Audit — the page's outline, for its target prompts
-- ============================================================================
-- A page's report gets a Target prompts section (Action Center plan, PR 6,
-- 2026-12-10): the tracked prompts aimed at the page, each with whether the
-- page answers it (yes, partly or no) and where, and suggested prompts that
-- fit it. "Does it answer" is read from the page the audit already fetched,
-- so the audit keeps a small outline of it:
--
--   * page_outline: { v, sections: [{ level, heading, terms }], rest }
--     (server lib/audit/page-outline.js). The main content's sections in
--     order, each with its heading (null before the first one) and the word
--     stems of its heading and text; `rest` holds the stems found only
--     outside the main content (menus, footer). Stems and headings only,
--     never the page's text, and capped in size by the server. Null for an
--     audit from before this one, or a page whose content couldn't be read.
--
-- Schema only: one nullable column, no default, nothing backfilled. Older
-- audits list their target prompts the same and say "audit again" where the
-- answer column needs the outline. Read and written by the API (service
-- role); the members' policies on site_audits (00017) already cover the row.

alter table public.site_audits
  add column if not exists page_outline jsonb;

comment on column public.site_audits.page_outline is
  'Target prompts (lib/audit/page-outline.js): the main content''s sections, each with its heading and word stems, and the stems found only outside it; no page text. Null before 00604.';

notify pgrst, 'reload schema';
