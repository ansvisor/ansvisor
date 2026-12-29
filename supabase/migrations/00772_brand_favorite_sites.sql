-- ============================================================================
-- 00772: sites starred on Citations › Outreach list
-- ============================================================================
-- An Admin or a Manager stars the sites the brand means to reach out to; the
-- list then shows them alone. Members who may see the brand read the stars,
-- the demo brand refuses writes, as brand_youtube_videos (00696).
--
-- Schema only, applied in seconds: a new, empty table.

set lock_timeout = '5s';

create table if not exists public.brand_favorite_sites (
  brand_id uuid not null references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- As citations store a site: lowercase, without https:// or a path.
  domain text not null
    constraint brand_favorite_sites_domain check (
      char_length(domain) between 3 and 253 and domain = lower(domain)
      and domain !~ '[/?#[:space:]]'
    ),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (brand_id, domain)
);

create index if not exists brand_favorite_sites_org_idx
  on public.brand_favorite_sites (organization_id);

alter table public.brand_favorite_sites enable row level security;
revoke all on table public.brand_favorite_sites from anon, authenticated;
grant select, insert, delete on table public.brand_favorite_sites to authenticated;
grant all on table public.brand_favorite_sites to service_role;

drop policy if exists "brand_favorite_sites: member read" on public.brand_favorite_sites;
create policy "brand_favorite_sites: member read"
  on public.brand_favorite_sites
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_favorite_sites: admin/manager insert" on public.brand_favorite_sites;
create policy "brand_favorite_sites: admin/manager insert"
  on public.brand_favorite_sites
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_favorite_sites.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_favorite_sites: admin/manager delete" on public.brand_favorite_sites;
create policy "brand_favorite_sites: admin/manager delete"
  on public.brand_favorite_sites
  for delete
  to authenticated
  using (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid() and p.role in ('admin', 'manager')
    )
    and public.can_access_brand(brand_id)
  );

create or replace trigger brand_favorite_sites_refuse_demo_brand_writes
  before insert or update or delete on public.brand_favorite_sites
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_favorite_sites is
  'Citations › Outreach list (00772): the sites an Admin or a Manager starred for the brand, by domain.';
