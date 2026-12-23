-- Teams' brands (#3649, part 4a): a person reaches a brand their team gives.
--
-- 00670 made teams (teams, team_members, team_brands) but left brand access
-- as 00388 has it. Here a person of a team also reaches:
--   * every brand of the workspace, when the team has All brands
--     (teams.brand_scope = 'all');
--   * the team's brands (team_brands), when it has Selected brands.
-- On top of what they had: an Admin, All brands, the demo brand and their
-- own grants (member_brands) stay as they are. A team only ever adds brands.
--
-- The team must be the person's workspace's (team_members.organization_id is
-- the team's, by its composite key, and the person's, by
-- check_team_member_organization), and the brand the workspace's (the join
-- on profiles.organization_id).
--
-- Functions only: no table changes, no rows written. The app's and the API
-- server's own reads of brand access follow the same rule
-- (web/src/lib/brand-access.ts, server/src/lib/access.js).

create or replace function public.can_access_brand(
  p_brand_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_brand_id is null or p_user_id is null then false
    when p_user_id is distinct from auth.uid()
      and coalesce(auth.role(), '') <> 'service_role' then false
    else exists (
      select 1
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where b.id = p_brand_id
        and p.id = p_user_id
        and (
          p.role = 'admin'
          or p.brand_scope = 'all'
          or b.is_demo
          or exists (
            select 1 from public.member_brands mb
            where mb.user_id = p.id and mb.brand_id = b.id
          )
          -- The person's team (00670): All brands, or this one among its brands.
          or exists (
            select 1
            from public.team_members tm
            join public.teams t on t.id = tm.team_id and t.organization_id = tm.organization_id
            where tm.user_id = p.id
              and tm.organization_id = p.organization_id
              and (
                t.brand_scope = 'all'
                or exists (
                  select 1 from public.team_brands tb
                  where tb.team_id = t.id and tb.brand_id = b.id
                )
              )
          )
        )
    )
  end;
$$;

revoke all on function public.can_access_brand(uuid, uuid) from public, anon;
grant execute on function public.can_access_brand(uuid, uuid) to authenticated, service_role;

comment on function public.can_access_brand(uuid, uuid) is
  'Brand access (00388, teams 00672): whether the person (default: the caller) may see the brand: their organization''s, and they are an admin, have All brands, have it shared (member_brands), their team gives it (All brands or team_brands) or it is the demo brand. Another person''s id only with the service role; false otherwise.';

create or replace function public.user_brand_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
rows 20
as $$
  select b.id
  from public.profiles p
  join public.brands b on b.organization_id = p.organization_id
  where p.id = auth.uid()
    and (
      p.role = 'admin'
      or p.brand_scope = 'all'
      or b.is_demo
      or exists (
        select 1 from public.member_brands mb
        where mb.user_id = p.id and mb.brand_id = b.id
      )
      -- The person's team (00670): All brands, or this one among its brands.
      or exists (
        select 1
        from public.team_members tm
        join public.teams t on t.id = tm.team_id and t.organization_id = tm.organization_id
        where tm.user_id = p.id
          and tm.organization_id = p.organization_id
          and (
            t.brand_scope = 'all'
            or exists (
              select 1 from public.team_brands tb
              where tb.team_id = t.id and tb.brand_id = b.id
            )
          )
      )
    );
$$;

revoke all on function public.user_brand_ids() from public, anon;
grant execute on function public.user_brand_ids() to authenticated, service_role;

comment on function public.user_brand_ids() is
  'Brand access (00388, teams 00672): the ids of the brands the caller (auth.uid()) may see, by can_access_brand''s rule. For policies: brand_id in (select public.user_brand_ids()).';
