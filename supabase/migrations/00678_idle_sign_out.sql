-- ============================================================================
-- 00678: sign members out after a period of inactivity (#3486)
-- ============================================================================
-- An Admin of a workspace can have Ansvisor sign people out of the dashboard
-- after N minutes without activity (Settings › Team & access › Sign-in &
-- security). The browser keeps the timer; this column only holds the choice.
-- Null is off. The allowed values are the presets the card offers.
--
-- Schema only, applied in seconds: a nullable column with no default, so no
-- row is rewritten.

set lock_timeout = '5s';

alter table public.organizations
  add column if not exists idle_timeout_minutes integer;

alter table public.organizations
  drop constraint if exists organizations_idle_timeout_minutes_check;

alter table public.organizations
  add constraint organizations_idle_timeout_minutes_check
  check (idle_timeout_minutes is null or idle_timeout_minutes in (15, 30, 60, 120, 240, 480, 720))
  not valid;

alter table public.organizations
  validate constraint organizations_idle_timeout_minutes_check;

comment on column public.organizations.idle_timeout_minutes is
  'Sign people out of the dashboard after this many minutes without activity (#3486); null = off.';
