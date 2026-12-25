-- ============================================================================
-- 00703: Site Audit — agent readiness level (#3832)
-- ============================================================================
-- How far an AI agent acting for a person gets from an audited page, in five
-- levels (reachable, findable, readable, usable, buyable). Shown as its own
-- card of the report and never part of the page's score, so it lives beside
-- the signals, not in audit_signal_results.
--
--   * agent_readiness: the level reached, how many levels apply, and each
--     level's checks with a status, a code and its values
--     (server lib/audit/agent-readiness.js). Null for an audit from before
--     this, or one whose level couldn't be worked out.
--
-- Schema only: one nullable column, no default, nothing backfilled; older
-- audits show no level until the page is audited again. Read and written by
-- the API (service role); the members' policies on site_audits (00017)
-- already cover the row.

alter table public.site_audits
  add column if not exists agent_readiness jsonb;

comment on column public.site_audits.agent_readiness is
  'Agent readiness (lib/audit/agent-readiness.js): the level reached, how many apply, and each level''s checks as codes and values. Not part of the score. Null before 00703.';

notify pgrst, 'reload schema';
