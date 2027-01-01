-- ============================================================================
-- 00834: whoever makes a workspace is its admin
-- ============================================================================
-- A new profile is an admin (the column's default), so the person who makes a
-- workspace in setup runs it. A person removed from a team keeps the role they
-- had there, though: an analyst who then made a workspace of their own joined it
-- as an analyst, and could not add a brand to it.
--
-- The one workspace a person joins with their own session is one nobody else
-- is in (guard_profile_server_columns, which runs first: triggers of one kind
-- fire by name). Joining it that way makes them its admin. Invitations and
-- staff go through the service role and set the role themselves: untouched.
set lock_timeout = '5s';

create or replace function public.own_workspace_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.organization_id is null
     and new.organization_id is not null
     and not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)
  then
    new.role := 'admin';
  end if;
  return new;
end;
$$;

revoke all on function public.own_workspace_admin() from public, anon, authenticated;

drop trigger if exists profiles_own_workspace_admin on public.profiles;
create trigger profiles_own_workspace_admin
  before update of organization_id on public.profiles
  for each row execute function public.own_workspace_admin();

-- Those already stuck: alone in a workspace with no brand of its own, which
-- without an admin never could get one. A handful of rows.
update public.profiles p
set role = 'admin'
where p.role <> 'admin'
  and p.organization_id is not null
  and not exists (
    select 1 from public.profiles other
    where other.organization_id = p.organization_id and other.id <> p.id
  )
  and not exists (
    select 1 from public.brands b
    where b.organization_id = p.organization_id and not b.is_demo
  );

notify pgrst, 'reload schema';
