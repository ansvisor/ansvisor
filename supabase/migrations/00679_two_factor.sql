-- ============================================================================
-- 00679: two-factor authentication (TOTP), #3482
-- ============================================================================
-- Supabase Auth keeps the authenticator apps themselves (auth.mfa_factors):
-- a person adds one in Settings › Profile, and signing in then asks for its
-- code (the session's aal2). This migration adds what Supabase doesn't have:
--
--   * mfa_recovery_codes: ten one-time codes a person saves when they turn
--     two-factor on, for when their phone isn't with them. Only the SHA-256
--     (hex) of each code is kept; the codes are shown once. Using one marks
--     it used and removes the person's authenticator, so they set it up
--     again on their new phone.
--   * organizations.require_mfa: an Admin's "Require two-factor for
--     everyone" (part 2 of #3482 reads and writes it). Off by default.
--     Written by the server alone, which checks the plan and that the Admin
--     has two-factor on first: a client update of it is refused.
--
-- Schema and functions only, applied in seconds: a new, empty table and a
-- column with a constant default (no table rewrite).

set lock_timeout = '5s';

-- ─── mfa_recovery_codes ─────────────────────────────────────────────────────

create table if not exists public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique (user_id, code_hash)
);

comment on table public.mfa_recovery_codes is
  'Two-factor (00679): a person''s one-time recovery codes. code_hash is the SHA-256 (hex) of the normalized code, which is never stored. used_at is set when one is used. Server only.';

alter table public.mfa_recovery_codes enable row level security;
revoke all on public.mfa_recovery_codes from anon, authenticated;

-- ─── organizations.require_mfa ──────────────────────────────────────────────

alter table public.organizations
  add column if not exists require_mfa boolean not null default false;

comment on column public.organizations.require_mfa is
  'Two-factor (00679): everyone in the workspace must sign in with an authenticator code; company sign-in (SSO) sessions pass with their own. Server only.';

create or replace function public.guard_organization_require_mfa()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if (tg_op = 'INSERT' and new.require_mfa is distinct from false)
     or (tg_op = 'UPDATE' and new.require_mfa is distinct from old.require_mfa)
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists organizations_guard_require_mfa on public.organizations;

create trigger organizations_guard_require_mfa
  before insert or update on public.organizations
  for each row
  execute function public.guard_organization_require_mfa();
