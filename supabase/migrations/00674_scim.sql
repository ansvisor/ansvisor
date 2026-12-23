-- ============================================================================
-- 00674: automatic provisioning (SCIM 2.0), #3483 part 5
-- ============================================================================
-- An Enterprise workspace with company sign-in (00639) can let its identity
-- provider (Okta, Microsoft Entra ID) add and remove its people, and put them
-- in teams and roles by group. The SCIM endpoints come in part 6 (Users) and
-- part 7 (Groups, group mappings, the sync log); this migration holds all of
-- the schema they use, and the token an Admin makes in Team & access:
--
--   * scim_tokens: the workspace's SCIM token. Only its SHA-256 (hex, of the
--     whole token) and its last four characters are kept; the token is shown
--     once. One token in use per workspace: replace_scim_token() stops the
--     old one in the same transaction, revoke_scim_token() stops it.
--   * scim_identities: a SCIM User, one per person (a person is in one
--     workspace): its userName and externalId as the identity provider sent
--     them, and whether it's active. A deactivated person leaves the
--     workspace; their identity stays, so reactivating brings them back.
--   * scim_groups, scim_group_members: the groups the provider pushes, and
--     their SCIM Users.
--   * scim_group_mappings: a group's team and role; someone in several mapped
--     groups gets the lowest priority number's.
--   * scim_events: what the provider asked for and what Ansvisor did, for the
--     sync log (Admins, 30 days). No e-mail address in it.
--
-- Schema and functions only, applied in seconds: new, empty tables. Every
-- table is written and read by the server alone (RLS on, no policies).

set lock_timeout = '5s';

-- ─── scim_tokens ────────────────────────────────────────────────────────────

create table if not exists public.scim_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  last_four text not null check (char_length(last_four) = 4),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null
);

-- One token in use per workspace.
create unique index if not exists scim_tokens_one_active_key
  on public.scim_tokens (organization_id) where revoked_at is null;

comment on table public.scim_tokens is
  'SCIM (00674): a workspace''s SCIM tokens. token_hash is the SHA-256 (hex) of the whole token, which is never stored; last_four shows which one it is. One in use (revoked_at null) per workspace. Server only.';

-- ─── scim_identities ────────────────────────────────────────────────────────

create table if not exists public.scim_identities (
  -- The SCIM User's id.
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- One identity per person: a person is in one workspace.
  user_id uuid not null unique references auth.users (id) on delete cascade,
  user_name text not null check (char_length(user_name) between 1 and 320),
  external_id text check (external_id is null or char_length(external_id) between 1 and 255),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create unique index if not exists scim_identities_user_name_key
  on public.scim_identities (organization_id, lower(user_name));
create unique index if not exists scim_identities_external_id_key
  on public.scim_identities (organization_id, external_id) where external_id is not null;

comment on table public.scim_identities is
  'SCIM (00674): a SCIM User, one per person: userName and externalId as the identity provider sent them, and whether it is active. A deactivated person leaves the workspace and keeps the row, so reactivating brings them back. Server only.';

-- ─── scim_groups and their members ──────────────────────────────────────────

create table if not exists public.scim_groups (
  -- The SCIM Group's id.
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 256),
  external_id text check (external_id is null or char_length(external_id) between 1 and 255),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create unique index if not exists scim_groups_display_name_key
  on public.scim_groups (organization_id, lower(btrim(display_name)));
create unique index if not exists scim_groups_external_id_key
  on public.scim_groups (organization_id, external_id) where external_id is not null;

comment on table public.scim_groups is
  'SCIM (00674): the groups a workspace''s identity provider pushes. Server only.';

create table if not exists public.scim_group_members (
  group_id uuid not null,
  identity_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (group_id, identity_id),
  foreign key (group_id, organization_id)
    references public.scim_groups (id, organization_id) on delete cascade,
  foreign key (identity_id, organization_id)
    references public.scim_identities (id, organization_id) on delete cascade
);

create index if not exists scim_group_members_identity_idx
  on public.scim_group_members (identity_id);

comment on table public.scim_group_members is
  'SCIM (00674): the SCIM Users in a SCIM Group, both of the row''s workspace (composite keys). Server only.';

-- ─── scim_group_mappings ────────────────────────────────────────────────────

create table if not exists public.scim_group_mappings (
  group_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The team its people join; null: no team.
  team_id uuid references public.teams (id) on delete set null,
  role public.user_role not null check (role in ('admin', 'manager', 'analyst')),
  -- A custom role on the base role (00670); null: the base role itself.
  custom_role_id uuid references public.custom_roles (id) on delete set null,
  -- 1 first: someone in several mapped groups gets the first one's.
  priority integer not null check (priority between 1 and 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (group_id, organization_id)
    references public.scim_groups (id, organization_id) on delete cascade,
  unique (organization_id, priority)
);

comment on table public.scim_group_mappings is
  'SCIM (00674): the team and role a mapped SCIM Group gives its people; the lowest priority wins for someone in several. Its team and custom role are the workspace''s (a trigger checks it). Server only.';

-- The team and custom role are the mapping's workspace's, and the custom role
-- is on the mapping's role.
create or replace function public.check_scim_group_mapping()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.team_id is not null and not exists (
    select 1 from public.teams t
    where t.id = new.team_id and t.organization_id = new.organization_id
  ) then
    raise exception 'scim_group_mappings: team % is not one of this workspace''s', new.team_id
      using errcode = '23514';
  end if;
  if new.custom_role_id is not null and not exists (
    select 1 from public.custom_roles r
    where r.id = new.custom_role_id
      and r.organization_id = new.organization_id
      and r.base_role = new.role
  ) then
    raise exception 'scim_group_mappings: custom role % is not one of this workspace''s roles on base %',
      new.custom_role_id, new.role
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists scim_group_mappings_check on public.scim_group_mappings;
create trigger scim_group_mappings_check
  before insert or update on public.scim_group_mappings
  for each row execute function public.check_scim_group_mapping();

-- ─── scim_events ────────────────────────────────────────────────────────────

create table if not exists public.scim_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  at timestamptz not null default now(),
  -- What happened: token_created, token_replaced, token_revoked, user_created,
  -- user_updated, user_deactivated, user_reactivated, user_skipped,
  -- group_created, group_updated, group_deleted, group_members_added,
  -- group_members_removed.
  event text not null check (event ~ '^[a-z_]{1,40}$'),
  outcome text not null default 'ok' check (outcome in ('ok', 'skipped', 'failed')),
  -- Why it was skipped or failed, as a code (other_domain, other_workspace…).
  reason text check (reason is null or reason ~ '^[a-z_]{1,40}$'),
  identity_id uuid,
  group_id uuid,
  -- The person it was about, or the Admin who did it; names come from profiles.
  user_id uuid,
  -- Counts and short ids only: never an e-mail address or a token.
  detail jsonb not null default '{}'::jsonb
);

create index if not exists scim_events_organization_at_idx
  on public.scim_events (organization_id, at desc);

comment on table public.scim_events is
  'SCIM (00674): the sync log, what a workspace''s identity provider asked for and what Ansvisor did; Admins read the last 30 days. No e-mail address or token in it. Server only.';

-- ─── Who reads and writes: the server alone ─────────────────────────────────

alter table public.scim_tokens enable row level security;
alter table public.scim_identities enable row level security;
alter table public.scim_groups enable row level security;
alter table public.scim_group_members enable row level security;
alter table public.scim_group_mappings enable row level security;
alter table public.scim_events enable row level security;

revoke all on table public.scim_tokens from anon, authenticated, service_role;
revoke all on table public.scim_identities from anon, authenticated, service_role;
revoke all on table public.scim_groups from anon, authenticated, service_role;
revoke all on table public.scim_group_members from anon, authenticated, service_role;
revoke all on table public.scim_group_mappings from anon, authenticated, service_role;
revoke all on table public.scim_events from anon, authenticated, service_role;

grant select, insert, update, delete on table public.scim_tokens to service_role;
grant select, insert, update, delete on table public.scim_identities to service_role;
grant select, insert, update, delete on table public.scim_groups to service_role;
grant select, insert, update, delete on table public.scim_group_members to service_role;
grant select, insert, update, delete on table public.scim_group_mappings to service_role;
grant select, insert, delete on table public.scim_events to service_role;

revoke all on function public.check_scim_group_mapping() from public, anon, authenticated;

-- ─── The token: replace and revoke in one step ──────────────────────────────

-- Puts a new token in use for the workspace and stops the one before it, in
-- one transaction, with the sync log's line. p_hash is the SHA-256 (hex) of
-- the new token. Returns the new token's id.
create or replace function public.replace_scim_token(
  p_organization_id uuid,
  p_hash            text,
  p_last_four       text,
  p_actor           uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_replaced integer;
  v_id       uuid;
begin
  -- One change at a time per workspace.
  perform pg_advisory_xact_lock(hashtext('scim_token:' || p_organization_id::text));

  update public.scim_tokens
  set revoked_at = now(), revoked_by = p_actor
  where organization_id = p_organization_id and revoked_at is null;
  get diagnostics v_replaced = row_count;

  insert into public.scim_tokens (organization_id, token_hash, last_four, created_by)
  values (p_organization_id, p_hash, p_last_four, p_actor)
  returning id into v_id;

  insert into public.scim_events (organization_id, event, user_id, detail)
  values (
    p_organization_id,
    case when v_replaced > 0 then 'token_replaced' else 'token_created' end,
    p_actor,
    jsonb_build_object('last_four', p_last_four)
  );
  return v_id;
end;
$$;

-- Stops the workspace's token. Returns whether there was one.
create or replace function public.revoke_scim_token(
  p_organization_id uuid,
  p_actor           uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last_four text;
begin
  perform pg_advisory_xact_lock(hashtext('scim_token:' || p_organization_id::text));

  update public.scim_tokens
  set revoked_at = now(), revoked_by = p_actor
  where organization_id = p_organization_id and revoked_at is null
  returning last_four into v_last_four;
  if not found then
    return false;
  end if;

  insert into public.scim_events (organization_id, event, user_id, detail)
  values (p_organization_id, 'token_revoked', p_actor, jsonb_build_object('last_four', v_last_four));
  return true;
end;
$$;

revoke all on function public.replace_scim_token(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.replace_scim_token(uuid, text, text, uuid) to service_role;
revoke all on function public.revoke_scim_token(uuid, uuid) from public, anon, authenticated;
grant execute on function public.revoke_scim_token(uuid, uuid) to service_role;
