-- ============================================================================
-- 00665: Custom dashboards (#3643, PR 1 of 4)
-- ============================================================================
-- A dashboard is a brand's own view built from widgets: each widget is one
-- of the existing Visibility, Citations, Mentions or Traffic cards, reading
-- the same data the card's page reads. Several per brand; private to the
-- person who made it, or shared with everyone who can access the brand.
--
-- `widgets` is an array of `{ id, type, x, y, w, h, settings }` and
-- `filters` the dashboard's own filter bar (`{ range, platform, region,
-- topicId, stage }`); the web app checks both against its widget list
-- (lib/dashboards/schema.ts) before it saves, and ignores types it doesn't
-- know when it reads. Schema only: both tables start empty.
--
-- dashboard_share_links mirrors report_share_links (00599) for the public
-- link (PR 4): only the token's SHA-256 is kept, plus the date ranges the
-- viewer may pick and whether they may download a widget's CSV. RLS on with
-- no policies: only the service role reads and writes it.

create table if not exists public.dashboards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  visibility text not null default 'private' check (visibility in ('private', 'team')),
  filters jsonb not null default '{}'::jsonb
    check (jsonb_typeof(filters) = 'object' and pg_column_size(filters) <= 2048),
  widgets jsonb not null default '[]'::jsonb
    check (
      jsonb_typeof(widgets) = 'array'
      and jsonb_array_length(widgets) <= 24
      and pg_column_size(widgets) <= 32768
    ),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dashboards_brand_idx
  on public.dashboards (brand_id, updated_at desc);

alter table public.dashboards enable row level security;
revoke all on table public.dashboards from anon, authenticated;
grant select, insert, update, delete on table public.dashboards to authenticated;
grant all on table public.dashboards to service_role;

-- Read: the brand's team dashboards and your own, on a brand you can access.
drop policy if exists "dashboards: select" on public.dashboards;
create policy "dashboards: select" on public.dashboards
  for select to authenticated using (
    brand_id in (select public.user_brand_ids())
    and (visibility = 'team' or created_by = auth.uid())
  );

-- Create: your own, on a brand you can access, in the brand's organization.
drop policy if exists "dashboards: insert" on public.dashboards;
create policy "dashboards: insert" on public.dashboards
  for insert to authenticated with check (
    created_by = auth.uid()
    and brand_id in (select public.user_brand_ids())
    and exists (
      select 1 from public.brands b
      where b.id = dashboards.brand_id and b.organization_id = dashboards.organization_id
    )
  );

-- Change or delete: your own, or a team dashboard when you are an admin or a manager.
drop policy if exists "dashboards: update" on public.dashboards;
create policy "dashboards: update" on public.dashboards
  for update to authenticated using (
    brand_id in (select public.user_brand_ids())
    and (
      created_by = auth.uid()
      or (
        visibility = 'team'
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and p.organization_id = dashboards.organization_id
            and p.role in ('admin', 'manager')
        )
      )
    )
  )
  with check (brand_id in (select public.user_brand_ids()));

drop policy if exists "dashboards: delete" on public.dashboards;
create policy "dashboards: delete" on public.dashboards
  for delete to authenticated using (
    brand_id in (select public.user_brand_ids())
    and (
      created_by = auth.uid()
      or (
        visibility = 'team'
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and p.organization_id = dashboards.organization_id
            and p.role in ('admin', 'manager')
        )
      )
    )
  );

-- The brand, organization and creator of a dashboard never change, and only
-- its creator changes who sees it.
create or replace function public.dashboards_keep_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.brand_id is distinct from old.brand_id
    or new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by then
    raise exception 'A dashboard''s brand, organization and creator can''t change'
      using errcode = '42501';
  end if;
  -- Only its creator makes a dashboard private or shares it with the team.
  if new.visibility is distinct from old.visibility
    and old.created_by is distinct from auth.uid()
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the creator of a dashboard changes who sees it'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dashboards_keep_owner on public.dashboards;
-- A demo brand's dashboards are refused, as every brand table people write (00381).
create or replace trigger dashboards_refuse_demo_brand_writes
  before insert or update or delete on public.dashboards
  for each row execute function public.refuse_demo_brand_writes();

create trigger dashboards_keep_owner
  before update on public.dashboards
  for each row execute function public.dashboards_keep_owner();

comment on table public.dashboards is
  'Custom dashboards (#3643, 00665): a brand''s view built from widgets (the existing Visibility, Citations, Mentions and Traffic cards). Private to its creator or shared with everyone who can access the brand; admins and managers change team ones.';

create table if not exists public.dashboard_share_links (
  id uuid primary key default gen_random_uuid(),
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  token_hash text not null unique,
  -- `{ ranges: ['7d','30d',…], initial: '30d', earliest: 'YYYY-MM-DD' | null, custom: bool }`
  date_policy jsonb not null default '{}'::jsonb
    check (jsonb_typeof(date_policy) = 'object' and pg_column_size(date_policy) <= 1024),
  allow_csv boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint dashboard_share_links_expires_after_created check (expires_at > created_at)
);

create index if not exists dashboard_share_links_dashboard_idx
  on public.dashboard_share_links (dashboard_id, created_at desc);

alter table public.dashboard_share_links enable row level security;
revoke all on table public.dashboard_share_links from anon, authenticated;
grant all on table public.dashboard_share_links to service_role;

comment on table public.dashboard_share_links is
  'Public links to a custom dashboard (#3643, 00665): token SHA-256 only, the date ranges a viewer may pick and whether they may download CSV. Service role only.';

notify pgrst, 'reload schema';
