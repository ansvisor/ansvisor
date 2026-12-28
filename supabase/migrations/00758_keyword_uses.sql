-- ============================================================================
-- 00758: a brand's keywords that prompts were written for
-- ============================================================================
-- A keyword list (keyword_imports, 00666) closed a group once prompts were
-- written for it, so the keywords none of them covered never came back; and
-- the same list sent again offered keywords already written for. Now each
-- brand's used keywords are kept, a written group with keywords left waits
-- for a later round, and a list leaves the used ones out.
--
--   * keyword_uses: a brand's used keywords, each as its words without order,
--     endings and common words (server/src/lib/keyword-groups.js keywordKey),
--     so "used cars" and "used car" are one. Server only.
--   * keyword_imports.used: how many of the list's keywords are used, by an
--     earlier list or by this one's prompts.
--   * keyword_import_groups.rounds: rounds that wrote for the group. Groups
--     nobody wrote for come first.
--
-- Schema only: a new table and two defaulted columns on small ones. Nothing
-- is backfilled: the server also reads the keywords stored with the
-- suggestions written before this. It applies in seconds.

create table if not exists public.keyword_uses (
  brand_id uuid not null references public.brands(id) on delete cascade,
  keyword  text not null check (char_length(keyword) between 1 and 300),
  used_at  timestamptz not null default now(),
  primary key (brand_id, keyword)
);

comment on table public.keyword_uses is
  'Keywords of a brand''s own lists that prompts were written for (00758), so no later round or list writes for them again. Server only.';

alter table public.keyword_uses enable row level security;
revoke all on table public.keyword_uses from public, anon, authenticated;
grant all on table public.keyword_uses to service_role;

alter table public.keyword_imports
  add column if not exists used integer not null default 0 check (used >= 0);

alter table public.keyword_import_groups
  add column if not exists rounds smallint not null default 0 check (rounds >= 0);

notify pgrst, 'reload schema';
