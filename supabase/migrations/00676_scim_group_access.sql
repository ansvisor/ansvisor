-- ============================================================================
-- 00676: SCIM Groups give team and role, #3483 part 7
-- ============================================================================
-- The identity provider pushes groups (00674's scim_groups and
-- scim_group_members) through /api/scim/v2/Groups. An Admin maps a group to a
-- team and a role (scim_group_mappings); its people get them:
--
--   * scim_apply_access(): for each identity given, the mapping of its
--     mapped group with the lowest priority number sets the role (and custom
--     role) and the team of everyone in the workspace who is that identity
--     (its account, and any account with its e-mail). No team in the mapping
--     means no team. Someone the mappings stop covering goes back to the role
--     for a first company sign-in (00639's default_role) and no team. People
--     never covered by a mapping are left as they are. The workspace's last
--     Admin is never moved off Admin.
--   * scim_identities.access_from_group: whether a mapping set the person's
--     access, so leaving every mapped group can undo it.
--   * scim_identity_at_sign_in() (00675) applies it when someone comes in.
--
-- Schema and functions only, applied in seconds: one new column on a new,
-- empty table.

set lock_timeout = '5s';

alter table public.scim_identities
  add column if not exists access_from_group boolean not null default false;

comment on column public.scim_identities.access_from_group is
  'SCIM (00676): a group mapping set this person''s team and role; when no mapped group covers them any more, they go back to the role for a first company sign-in and no team.';

-- ─── Applying the mappings ──────────────────────────────────────────────────

create or replace function public.scim_apply_access(
  p_organization_id uuid,
  p_identity_ids    uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identity public.scim_identities%rowtype;
  v_mapping  public.scim_group_mappings%rowtype;
  v_default  public.user_role;
  v_role     public.user_role;
  v_custom   uuid;
  v_team     uuid;
  v_person   record;
  v_changed  integer := 0;
  v_did      boolean;
  v_mapped   boolean;
begin
  perform pg_advisory_xact_lock(hashtext('scim_member:' || p_organization_id::text));

  select c.default_role into v_default
  from public.sso_connections c
  where c.organization_id = p_organization_id;

  for v_identity in
    select * from public.scim_identities i
    where i.organization_id = p_organization_id
      and i.id = any (coalesce(p_identity_ids, '{}'))
      and i.active
    for update
  loop
    select m.* into v_mapping
    from public.scim_group_mappings m
    join public.scim_group_members gm
      on gm.group_id = m.group_id and gm.organization_id = m.organization_id
    where m.organization_id = p_organization_id
      and gm.identity_id = v_identity.id
    order by m.priority
    limit 1;

    v_mapped := found;
    if v_mapped then
      v_role := v_mapping.role;
      v_custom := v_mapping.custom_role_id;
      v_team := v_mapping.team_id;
    elsif v_identity.access_from_group and v_default is not null then
      v_role := v_default;
      v_custom := null;
      v_team := null;
    else
      continue;
    end if;

    v_did := false;
    for v_person in
      select p.id, p.role, p.custom_role_id
      from public.profiles p
      left join auth.users u on u.id = p.id
      where p.organization_id = p_organization_id
        and (
          p.id = v_identity.user_id
          or (v_identity.email is not null and lower(u.email) = v_identity.email)
        )
      for update of p
    loop
      if v_person.role is distinct from v_role
         or v_person.custom_role_id is distinct from v_custom
      then
        if v_person.role = 'admin' and v_role <> 'admin' and not exists (
          select 1 from public.profiles o
          where o.organization_id = p_organization_id
            and o.role = 'admin'
            and o.id <> v_person.id
        ) then
          insert into public.scim_events (organization_id, event, outcome, reason, identity_id, user_id)
          values (p_organization_id, 'access_changed', 'skipped', 'last_admin', v_identity.id, v_person.id);
        else
          update public.profiles
          set role = v_role, custom_role_id = v_custom
          where id = v_person.id and organization_id = p_organization_id;
          v_did := true;
        end if;
      end if;

      if v_team is null then
        delete from public.team_members
        where user_id = v_person.id and organization_id = p_organization_id;
        v_did := v_did or found;
      elsif not exists (
        select 1 from public.team_members t
        where t.user_id = v_person.id and t.team_id = v_team
      ) then
        insert into public.team_members (user_id, organization_id, team_id)
        values (v_person.id, p_organization_id, v_team)
        on conflict (user_id) do update
          set team_id = excluded.team_id, organization_id = excluded.organization_id,
              added_by = null, added_at = now();
        v_did := true;
      end if;

      if v_did then
        insert into public.scim_events (organization_id, event, identity_id, user_id, group_id, detail)
        values (
          p_organization_id, 'access_changed', v_identity.id, v_person.id,
          case when v_mapped then v_mapping.group_id end,
          jsonb_build_object('role', v_role, 'custom_role_id', v_custom, 'team_id', v_team)
        );
        v_changed := v_changed + 1;
      end if;
    end loop;

    update public.scim_identities
    set access_from_group = v_mapped
    where id = v_identity.id and access_from_group is distinct from v_mapped;
  end loop;

  return v_changed;
end;
$$;

-- ─── A company sign-in (00675), now with the mappings ──────────────────────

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

  if p_link then
    if v_identity.user_id is null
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

    -- Their groups' team and role.
    perform public.scim_apply_access(p_organization_id, array[v_identity.id]);
  end if;
  return 'active';
end;
$$;

revoke all on function public.scim_apply_access(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.scim_apply_access(uuid, uuid[]) to service_role;
revoke all on function public.scim_identity_at_sign_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.scim_identity_at_sign_in(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
