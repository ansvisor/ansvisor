-- ============================================================================
-- 00714: Sign-ins in the workspace's activity log (#3891)
-- ============================================================================
-- A sign-in is logged once, from the session's first dashboard page
-- (web/src/lib/activity-log/sign-in.ts), with the session's id as its
-- target. Two pages opening at once both find it missing: this index keeps
-- the first row and refuses the second. No row matches it yet, so it is
-- empty when made. The log stays append-only.

create unique index if not exists workspace_activity_log_sign_in_session_idx
  on public.workspace_activity_log (target_id)
  where action = 'sign_in.signed_in';
