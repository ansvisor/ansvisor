-- ============================================================================
-- 00687: User provisioning from Google Workspace, #3701
-- ============================================================================
-- Google Workspace can't push to the SCIM endpoint (00674) the way Okta and
-- Microsoft Entra ID do, so Ansvisor reads it instead: a super admin gives
-- Ansvisor's own service account a read-only admin role (Users › Read,
-- Groups › Read), and an hourly sync reads the members of the groups an
-- Admin picked and applies them through the SCIM code (lib/scim).
--
--   * directory_connections: a workspace's connected directory, one per
--     workspace. It holds no secret: the workspace's Google customer ID, the
--     sync's state and its last error as a code. The picked groups are the
--     workspace's scim_groups whose external_id is 'google:<group id>', and
--     their people the scim_identities whose external_id is
--     'google:<user id>'; their mappings are scim_group_mappings (00674).
--
-- Schema only, applied in seconds: a new, empty table, written and read by
-- the server alone (RLS on, no policies).

set lock_timeout = '5s';

create table if not exists public.directory_connections (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  provider text not null default 'google_workspace' check (provider in ('google_workspace')),
  -- Google's customer ID (Admin console › Account › Account settings), e.g. C01ab2cd3.
  customer_id text not null check (customer_id ~ '^[A-Za-z0-9]{5,20}$'),
  -- pending: connected, not synced yet; ok: the last sync worked; failed: it
  -- stopped and changed nothing; paused: it would remove more people than
  -- usual and waits for an Admin.
  status text not null default 'pending'
    check (status in ('pending', 'ok', 'failed', 'paused')),
  last_error text check (last_error is null or last_error ~ '^[a-z_]{1,40}$'),
  -- How many people a paused sync would remove.
  pending_removals integer check (pending_removals is null or pending_removals >= 0),
  last_sync_at timestamptz,
  last_success_at timestamptz,
  -- Set while a sync runs, so two never overlap; a stale one (15 minutes) is taken over.
  sync_started_at timestamptz,
  connected_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.directory_connections enable row level security;
revoke all on table public.directory_connections from anon, authenticated, service_role;
grant select, insert, update, delete on table public.directory_connections to service_role;

comment on table public.directory_connections is
  'Google Workspace provisioning (00687): a workspace''s connected directory and its hourly sync''s state. No secret in it. Server only.';
