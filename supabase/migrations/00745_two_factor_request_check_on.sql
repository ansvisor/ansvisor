-- ============================================================================
-- 00745: turn on the two-factor check for the Data API (#3482)
-- ============================================================================
-- PostgREST runs public.require_two_factor() (00744) before every request.
--
-- It is tried first, as the role a request has: a mistake in it would refuse
-- every request, so anything unexpected stops this migration and leaves the
-- check off. A pre-request function somebody else set is never replaced.
--
-- To turn it off again at once:
--   alter role authenticator reset pgrst.db_pre_request;
--   notify pgrst, 'reload config';
--
-- Settings only, applied in seconds.

do $$
declare
  v_other text;
  v_person uuid;
  v_refused boolean := false;
begin
  select c into v_other
    from pg_catalog.pg_db_role_setting s, unnest(s.setconfig) c
   where s.setrole in (0, (select oid from pg_catalog.pg_roles where rolname = 'authenticator'))
     and c like 'pgrst.db_pre_request=%'
     and c not in ('pgrst.db_pre_request=', 'pgrst.db_pre_request=public.require_two_factor')
   limit 1;
  if v_other is not null then
    raise exception 'another pre-request function is set (%): call public.require_two_factor() from it instead', v_other;
  end if;

  select f.user_id into v_person
    from auth.mfa_factors f
   where f.status = 'verified' and f.factor_type = 'totp'
   limit 1;

  -- Signed out, the service role, and a person without an authenticator pass.
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform public.require_two_factor();
  set local role service_role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.require_two_factor();
  set local role authenticated;
  perform set_config('request.jwt.claims',
    '{"role":"authenticated","aal":"aal1","sub":"00000000-0000-0000-0000-000000000000"}', true);
  perform public.require_two_factor();

  -- A person with one passes with their code entered and is refused without.
  if v_person is not null then
    perform set_config('request.jwt.claims',
      json_build_object('role', 'authenticated', 'aal', 'aal2', 'sub', v_person)::text, true);
    perform public.require_two_factor();
    perform set_config('request.jwt.claims',
      json_build_object('role', 'authenticated', 'aal', 'aal1', 'sub', v_person)::text, true);
    begin
      perform public.require_two_factor();
    exception when sqlstate 'PT401' then
      v_refused := true;
    end;
    if not v_refused then
      raise exception 'public.require_two_factor() let a session without its code through';
    end if;
  end if;

  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

alter role authenticator set pgrst.db_pre_request = 'public.require_two_factor';

notify pgrst, 'reload config';
