-- ============================================================================
-- 00639: sign in with a company account (SAML SSO)
-- ============================================================================
-- An Enterprise customer's people can sign in through their company's
-- identity provider (Okta, Microsoft Entra ID, Google Workspace or any SAML
-- 2.0 system). Supabase Auth runs the SAML exchange; its provider is added by
-- Ansvisor staff from the staff Accounts page through the Supabase
-- Management API. These tables tie that provider to a workspace:
--
--   * sso_connections: one per workspace. Supabase's provider id, the role
--     and brands a person gets the first time they come in, and whether the
--     workspace's people may only sign in this way (enforce).
--   * sso_domains: the e-mail domains that sign in through a connection. A
--     domain belongs to one connection only, so sign-in can tell from an
--     e-mail address where to send someone.
--   * join_sso_organization(): run by the auth callback after a person's
--     first SSO sign-in. It puts them in the connection's workspace. Someone
--     who is already a member there under the same e-mail (signed up with a
--     password or Google before SSO) keeps their role and brands. A person
--     already in a workspace is never moved.
--
-- Schema and functions only, applied in seconds: two new, empty tables.

set lock_timeout = '5s';

create table if not exists public.sso_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique
    references public.organizations (id) on delete cascade,
  provider_id uuid not null unique,
  default_role public.user_role not null default 'analyst',
  brand_scope text not null default 'all',
  brand_ids uuid[] not null default '{}',
  enforce boolean not null default false,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sso_connections_default_role_check
    check (default_role in ('manager', 'analyst')),
  constraint sso_connections_brand_scope_check
    check (brand_scope in ('all', 'selected'))
);

comment on table public.sso_connections is
  'A workspace''s company sign-in (SAML SSO, 00639): the Supabase Auth SSO provider, the role and brands a person gets on their first sign-in, and whether its people may only sign in this way. Staff write it; the workspace''s Admins read it.';

create table if not exists public.sso_domains (
  domain text primary key,
  connection_id uuid not null
    references public.sso_connections (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint sso_domains_domain_format
    check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
);

create index if not exists idx_sso_domains_connection
  on public.sso_domains (connection_id);

comment on table public.sso_domains is
  'E-mail domains that sign in through a workspace''s SSO connection (00639). A domain belongs to one connection. Server only.';

alter table public.sso_connections enable row level security;
alter table public.sso_domains enable row level security;

revoke all on table public.sso_connections from anon, authenticated, service_role;
revoke all on table public.sso_domains from anon, authenticated, service_role;
grant select on table public.sso_connections to authenticated;
grant select, insert, update, delete on table public.sso_connections to service_role;
grant select, insert, update, delete on table public.sso_domains to service_role;

drop policy if exists "sso_connections: admin select" on public.sso_connections;
create policy "sso_connections: admin select" on public.sso_connections
  for select to authenticated
  using (
    organization_id in (
      select p.organization_id from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- ─── First SSO sign-in: join the connection's workspace ─────────────────────

create or replace function public.join_sso_organization(
  p_user_id uuid,
  p_provider_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_connection public.sso_connections%rowtype;
  v_profile public.profiles%rowtype;
  v_email text;
  v_member public.profiles%rowtype;
  v_role public.user_role;
  v_scope text;
begin
  select * into v_connection
  from public.sso_connections c
  where c.provider_id = p_provider_id;
  if not found then
    return jsonb_build_object('joined', false, 'reason', 'no_connection');
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = p_user_id
  for update;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  if v_profile.organization_id is not null then
    return jsonb_build_object(
      'joined', false,
      'reason', case when v_profile.organization_id = v_connection.organization_id
                     then 'already_member' else 'other_workspace' end,
      'organization_id', v_profile.organization_id
    );
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = p_user_id;

  -- The same person signed up another way before SSO: keep what they had.
  select p.* into v_member
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.organization_id = v_connection.organization_id
    and p.id <> p_user_id
    and lower(u.email) = v_email
  limit 1;

  if found then
    v_role := v_member.role;
    v_scope := v_member.brand_scope;
  else
    v_role := v_connection.default_role;
    v_scope := v_connection.brand_scope;
  end if;

  update public.profiles
  set organization_id = v_connection.organization_id,
      role = v_role,
      brand_scope = v_scope,
      onboarding_completed = true
  where id = p_user_id;

  if v_scope = 'selected' then
    if v_member.id is not null then
      insert into public.member_brands (organization_id, user_id, brand_id, granted_by)
      select mb.organization_id, p_user_id, mb.brand_id, mb.granted_by
      from public.member_brands mb
      where mb.user_id = v_member.id
        and mb.organization_id = v_connection.organization_id
      on conflict (user_id, brand_id) do nothing;
    else
      insert into public.member_brands (organization_id, user_id, brand_id, granted_by)
      select v_connection.organization_id, p_user_id, b.id, null
      from public.brands b
      where b.id = any (v_connection.brand_ids)
        and b.organization_id = v_connection.organization_id
        and not b.is_demo
      on conflict (user_id, brand_id) do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'joined', true,
    'organization_id', v_connection.organization_id,
    'role', v_role,
    'brand_scope', v_scope,
    'kept_from_member', v_member.id is not null
  );
end;
$$;

revoke all on function public.join_sso_organization(uuid, uuid) from public, anon, authenticated;
grant execute on function public.join_sso_organization(uuid, uuid) to service_role;

-- ─── The staff's log (00638's list, with these changes) ─────────────────────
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
    'sso_disconnected'
  )) not valid;

alter table public.staff_account_changes
  validate constraint staff_account_changes_action_check;

notify pgrst, 'reload schema';
