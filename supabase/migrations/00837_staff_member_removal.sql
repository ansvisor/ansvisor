-- ============================================================================
-- 00837: staff take a person out of an account
-- ============================================================================
-- For a person who left the company or whose login was taken over: from the
-- staff's account page, whichever account it is.
--
-- remove_account_member does it in one piece: the person leaves the account
-- and, with it, everything they could come back through ends: their API keys,
-- the apps they connected, and the invitations they sent or were sent that
-- nobody has accepted.
--
-- The last person out could still come back: a person with no workspace may
-- join one nobody is in, for the one they just made in setup. So a workspace
-- that has a brand of its own, or that staff took someone out of, is no longer
-- open to join that way. One just made in setup has neither.
-- Schema and functions only: applies in seconds.
-- ============================================================================

set lock_timeout = '5s';

-- ── 1. An account left empty isn't open to join ─────────────────────────────
-- As 00437 has it, with the two checks added. Its one caller is the guard on
-- profiles: true means this person can't join the workspace by themselves.
create or replace function public.organization_has_other_members(p_org uuid, p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    exists (
      select 1 from public.profiles p
      where p.organization_id = p_org and p.id <> p_except
    )
    or exists (
      select 1 from public.brands b
      where b.organization_id = p_org and not b.is_demo
    )
    or exists (
      select 1 from public.staff_account_changes c
      where c.organization_id = p_org and c.action = 'member_removed'
    )
  )
  and (pg_catalog.pg_trigger_depth() > 0 or (select auth.role()) = 'service_role');
$$;
revoke all on function public.organization_has_other_members(uuid, uuid) from public, anon;
grant execute on function public.organization_has_other_members(uuid, uuid) to authenticated, service_role;

-- ── 2. Taking a person out ──────────────────────────────────────────────────
-- Answers whether they were in the account.
create or replace function public.remove_account_member(
  p_organization_id uuid,
  p_user_id uuid,
  p_staff_email text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role text;
  v_email text;
  v_left integer;
begin
  select p.role::text into v_role
  from public.profiles p
  where p.id = p_user_id and p.organization_id = p_organization_id
  for update;
  if not found then
    return false;
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = p_user_id;

  -- First the log: from here on nobody joins the account by themselves.
  select count(*) into v_left
  from public.profiles p
  where p.organization_id = p_organization_id and p.id <> p_user_id;
  insert into public.staff_account_changes (organization_id, staff_email, action, details)
  values (
    p_organization_id, p_staff_email, 'member_removed',
    jsonb_build_object(
      'before', jsonb_build_object('user_id', p_user_id, 'role', v_role),
      'after', jsonb_build_object('members', v_left))
  );

  update public.profiles
  set organization_id = null
  where id = p_user_id and organization_id = p_organization_id;

  update public.api_keys
  set revoked_at = now()
  where user_id = p_user_id and revoked_at is null;

  update public.oauth_tokens t
  set revoked_at = now()
  from public.oauth_grants g
  where g.id = t.grant_id
    and g.user_id = p_user_id
    and g.organization_id = p_organization_id
    and t.revoked_at is null;
  update public.oauth_grants
  set revoked_at = now(), revoked_reason = 'member_left'
  where user_id = p_user_id
    and organization_id = p_organization_id
    and revoked_at is null;
  update public.oauth_codes
  set used_at = now()
  where user_id = p_user_id
    and organization_id = p_organization_id
    and used_at is null;

  update public.invitations i
  set status = 'revoked'
  where i.organization_id = p_organization_id
    and i.status = 'pending'
    and (i.invited_by = p_user_id or lower(i.email) = v_email);

  -- Their author page stays, no longer as them.
  update public.content_authors
  set user_id = null
  where organization_id = p_organization_id and user_id = p_user_id;

  return true;
end;
$$;

revoke all on function public.remove_account_member(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.remove_account_member(uuid, uuid, text) to service_role;

comment on function public.remove_account_member(uuid, uuid, text) is
  'Takes a person out of an account and ends their keys, connected apps and open invitations (00837). Ansvisor staff only, through the server.';

-- ── 3. The staff's log takes both changes ───────────────────────────────────
alter table public.staff_account_changes
  drop constraint if exists staff_account_changes_action_check;

alter table public.staff_account_changes
  add constraint staff_account_changes_action_check
  check (action in (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off',
    'brand_sentiment_turned_off',
    'brand_sentiment_turned_on',
    'brand_stopped',
    'brand_started',
    'account_stopped',
    'account_started',
    'plan_limit_changed',
    'automation_settings_changed',
    'daily_runs_changed',
    'sso_connected',
    'sso_changed',
    'sso_disconnected',
    'weekly_tracking_changed',
    'pitch_extended',
    'pitch_ended',
    'pitch_deleted',
    'prompt_writing_changed',
    'brand_moved_out',
    'brand_moved_in',
    'account_access_changed',
    'plan_offer_changed',
    'member_invited',
    'member_removed'
  )) not valid;

notify pgrst, 'reload schema';
