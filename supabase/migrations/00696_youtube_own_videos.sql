-- ============================================================================
-- 00696: YouTube videos marked as the brand's own (#3535)
-- ============================================================================
-- Citations › YouTube (#3616) lists the videos AI answers cite. A brand now
-- tells which are its own, so the tab can show "our videos" against the rest:
--
--   * brand_youtube_channels: one row per brand, its YouTube channel handle
--     (`@name`, lowercased). Every cited `youtube.com/@name/...` page is the
--     brand's, and so is a video whose stored address names that channel.
--   * brand_youtube_videos: the videos an Admin or a Manager marked as the
--     brand's own, by their 11-character id.
--
-- Members who may see the brand read both; Admins and Managers write; the
-- demo brand refuses writes. Nothing here calls YouTube or a model: the
-- marks are matched against the citations already stored, when read.
--
-- Schema only, applied in seconds: two new, empty tables. Nothing is
-- backfilled.

set lock_timeout = '5s';

-- ── The channel handle ──────────────────────────────────────────────────────

create table if not exists public.brand_youtube_channels (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- `@name`, lowercased, as YouTube matches handles.
  channel_handle text not null
    constraint brand_youtube_channels_handle check (
      channel_handle ~ '^@[^/?#[:space:]]{3,30}$' and channel_handle = lower(channel_handle)
    ),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists brand_youtube_channels_org_idx
  on public.brand_youtube_channels (organization_id);

drop trigger if exists trg_brand_youtube_channels_updated_at on public.brand_youtube_channels;
create trigger trg_brand_youtube_channels_updated_at
  before update on public.brand_youtube_channels
  for each row execute function public.handle_updated_at();

alter table public.brand_youtube_channels enable row level security;
revoke all on table public.brand_youtube_channels from anon, authenticated;
grant select, insert, update, delete on table public.brand_youtube_channels to authenticated;
grant all on table public.brand_youtube_channels to service_role;

drop policy if exists "brand_youtube_channels: member read" on public.brand_youtube_channels;
create policy "brand_youtube_channels: member read"
  on public.brand_youtube_channels
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_youtube_channels: admin/manager insert" on public.brand_youtube_channels;
create policy "brand_youtube_channels: admin/manager insert"
  on public.brand_youtube_channels
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_youtube_channels.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_youtube_channels: admin/manager update" on public.brand_youtube_channels;
create policy "brand_youtube_channels: admin/manager update"
  on public.brand_youtube_channels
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
  )
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_youtube_channels.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_youtube_channels: admin/manager delete" on public.brand_youtube_channels;
create policy "brand_youtube_channels: admin/manager delete"
  on public.brand_youtube_channels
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

create or replace trigger brand_youtube_channels_refuse_demo_brand_writes
  before insert or update or delete on public.brand_youtube_channels
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_youtube_channels is
  'Citations › YouTube (00696): a brand''s YouTube channel handle. Cited youtube.com/@handle pages, and videos whose stored address names the channel, count as the brand''s own.';

-- ── Videos marked as ours ───────────────────────────────────────────────────

create table if not exists public.brand_youtube_videos (
  brand_id uuid not null references public.brands (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The video's 11-character id (lib/citations/youtube.ts).
  video_id text not null
    constraint brand_youtube_videos_video_id check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (brand_id, video_id)
);

create index if not exists brand_youtube_videos_org_idx
  on public.brand_youtube_videos (organization_id);

alter table public.brand_youtube_videos enable row level security;
revoke all on table public.brand_youtube_videos from anon, authenticated;
grant select, insert, delete on table public.brand_youtube_videos to authenticated;
grant all on table public.brand_youtube_videos to service_role;

drop policy if exists "brand_youtube_videos: member read" on public.brand_youtube_videos;
create policy "brand_youtube_videos: member read"
  on public.brand_youtube_videos
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

drop policy if exists "brand_youtube_videos: admin/manager insert" on public.brand_youtube_videos;
create policy "brand_youtube_videos: admin/manager insert"
  on public.brand_youtube_videos
  for insert
  to authenticated
  with check (
    brand_id in (
      select b.id
      from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
        and p.role in ('admin', 'manager')
        and b.organization_id = brand_youtube_videos.organization_id
    )
    and public.can_access_brand(brand_id)
  );

drop policy if exists "brand_youtube_videos: admin/manager delete" on public.brand_youtube_videos;
create policy "brand_youtube_videos: admin/manager delete"
  on public.brand_youtube_videos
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

create or replace trigger brand_youtube_videos_refuse_demo_brand_writes
  before insert or update or delete on public.brand_youtube_videos
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.brand_youtube_videos is
  'Citations › YouTube (00696): videos an Admin or a Manager marked as the brand''s own, by video id.';
