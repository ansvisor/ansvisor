-- ============================================================================
-- 00572: Open Ansvisor in — where a person lands after signing in
-- ============================================================================
-- Settings › Appearance (the redesign, 2026-11-30) lets each person pick
-- where a sign-in opens while the new Chat is on: Chat Home, their home
-- among the areas (the Workspace), or the one of the two they used last.
--
--   * open_in: 'workspace' (the default: where everyone lands today),
--     'chat' or 'last'.
--   * last_mode: the mode the person was in last, 'chat' or 'workspace';
--     null until they have been in one. Read only for 'last'.
--
-- A link to a page (sign-in's ?next=), an invitation, onboarding and the
-- Workspace switch still open what they open today. Schema only: two
-- columns with constant defaults on a small table, no backfill. Behind
-- CHAT_AGENTIC: nothing reads them while the flag is off. The person reads
-- and writes their own row (00400's policies).

alter table public.chat_user_prefs
  add column if not exists open_in text not null default 'workspace'
    check (open_in in ('chat', 'workspace', 'last')),
  add column if not exists last_mode text
    check (last_mode in ('chat', 'workspace'));

comment on column public.chat_user_prefs.open_in is
  'Where a sign-in with no page asked for opens (Settings › Appearance): workspace (the default, the person''s home among the areas), chat (Chat Home) or last (last_mode).';
comment on column public.chat_user_prefs.last_mode is
  'The mode the person was in last, chat or workspace (null before either), for open_in = last.';
