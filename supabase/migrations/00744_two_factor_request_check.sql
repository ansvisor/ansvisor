-- ============================================================================
-- 00744: the two-factor check for the Data API (#3482)
-- ============================================================================
-- The app and the API server refuse a session that signed in with its
-- password alone when the person has an authenticator (web/src/lib/mfa/gate.ts).
-- This is the same rule for requests made to the Data API itself: a function
-- PostgREST can run before every request, in the request's transaction and
-- with its role, so tables, views and functions are all behind it.
--
-- This migration only adds the function: nothing calls it yet. 00745 turns it
-- on, in a release of its own.
--
-- Service role and signed-out requests carry no person (no `sub`) and pass at
-- once, and so does a session at aal2. Only an aal1 session costs a read, on
-- auth.mfa_factors' index on user_id.
--
-- Schema and functions only, applied in seconds.

create or replace function public.require_two_factor()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if v_claims ->> 'sub' is null or v_claims ->> 'aal' = 'aal2' then
    return;
  end if;

  if exists (
    select 1
      from auth.mfa_factors f
     where f.user_id = (v_claims ->> 'sub')::uuid
       and f.status = 'verified'
       and f.factor_type = 'totp'
  ) then
    -- PostgREST answers a PTxyz error with HTTP status xyz.
    raise sqlstate 'PT401' using
      message = 'mfa_required',
      hint = 'Enter the code from your authenticator app to continue.';
  end if;
end;
$$;

comment on function public.require_two_factor() is
  'Two-factor (00744): refuses a Data API request (401 mfa_required) whose person has a verified authenticator and whose session has not entered its code. Run by PostgREST before each request once pgrst.db_pre_request names it (00745).';

-- PostgREST calls it as the request's own role.
revoke all on function public.require_two_factor() from public;
grant execute on function public.require_two_factor() to anon, authenticated, service_role;
