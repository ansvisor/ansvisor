-- Portfolio client groups and owners (growth plan, first 10 PRs, PR9).
--
-- An agency with many brands groups them by client and names the person
-- who looks after each, then filters Portfolio by either. Both are plain
-- labels on the brand, set by an Admin or a Manager from Portfolio, and
-- empty until then: nothing reads them anywhere else.
--
-- client_group: free text, as the agency writes it ("Acme Group"); trimmed
-- and at most 80 characters, checked again in the web app.
-- owner_id: a member of the brand's workspace (checked in the web app); it
-- empties when that person's profile is deleted.
--
-- Schema only: two nullable columns with no default, so no row is
-- rewritten, and brands is a small table.

alter table public.brands
  add column if not exists client_group text,
  add column if not exists owner_id uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'brands_client_group_length'
  ) then
    alter table public.brands
      add constraint brands_client_group_length
      check (client_group is null or char_length(btrim(client_group)) between 1 and 80);
  end if;
end $$;
