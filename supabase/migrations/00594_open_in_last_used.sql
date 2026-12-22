-- ============================================================================
-- 00594: Open Ansvisor in — Last used is the default
-- ============================================================================
-- Settings › Appearance › Open Ansvisor in (00572) now starts on Last used
-- (owner, 2026-12-09): a new person lands in the Workspace until they have
-- been in Chat, then where they were last. Before, it started on Workspace.
--
-- Schema only: the column's default changes, no row does. Everyone whose
-- row was written before keeps what it holds ('workspace' unless they
-- picked another), so nobody's landing changes under them; a row written
-- from now on (a new person's first visit) starts on 'last'. The web's
-- DEFAULT_OPEN_IN (lib/chat/open-in.ts) is the same for a person with no
-- row yet.

alter table public.chat_user_prefs
  alter column open_in set default 'last';

comment on column public.chat_user_prefs.open_in is
  'Where a sign-in with no page asked for opens (Settings › Appearance): last (the default since 00594: last_mode, the Workspace before there is one), workspace (the person''s home among the areas) or chat (Chat Home).';
