-- ============================================================================
-- 00644: who took an action on, and when (unified work, PR 2)
-- ============================================================================
-- The Action Center Board splits today's New column in two: Suggested (made
-- by Ansvisor or an agent, no one has taken it yet) and To do (a person took
-- it on, or sent it themselves from Audit, Content, Prompts, Traffic or Chat).
-- These two columns record that step. Schema only and nullable: no backfill.
-- Rows from before this migration are read by a rule instead (an assignee, a
-- status past `new`, or a person-sent kind counts as taken), so old rows need
-- no write.

alter table public.actions
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_by uuid references public.profiles(id) on delete set null;

comment on column public.actions.accepted_at is
  'When a person took the action on (accepted a suggestion, or sent it themselves). Null: not recorded.';
comment on column public.actions.accepted_by is
  'The person who took the action on. Null: not recorded, or that person left.';
