-- ============================================================================
-- 00796: Named views of a list's filters (#4238)
-- ============================================================================
-- The filters, search, sort and, when asked, columns of a list, kept under a
-- name so they open again in one click. `page` says which list: Tracked
-- Prompts first; another list adds its name to the check. A view is personal
-- (user_id its owner), or shared with everyone on the brand (user_id null,
-- as in prompt_table_views, 00363), which an admin or manager does. `config`
-- is read leniently by the web: anything it doesn't know is ignored.

create table if not exists public.saved_views (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  page text not null check (page in ('prompts')),
  -- Null: shared with everyone on the brand.
  user_id uuid references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  config jsonb not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16384),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_views_brand_page_idx on public.saved_views (brand_id, page, user_id);
create index if not exists saved_views_user_idx on public.saved_views (user_id);

alter table public.saved_views enable row level security;
revoke all on table public.saved_views from anon, authenticated;
grant select, insert, update, delete on table public.saved_views to authenticated;
grant all on table public.saved_views to service_role;

-- People on the brand read their own views and the shared ones, never a
-- colleague's personal view.
drop policy if exists "saved_views: member select" on public.saved_views;
create policy "saved_views: member select" on public.saved_views
  for select using (
    (user_id is null or user_id = auth.uid())
    and brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

-- A person writes their own; an admin or manager writes the shared ones.
drop policy if exists "saved_views: write" on public.saved_views;
create policy "saved_views: write" on public.saved_views
  for all using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and (
          saved_views.user_id = auth.uid()
          or (saved_views.user_id is null and p.role in ('admin', 'manager'))
        )
    )
  )
  with check (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and (
          saved_views.user_id = auth.uid()
          or (saved_views.user_id is null and p.role in ('admin', 'manager'))
        )
    )
  );

comment on table public.saved_views is
  'Named views of a list''s filters, search, sort and columns (#4238, 00796): a person''s own (user_id), or shared with everyone on the brand (user_id null) by an admin or manager.';

notify pgrst, 'reload schema';
