-- ============================================================================
-- 00789: a brand's own notes on the visibility trend (#4234)
-- ============================================================================
-- The trend marks the days prompts were added and actions were completed. It
-- couldn't show what happened outside Ansvisor: a new site, a campaign, a
-- price change, press coverage. A note is a day, a short title and an
-- optional longer text.
--
-- Everyone who may see the brand reads its notes; Admins and Managers write
-- them, as brand_favorite_sites (00772). The demo brand refuses writes.
--
-- Schema only, applied in seconds: a new, empty table.

set lock_timeout = '5s';

create table if not exists public.brand_notes (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The day it happened, not the day it was written.
  day date not null,
  title text not null
    constraint brand_notes_title check (char_length(btrim(title)) between 1 and 80),
  body text not null default ''
    constraint brand_notes_body check (char_length(body) <= 1000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The trend's read: a brand's notes over a range of days.
create index if not exists brand_notes_brand_day_idx
  on public.brand_notes (brand_id, day desc);
create index if not exists brand_notes_org_idx
  on public.brand_notes (organization_id);

create or replace trigger brand_notes_updated_at
  before update on public.brand_notes
  for each row execute function public.handle_updated_at();

-- ─── Who reads and writes ───────────────────────────────────────────────────

alter table public.brand_notes enable row level security;
revoke all on table public.brand_notes from anon, authenticated;
grant select, insert, delete on table public.brand_notes to authenticated;
-- A note never moves to another brand, and its writer stays who wrote it.
grant update (day, title, body) on table public.brand_notes to authenticated;
grant all on table public.brand_notes to service_role;

drop policy if exists "brand_notes: member read" on public.brand_notes;
create policy "brand_notes: member read"
  on public.brand_notes
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_notes: admin/manager insert" on public.brand_notes;
create policy "brand_notes: admin/manager insert"
  on public.brand_notes
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_notes.organization_id
    )
    and created_by = auth.uid()
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_notes: admin/manager update" on public.brand_notes;
create policy "brand_notes: admin/manager update"
  on public.brand_notes
  for update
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

drop policy if exists "brand_notes: admin/manager delete" on public.brand_notes;
create policy "brand_notes: admin/manager delete"
  on public.brand_notes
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

create or replace trigger brand_notes_refuse_demo_brand_writes
  before insert or update or delete on public.brand_notes
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_notes is
  'Visibility › Overview (00789): what happened outside Ansvisor, by day, written by a brand''s Admins and Managers and marked on the trend.';
