-- ============================================================================
-- 00684: organization IP allowlist (#3491)
-- ============================================================================
-- An Enterprise workspace can limit its dashboard, Public API and MCP to the
-- networks it lists (its office, its VPN). An Admin keeps the list in
-- Settings › Team & access; the server checks every signed-in request
-- against it (web proxy, lib/mcp-auth.ts, the API server's auth middleware).
--
--   * organizations.ip_allowlist_enabled: whether the list is in force. Off
--     by default, so a workspace without a list is unaffected. Written by the
--     server alone (the guard below), because turning it on checks that the
--     Admin's own address is in the list first: a direct update from the
--     browser would skip that check and could lock the workspace out.
--   * organization_ip_rules: the list, one IPv4 or IPv6 address or CIDR range
--     a row, with a short label. Stored as cidr, so host bits are always clear
--     (the server normalises 10.0.0.5/24 to 10.0.0.0/24 before writing).
--
-- Schema only, applied in seconds: one column with a constant default (no
-- table rewrite), one new empty table, one trigger.

set lock_timeout = '5s';

alter table public.organizations
  add column if not exists ip_allowlist_enabled boolean not null default false;

comment on column public.organizations.ip_allowlist_enabled is
  'IP allowlist (00684): when true, signed-in requests (dashboard, Public API, MCP) are refused unless they come from an address in organization_ip_rules. Server only: turning it on checks the Admin''s own address is listed.';

create table if not exists public.organization_ip_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- /0 would allow every address, which is the same as the list being off.
  cidr cidr not null check (masklen(cidr) > 0),
  label text not null default '' check (char_length(label) <= 60),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, cidr)
);

comment on table public.organization_ip_rules is
  'IP allowlist (00684): the addresses and CIDR ranges a workspace''s signed-in requests may come from while organizations.ip_allowlist_enabled is on. At most 100 a workspace (checked by the server). Server only.';

-- Written and read by the server alone.
alter table public.organization_ip_rules enable row level security;

-- ─── Only the server turns the list on or off ──────────────────────────────

create or replace function public.guard_organization_ip_allowlist_column()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if (tg_op = 'INSERT' and new.ip_allowlist_enabled is distinct from false)
     or (tg_op = 'UPDATE' and new.ip_allowlist_enabled is distinct from old.ip_allowlist_enabled)
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists organizations_guard_ip_allowlist_column on public.organizations;

create trigger organizations_guard_ip_allowlist_column
  before insert or update on public.organizations
  for each row
  execute function public.guard_organization_ip_allowlist_column();
