-- ============================================================================
-- 00675: SCIM Users, #3483 part 6
-- ============================================================================
-- The identity provider adds, changes and removes a workspace's people
-- through /api/scim/v2/Users. Company sign-in (Supabase Auth SAML, 00639)
-- makes a person's account on their first sign-in, so a SCIM User is kept as
-- an identity first and tied to the account then:
--
--   * scim_identities.user_id may be empty until the person's first company
--     sign-in, or tied at once to a member of the workspace with the same
--     e-mail. The identity keeps the e-mail and the names the provider sent.
--   * scim_deactivate_identity(): the provider turned someone off (or deleted
--     them). Everyone in the workspace who is that identity (its account, and
--     any account with its e-mail) leaves the workspace at once and is signed
--     out; their work and history stay. Never the workspace's last Admin.
--   * scim_member_for_email(): the workspace's member with an e-mail, a
--     company sign-in account first.
--   * scim_identity_at_sign_in(): what the auth callback asks before letting
--     a company sign-in into the workspace: a turned-off identity keeps the
--     person out; an active one is tied to the account.
--
-- Schema and functions only, applied in seconds: 00674's tables are new and
-- empty when this runs.

set lock_timeout = '5s';

-- ─── scim_identities: before the first sign-in ──────────────────────────────

alter table public.scim_identities
  alter column user_id drop not null;

alter table public.scim_identities
  add column if not exists email text
    check (email is null or (email = lower(email) and char_length(email) between 3 and 320)),
  add column if not exists given_name text
    check (given_name is null or char_length(given_name) <= 256),
  add column if not exists family_name text
    check (family_name is null or char_length(family_name) <= 256);

create unique index if not exists scim_identities_email_key
  on public.scim_identities (organization_id, email) where email is not null;

comment on column public.scim_identities.user_id is
  'SCIM (00675): the account this identity is, once known: a workspace member with its e-mail when the provider created it, else the account of its first company sign-in. Null until then.';
comment on column public.scim_identities.email is
  'SCIM (00675): the identity''s work e-mail, lower case, on one of the workspace''s company sign-in domains.';

-- ─── The workspace's member with an e-mail ──────────────────────────────────

create or replace function public.scim_member_for_email(
  p_organization_id uuid,
  p_email           text
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.organization_id = p_organization_id
    and lower(u.email) = lower(p_email)
  order by u.is_sso_user desc nulls last, p.created_at
  limit 1;
$$;

-- ─── Turned off or deleted by the provider ──────────────────────────────────

-- Turns the identity off and takes everyone in the workspace who is it (its
-- account, and any account with its e-mail) out of the workspace, signed out.
-- With p_delete the identity goes as well. Refused, changing nothing, when
-- that would leave the workspace without an Admin. Returns
-- {found, removed, refused, signed_out}.
create or replace function public.scim_deactivate_identity(
  p_organization_id uuid,
  p_identity_id     uuid,
  p_delete          boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identity   public.scim_identities%rowtype;
  v_ids        uuid[];
  v_signed_out boolean := true;
begin
  -- One change to the workspace's people at a time.
  perform pg_advisory_xact_lock(hashtext('scim_member:' || p_organization_id::text));

  select * into v_identity
  from public.scim_identities i
  where i.id = p_identity_id and i.organization_id = p_organization_id
  for update;
  if not found then
    return jsonb_build_object('found', false);
  end if;

  select coalesce(array_agg(p.id), '{}') into v_ids
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.organization_id = p_organization_id
    and (
      p.id = v_identity.user_id
      or (v_identity.email is not null and lower(u.email) = v_identity.email)
    );

  if exists (
    select 1 from public.profiles p
    where p.id = any (v_ids) and p.role = 'admin'
  ) and not exists (
    select 1 from public.profiles p
    where p.organization_id = p_organization_id
      and p.role = 'admin'
      and not (p.id = any (v_ids))
  ) then
    insert into public.scim_events (organization_id, event, outcome, reason, identity_id, user_id)
    values (
      p_organization_id,
      case when p_delete then 'user_deleted' else 'user_deactivated' end,
      'skipped', 'last_admin', p_identity_id, v_identity.user_id
    );
    return jsonb_build_object('found', true, 'removed', 0, 'refused', 'last_admin');
  end if;

  update public.profiles
  set organization_id = null
  where id = any (v_ids) and organization_id = p_organization_id;

  -- Their author stays, no longer as them (as removing a member does).
  update public.content_authors
  set user_id = null
  where organization_id = p_organization_id and user_id = any (v_ids);

  -- Signed out everywhere. Where the auth schema can't be written, their
  -- access still ends with the workspace.
  if cardinality(v_ids) > 0 then
    begin
      delete from auth.sessions where user_id = any (v_ids);
    exception when insufficient_privilege or undefined_table then
      v_signed_out := false;
    end;
  end if;

  if p_delete then
    delete from public.scim_identities where id = p_identity_id;
  else
    update public.scim_identities
    set active = false, updated_at = now()
    where id = p_identity_id;
  end if;

  if p_delete or v_identity.active or cardinality(v_ids) > 0 then
    insert into public.scim_events (organization_id, event, identity_id, user_id, detail)
    values (
      p_organization_id,
      case when p_delete then 'user_deleted' else 'user_deactivated' end,
      case when p_delete then null else p_identity_id end,
      v_identity.user_id,
      jsonb_build_object('removed', cardinality(v_ids))
    );
  end if;

  return jsonb_build_object(
    'found', true,
    'removed', cardinality(v_ids),
    'signed_out', v_signed_out
  );
end;
$$;

-- ─── A company sign-in ──────────────────────────────────────────────────────

-- The workspace's identity for an account coming in through company
-- sign-in: its own, else one with its e-mail not yet tied to an account.
-- 'none' (no identity), 'active' or 'inactive'. With p_link, an active
-- identity not yet tied is tied to the account, and gives an account with no
-- name its names.
create or replace function public.scim_identity_at_sign_in(
  p_organization_id uuid,
  p_user_id         uuid,
  p_link            boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email    text;
  v_identity public.scim_identities%rowtype;
begin
  select lower(u.email) into v_email from auth.users u where u.id = p_user_id;

  select * into v_identity
  from public.scim_identities i
  where i.organization_id = p_organization_id
    and (
      i.user_id = p_user_id
      or (v_email is not null and i.email = v_email)
      or (v_email is not null and i.email is null and lower(i.user_name) = v_email)
    )
  order by (i.user_id = p_user_id) desc nulls last, i.created_at
  limit 1
  for update;
  if not found then
    return 'none';
  end if;
  if not v_identity.active then
    return 'inactive';
  end if;

  if p_link and v_identity.user_id is null
     and not exists (select 1 from public.scim_identities i where i.user_id = p_user_id)
  then
    update public.scim_identities
    set user_id = p_user_id, updated_at = now()
    where id = v_identity.id;

    update public.profiles
    set full_name = nullif(btrim(concat_ws(' ', v_identity.given_name, v_identity.family_name)), '')
    where id = p_user_id
      and organization_id = p_organization_id
      and coalesce(btrim(full_name), '') = '';

    insert into public.scim_events (organization_id, event, identity_id, user_id)
    values (p_organization_id, 'user_linked', v_identity.id, p_user_id);
  end if;
  return 'active';
end;
$$;

revoke all on function public.scim_member_for_email(uuid, text) from public, anon, authenticated;
grant execute on function public.scim_member_for_email(uuid, text) to service_role;
revoke all on function public.scim_deactivate_identity(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.scim_deactivate_identity(uuid, uuid, boolean) to service_role;
revoke all on function public.scim_identity_at_sign_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.scim_identity_at_sign_in(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
