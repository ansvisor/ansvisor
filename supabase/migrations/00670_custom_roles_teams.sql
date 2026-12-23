-- ============================================================================
-- 00670: Custom roles and teams (#3649), part 1: the schema
-- ============================================================================
-- Larger workspaces want finer control than the four built-in roles: who may
-- change prompts, run tracking, use the AI, publish, invite people or see the
-- bill, and teams that group people. This migration adds the tables and the
-- permission rule only. Nothing reads them yet and nothing changes for anyone:
-- every person keeps their built-in role, with no custom role and no team.
--
-- Schema and functions only: four new empty tables and one nullable column on
-- profiles (null for everyone). Nothing is backfilled.
--
--   * permission_catalogue(): the ten permissions of v1. The web mirrors the
--     list in lib/permissions.ts (a test compares them).
--       view      see dashboards, prompts, citations and reports (always on)
--       daily     Action Center work, writing in the Content Editor, Site Audit
--       prompts   add and edit prompts, topics and competitors
--       tracking  run tracking now, or stop a run
--       ai        generate suggestions, opportunities, briefs, Improve, tasks
--       drafts    briefs, schedules and CMS drafts
--       agents    create triggered agents
--       publish   publish and send external e-mail (always after a click)
--       members   invite people, change their role or team
--       billing   billing, plan, AI credit and storage packs
--     Admin-only settings (roles and teams, company sign-in and SCIM, Chat
--     policy, connections and keys, deleting a brand) are not permissions:
--     they stay with the Admin role and never go into a custom role.
--   * role_default_permissions(role): what each built-in role may do, as
--     Settings › Team & access › Roles & permissions shows it.
--   * custom_roles: a workspace's own roles. Each is built on a base role,
--     Manager or Analyst, and holds a subset of what the base may do, plus,
--     on a Manager base only, members and billing (server-side settings that
--     the server checks itself; they give no data access). The base stays
--     the person's profiles.role, so every row-level policy that reads the
--     role reads the base: a custom role never sees or changes more data
--     than its base. Never Admin: an Admin's settings stay the Admin's.
--   * profiles.custom_role_id: the person's custom role, of their own
--     workspace and on the base that is their role; null is the built-in
--     role. Set by the server only (the profile guard), cleared when the
--     person's role or workspace changes, or the role is deleted (on delete
--     set null: the person falls back to the base role).
--   * has_permission(permission, person): the rule, in one place. An Admin
--     has every permission; a person with a custom role has its permissions;
--     anyone else their built-in role's. Asking about someone else needs the
--     service role, as can_access_brand (00388).
--   * teams, team_members, team_brands: a workspace's teams, their people
--     (one team per person in v1: team_members' key is the person) and the
--     brands a team gives its people. ai_share_pct is the team's share of
--     the workspace's monthly AI usage; all teams together share at most
--     100%. Brand access and the AI share are not applied yet (later parts
--     of #3649): today's brand rule (can_access_brand) doesn't read teams.
--
-- Who reads: a workspace's people read its roles, teams and team members
-- (the Members list shows everyone's role and team); a team's brands are
-- read by the workspace's Admins and, of each brand, by whoever can see it.
-- Only the server writes (service role).
--
-- Plans (web/src/config/plans.ts, feature custom_roles): Enterprise, the
-- agency plans and self-host may create them. A workspace that leaves those
-- plans keeps its roles in force (a custom role only narrows its base, so
-- dropping it would widen what people may do); only editing is locked.

-- ─── The permissions ────────────────────────────────────────────────────────

create or replace function public.permission_catalogue()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array[
    'view', 'daily', 'prompts', 'tracking', 'ai',
    'drafts', 'agents', 'publish', 'members', 'billing'
  ]::text[];
$$;

comment on function public.permission_catalogue() is
  'Custom roles (00670): the permissions of v1, in display order. Mirrored by web/src/lib/permissions.ts.';

-- What each built-in role may do. Admin: everything. Manager: everything but
-- members and billing (Admin only today). Analyst and Agency partner: see
-- everything and do the daily work. An unknown role: nothing.
create or replace function public.role_default_permissions(p_role public.user_role)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_role::text
    when 'admin' then public.permission_catalogue()
    when 'manager' then array[
      'view', 'daily', 'prompts', 'tracking', 'ai', 'drafts', 'agents', 'publish'
    ]::text[]
    when 'analyst' then array['view', 'daily']::text[]
    when 'agency_partner' then array['view', 'daily']::text[]
    else array[]::text[]
  end;
$$;

comment on function public.role_default_permissions(public.user_role) is
  'Custom roles (00670): the permissions of a built-in role. Mirrored by web/src/lib/permissions.ts.';

-- The permissions a custom role on this base may hold: the base's own, and
-- on a Manager base also members and billing.
create or replace function public.custom_role_allowed_permissions(p_base public.user_role)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_base::text
    when 'manager' then public.role_default_permissions(p_base) || array['members', 'billing']::text[]
    when 'analyst' then public.role_default_permissions(p_base)
    else array[]::text[]
  end;
$$;

comment on function public.custom_role_allowed_permissions(public.user_role) is
  'Custom roles (00670): what a custom role on this base (manager or analyst) may hold. Mirrored by web/src/lib/permissions.ts.';

-- ─── custom_roles ───────────────────────────────────────────────────────────

create table if not exists public.custom_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 300),
  base_role public.user_role not null check (base_role in ('manager', 'analyst')),
  permissions text[] not null default array['view']::text[],
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Always sees: a role that can't see the workspace is no role.
  constraint custom_roles_view_check check ('view' = any (permissions)),
  -- Never more than its base allows, and never a permission v1 doesn't know.
  constraint custom_roles_permissions_check
    check (permissions <@ public.custom_role_allowed_permissions(base_role)),
  constraint custom_roles_permissions_size_check check (cardinality(permissions) <= 10)
);

-- One name once per workspace, whatever its case.
create unique index if not exists custom_roles_organization_name_key
  on public.custom_roles (organization_id, lower(btrim(name)));

comment on table public.custom_roles is
  'Custom roles (00670): a workspace''s own roles, each on a base role (manager or analyst) with a subset of what it may do. People hold one through profiles.custom_role_id. Read by the workspace''s people; written by the server.';

-- At most 20 per workspace (a guard against a runaway client; the server
-- says so first). Locks the workspace's roles so two inserts can't both pass.
create or replace function public.check_custom_roles_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('custom_roles:' || new.organization_id::text)
  );
  if (
    select count(*) from public.custom_roles r
    where r.organization_id = new.organization_id and r.id <> new.id
  ) >= 20 then
    raise exception 'custom_roles: a workspace has at most 20 custom roles'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists custom_roles_check_limit on public.custom_roles;
create trigger custom_roles_check_limit
  before insert on public.custom_roles
  for each row execute function public.check_custom_roles_limit();

-- A role keeps its workspace and its base: people hold it on that base, so a
-- new base is a new role. updated_at follows every change.
create or replace function public.guard_custom_role_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'custom_roles: a role stays in its workspace' using errcode = '42501';
  end if;
  if new.base_role is distinct from old.base_role then
    raise exception 'custom_roles: a role keeps its base role' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists custom_roles_guard_update on public.custom_roles;
create trigger custom_roles_guard_update
  before update on public.custom_roles
  for each row execute function public.guard_custom_role_update();

-- ─── profiles.custom_role_id ────────────────────────────────────────────────

alter table public.profiles
  add column if not exists custom_role_id uuid references public.custom_roles (id) on delete set null;

create index if not exists profiles_custom_role_id_idx
  on public.profiles (custom_role_id)
  where custom_role_id is not null;

comment on column public.profiles.custom_role_id is
  'Custom roles (00670): the person''s custom role, of their workspace and on the base that is their role; null = the built-in role. Set by the server; cleared when the role or workspace changes.';

-- 00388's guard, plus custom_role_id: a person's own update can't give
-- themself a custom role, or take theirs off.
create or replace function public.guard_profile_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;
  if new.role is distinct from old.role then
    raise exception 'profile role is managed server-side' using errcode = '42501';
  end if;
  if new.organization_id is distinct from old.organization_id
     and (
       old.organization_id is not null
       or new.organization_id is null
       or public.organization_has_other_members(new.organization_id, new.id)
     )
  then
    raise exception 'profile organization is managed server-side' using errcode = '42501';
  end if;
  if new.menu_shown is distinct from old.menu_shown
     or new.menu_hidden is distinct from old.menu_hidden
     or new.can_manage_menus is distinct from old.can_manage_menus
  then
    raise exception 'profile menu access is managed server-side' using errcode = '42501';
  end if;
  if new.brand_scope is distinct from old.brand_scope then
    raise exception 'profile brand access is managed server-side' using errcode = '42501';
  end if;
  if new.custom_role_id is distinct from old.custom_role_id then
    raise exception 'profile custom role is managed server-side' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- A new role or workspace ends the custom role: it belongs to the old
-- workspace, on the old base. Fires after the guard (triggers run in name
-- order), so the guard checks what the person asked for, not this reset.
-- An update that sets a matching custom role in the same statement keeps it.
create or replace function public.reset_profile_custom_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.custom_role_id is not null
     and new.custom_role_id is not distinct from old.custom_role_id
     and (
       new.role is distinct from old.role
       or new.organization_id is distinct from old.organization_id
     )
  then
    new.custom_role_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_reset_custom_role on public.profiles;
create trigger profiles_reset_custom_role
  before update of organization_id, role on public.profiles
  for each row execute function public.reset_profile_custom_role();

-- The custom role is the person's workspace's, on the base that is their
-- role. Runs last of the before triggers ("profiles_z…"), after the reset.
create or replace function public.check_profile_custom_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.custom_role_id is null then
    return new;
  end if;
  if not exists (
    select 1 from public.custom_roles r
    where r.id = new.custom_role_id
      and r.organization_id = new.organization_id
      and r.base_role = new.role
  ) then
    raise exception 'profiles: custom role % is not one of this workspace''s roles on base %',
      new.custom_role_id, new.role
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_zcheck_custom_role on public.profiles;
create trigger profiles_zcheck_custom_role
  before insert or update of custom_role_id, role, organization_id on public.profiles
  for each row execute function public.check_profile_custom_role();

-- ─── The rule ───────────────────────────────────────────────────────────────

-- May the person do this? An Admin: every permission. A custom role: its
-- permissions (the role is checked to be the person's workspace's, on their
-- role, as the trigger keeps it). Else the built-in role's. A person in no
-- workspace, or a permission v1 doesn't know: false. Asking about someone
-- else needs the service role (the API server, MCP, Chat); anyone else gets
-- false.
create or replace function public.has_permission(
  p_permission text,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_permission is null or p_user_id is null then false
    when not (p_permission = any (public.permission_catalogue())) then false
    when p_user_id is distinct from auth.uid()
      and coalesce(auth.role(), '') <> 'service_role' then false
    else coalesce((
      select case
        when p.role = 'admin' then true
        when p.custom_role_id is null then p_permission = any (public.role_default_permissions(p.role))
        else exists (
          select 1 from public.custom_roles r
          where r.id = p.custom_role_id
            and r.organization_id = p.organization_id
            and r.base_role = p.role
            and p_permission = any (r.permissions)
        )
      end
      from public.profiles p
      where p.id = p_user_id and p.organization_id is not null
    ), false)
  end;
$$;

revoke all on function public.has_permission(text, uuid) from public, anon;
grant execute on function public.has_permission(text, uuid) to authenticated, service_role;

comment on function public.has_permission(text, uuid) is
  'Custom roles (00670): whether the person (default: the caller) has the permission: every one for an Admin, their custom role''s, else their built-in role''s. Another person''s id only with the service role; false otherwise.';

-- ─── teams ──────────────────────────────────────────────────────────────────

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- 'all': every brand of the workspace; 'selected': team_brands' brands.
  brand_scope text not null default 'selected' check (brand_scope in ('all', 'selected')),
  -- The team's share of the workspace's monthly AI usage; null = none of its
  -- own (its people use what the teams leave).
  ai_share_pct numeric(5, 2) check (ai_share_pct is null or ai_share_pct between 0 and 100),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- For the composite keys of team_members and team_brands.
  unique (id, organization_id)
);

create unique index if not exists teams_organization_name_key
  on public.teams (organization_id, lower(btrim(name)));

comment on table public.teams is
  'Teams (00670): a workspace''s teams. brand_scope and team_brands give their people brands; ai_share_pct is their share of the monthly AI usage (all teams at most 100%). Read by the workspace''s people; written by the server.';

-- At most 50 teams a workspace, all their AI shares at most 100%. Locks the
-- workspace's teams so two writes can't both pass. A team stays in its
-- workspace. updated_at follows every change.
create or replace function public.check_team()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_shares numeric;
begin
  if tg_op = 'UPDATE' then
    if new.organization_id is distinct from old.organization_id then
      raise exception 'teams: a team stays in its workspace' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('teams:' || new.organization_id::text)
  );
  if tg_op = 'INSERT' and (
    select count(*) from public.teams t where t.organization_id = new.organization_id
  ) >= 50 then
    raise exception 'teams: a workspace has at most 50 teams' using errcode = '23514';
  end if;
  select coalesce(sum(t.ai_share_pct), 0) into v_shares
  from public.teams t
  where t.organization_id = new.organization_id and t.id <> new.id;
  if v_shares + coalesce(new.ai_share_pct, 0) > 100 then
    raise exception 'teams: the AI shares of a workspace''s teams add up to at most 100%%'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists teams_check on public.teams;
create trigger teams_check
  before insert or update on public.teams
  for each row execute function public.check_team();

-- ─── team_members ───────────────────────────────────────────────────────────

create table if not exists public.team_members (
  -- One team per person (v1).
  user_id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  team_id uuid not null,
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  foreign key (team_id, organization_id)
    references public.teams (id, organization_id) on delete cascade
);

create index if not exists team_members_team_id_idx on public.team_members (team_id);
create index if not exists team_members_organization_id_idx on public.team_members (organization_id);

comment on table public.team_members is
  'Teams (00670): who is in which team, one team per person. The person is in the row''s workspace (a trigger checks it); the row goes when they leave it. Read by the workspace''s people; written by the server.';

-- The person is in the row's workspace (the team's, by the composite key).
create or replace function public.check_team_member_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.user_id and p.organization_id = new.organization_id
  ) then
    raise exception 'team_members: person % is not in organization %', new.user_id, new.organization_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists team_members_check_organization on public.team_members;
create trigger team_members_check_organization
  before insert or update on public.team_members
  for each row execute function public.check_team_member_organization();

-- A person who leaves or moves workspace leaves their team. Security definer,
-- as 00388's forget_profile_member_brands: a person's own update (joining the
-- workspace they just created, in onboarding) fires it, and people can't
-- write team_members.
create or replace function public.forget_profile_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.team_members tm
  where tm.user_id = new.id
    and tm.organization_id is distinct from new.organization_id;
  return null;
end;
$$;

revoke all on function public.forget_profile_team() from public, anon, authenticated;

drop trigger if exists profiles_forget_team on public.profiles;
create trigger profiles_forget_team
  after update of organization_id on public.profiles
  for each row
  when (old.organization_id is distinct from new.organization_id)
  execute function public.forget_profile_team();

-- ─── team_brands ────────────────────────────────────────────────────────────

create table if not exists public.team_brands (
  team_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (team_id, brand_id),
  foreign key (team_id, organization_id)
    references public.teams (id, organization_id) on delete cascade
);

create index if not exists team_brands_brand_id_idx on public.team_brands (brand_id);
create index if not exists team_brands_organization_id_idx on public.team_brands (organization_id);

comment on table public.team_brands is
  'Teams (00670): the brands a Selected-brands team gives its people, of the team''s workspace (a trigger checks it). Read by the workspace''s Admins and, of each brand, by whoever can see it; written by the server.';

create or replace function public.check_team_brand_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.brands b
    where b.id = new.brand_id and b.organization_id = new.organization_id
  ) then
    raise exception 'team_brands: brand % is not in organization %', new.brand_id, new.organization_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists team_brands_check_organization on public.team_brands;
create trigger team_brands_check_organization
  before insert or update on public.team_brands
  for each row execute function public.check_team_brand_organization();

-- ─── Row-level security ─────────────────────────────────────────────────────
-- Reads as the header says; only the service role writes.

alter table public.custom_roles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_brands enable row level security;

revoke all on table public.custom_roles from anon, authenticated;
revoke all on table public.teams from anon, authenticated;
revoke all on table public.team_members from anon, authenticated;
revoke all on table public.team_brands from anon, authenticated;

grant select on table public.custom_roles to authenticated;
grant select on table public.teams to authenticated;
grant select on table public.team_members to authenticated;
grant select on table public.team_brands to authenticated;

grant all on table public.custom_roles to service_role;
grant all on table public.teams to service_role;
grant all on table public.team_members to service_role;
grant all on table public.team_brands to service_role;

drop policy if exists "custom_roles: workspace select" on public.custom_roles;
create policy "custom_roles: workspace select" on public.custom_roles
  for select to authenticated
  using (
    organization_id in (
      select p.organization_id from public.profiles p where p.id = auth.uid()
    )
  );

drop policy if exists "teams: workspace select" on public.teams;
create policy "teams: workspace select" on public.teams
  for select to authenticated
  using (
    organization_id in (
      select p.organization_id from public.profiles p where p.id = auth.uid()
    )
  );

drop policy if exists "team_members: workspace select" on public.team_members;
create policy "team_members: workspace select" on public.team_members
  for select to authenticated
  using (
    organization_id in (
      select p.organization_id from public.profiles p where p.id = auth.uid()
    )
  );

drop policy if exists "team_brands: admin or brand select" on public.team_brands;
create policy "team_brands: admin or brand select" on public.team_brands
  for select to authenticated
  using (
    organization_id in (
      select p.organization_id from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
    or brand_id in (select public.user_brand_ids())
  );
