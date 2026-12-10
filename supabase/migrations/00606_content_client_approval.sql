-- ============================================================================
-- 00606: Client approval for Content drafts (growth plan, item 19)
-- ============================================================================
-- An agency sends its client a link to one Content draft. The client opens
-- it without signing in, reads the draft, and approves it or asks for
-- changes with a comment. Built like report share links (00599).
--
--   * content_share_links: one row per link. Only the token's SHA-256 is
--     kept, so a leaked table gives no working link. A link lasts until
--     expires_at, or until an Admin or a Manager turns it off (revoked_at).
--     brand_id and organization_id are the draft's when the link was made:
--     the public page reads the draft only where all three still match, so
--     a mismatch is "not found". hit_window / hit_count count the link's
--     public requests per fixed window (content_share_link_hit), as the app
--     runs on serverless functions where a counter in memory is per instance.
--   * content_client_reviews: the client's answers. decision is approved or
--     changes_requested; comment is free text; reviewer_name is an optional
--     free-text name. No e-mail or other contact details, ever. The latest
--     answer is the draft's client approval in the editor and the Library.
--     It sits beside the draft's own status (draft, in_review, ready,
--     published), which it never changes.
--
-- A deleted draft takes its links and answers with it. A link deleted keeps
-- its answers (link_id set null).
--
-- Who reads and writes:
--   * content_share_links: RLS on, no policies, nothing granted to anon or
--     authenticated. Only the service role, after the member's own checks in
--     the web app (lib/actions), or after the token's hash is matched on the
--     public page (lib/content/share-link.ts).
--   * content_client_reviews: a member reads the answers of a draft they can
--     read (content_drafts' own policies), as content_draft_versions (00215).
--     Only the service role writes them, for the public page.
--
-- Schema and a function only: two new, empty tables; nothing backfilled.

create table if not exists public.content_share_links (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.content_drafts(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  hit_window timestamptz,
  hit_count integer not null default 0,
  constraint content_share_links_expires_after_created check (expires_at > created_at)
);

create index if not exists content_share_links_draft_idx
  on public.content_share_links (draft_id, created_at desc);

comment on table public.content_share_links is
  '00606: share links to one Content draft for client approval. Only the token''s SHA-256 is kept. A link works until expires_at or revoked_at. Service role only.';
comment on column public.content_share_links.hit_window is
  '00606: the start of the fixed window hit_count counts the link''s public requests in (content_share_link_hit).';

alter table public.content_share_links enable row level security;
revoke all on table public.content_share_links from public, anon, authenticated;
grant all on table public.content_share_links to service_role;

create table if not exists public.content_client_reviews (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.content_drafts(id) on delete cascade,
  link_id uuid references public.content_share_links(id) on delete set null,
  decision text not null check (decision in ('approved', 'changes_requested')),
  comment text not null default '' check (char_length(comment) <= 2000),
  reviewer_name text check (char_length(reviewer_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create index if not exists content_client_reviews_draft_idx
  on public.content_client_reviews (draft_id, created_at desc);
create index if not exists content_client_reviews_link_idx
  on public.content_client_reviews (link_id, created_at desc)
  where link_id is not null;

comment on table public.content_client_reviews is
  '00606: a client''s answers on a shared Content draft: approved or changes_requested, with a comment and an optional free-text name (never contact details). Members read those of drafts they can read, and the service role writes them.';

alter table public.content_client_reviews enable row level security;
revoke all on table public.content_client_reviews from public, anon, authenticated;
grant all on table public.content_client_reviews to service_role;
grant select on table public.content_client_reviews to authenticated;

-- A draft the member can read is one in their organization (content_drafts'
-- own member policies), so its answers follow it.
create policy "content_client_reviews: member select"
  on public.content_client_reviews
  for select
  to authenticated
  using (draft_id in (select d.id from public.content_drafts d));

-- Counts one public request for a link in the current fixed window and
-- returns the count and the seconds left in the window, atomically (one
-- update of the link's row). A link not found counts nothing (no row).
create or replace function public.content_share_link_hit(
  p_link_id uuid,
  p_window_seconds integer default 60
)
returns table (hit_count integer, retry_after_seconds integer)
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  v_window integer := greatest(coalesce(p_window_seconds, 60), 1);
  v_start timestamptz := to_timestamp(
    floor(extract(epoch from now()) / v_window) * v_window
  );
  v_count integer;
begin
  update public.content_share_links as l
  set hit_count = case when l.hit_window = v_start then l.hit_count + 1 else 1 end,
      hit_window = v_start
  where l.id = p_link_id
  returning l.hit_count into v_count;

  if v_count is null then
    return;
  end if;

  return query
  select v_count,
         greatest(
           ceil(extract(epoch from (v_start + make_interval(secs => v_window) - now())))::integer,
           1
         );
end;
$$;

comment on function public.content_share_link_hit(uuid, integer) is
  '00606: counts one public request for a Content draft''s share link in the current fixed window, and returns the count and the seconds left in the window. Service role only.';

revoke all on function public.content_share_link_hit(uuid, integer) from public, anon, authenticated;
grant execute on function public.content_share_link_hit(uuid, integer) to service_role;

notify pgrst, 'reload schema';
