-- ============================================================================
-- 00666: Keyword imports (#3645)
-- ============================================================================
-- Prompts › Suggestions › Import turns a keyword file (up to 50,000 keywords,
-- from a rank tracker, Search Console or Google Ads) into prompt suggestions.
-- The web reads the file and sends its keywords in chunks; the API groups
-- them with no model (server/src/lib/keyword-groups.js), then writes a few
-- prompts for each of the top groups in the background, on the workspace's
-- AI budget. The person reviews them as suggestions (source 'keyword_import')
-- and tracks the ones they pick.
--
--   - keyword_imports: one import, its settings, where it stands and its
--     counts. work_started_at says a grouping or writing round is running
--     (as catalog_sources.sync_started_at, 00656): one older than 15 minutes
--     is no round. Kept 30 days (expires_at), then deleted by the API.
--   - keyword_import_chunks: the keywords as sent, a chunk a row, until they
--     are grouped; then deleted.
--   - keyword_import_groups: the groups, best first (rank), each with all its
--     keywords and whether its prompts were written.
--   - keyword_import_rounds: each round of writing started, to hold a brand
--     to three a day.
--   - prompt_suggestions.source gains 'keyword_import', and
--     prompt_suggestions.keyword_import_id ties a suggestion to its import.
--
-- New tables and a nullable column: schema only, applies in seconds. Members
-- read through RLS; only the API (service role) writes.

create table if not exists public.keyword_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  file_name text check (file_name is null or char_length(file_name) <= 255),
  language text check (language is null or char_length(language) <= 16),
  stage text check (stage is null or stage in ('learn', 'compare', 'choose', 'balanced')),
  prompts_per_group smallint not null default 5 check (prompts_per_group in (3, 5)),
  status text not null default 'uploading'
    check (status in ('uploading', 'grouping', 'writing', 'ready', 'failed')),
  stop_reason text check (stop_reason is null or stop_reason in ('stopped', 'ai_limit', 'failed')),
  work_started_at timestamptz,
  keywords integer not null default 0 check (keywords >= 0),
  rows_read integer not null default 0 check (rows_read >= 0),
  repeated integer not null default 0 check (repeated >= 0),
  covered integer not null default 0 check (covered >= 0),
  groups integer not null default 0 check (groups >= 0),
  topic_groups integer not null default 0 check (topic_groups >= 0),
  groups_written integer not null default 0 check (groups_written >= 0),
  prompts_written integer not null default 0 check (prompts_written >= 0),
  with_volume boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists keyword_imports_brand_created_idx
  on public.keyword_imports (brand_id, created_at desc);

create table if not exists public.keyword_import_chunks (
  import_id uuid not null references public.keyword_imports(id) on delete cascade,
  seq integer not null check (seq >= 0),
  keywords jsonb not null,
  primary key (import_id, seq)
);

create table if not exists public.keyword_import_groups (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.keyword_imports(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  key text not null check (char_length(key) <= 300),
  label text not null check (char_length(label) <= 200),
  topic_id uuid references public.topics(id) on delete set null,
  rank integer not null check (rank >= 0),
  size integer not null check (size >= 0),
  volume bigint,
  other boolean not null default false,
  keywords jsonb not null,
  status text not null default 'waiting' check (status in ('waiting', 'written', 'failed')),
  prompts integer not null default 0 check (prompts >= 0),
  written_at timestamptz,
  unique (import_id, key)
);

create index if not exists keyword_import_groups_import_rank_idx
  on public.keyword_import_groups (import_id, rank);

-- A round of writing: the first and each "Write next". A brand starts at
-- most three a day (lib/keyword-groups.js ROUNDS_PER_DAY), counted here.
create table if not exists public.keyword_import_rounds (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.keyword_imports(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  started_at timestamptz not null default now()
);

create index if not exists keyword_import_rounds_brand_started_idx
  on public.keyword_import_rounds (brand_id, started_at desc);

alter table public.keyword_import_rounds enable row level security;
revoke all on table public.keyword_import_rounds from anon, authenticated;
grant all on table public.keyword_import_rounds to service_role;

alter table public.keyword_imports enable row level security;
alter table public.keyword_import_chunks enable row level security;
alter table public.keyword_import_groups enable row level security;
revoke all on table public.keyword_imports from anon, authenticated;
revoke all on table public.keyword_import_chunks from anon, authenticated;
revoke all on table public.keyword_import_groups from anon, authenticated;
grant select on table public.keyword_imports to authenticated;
grant select on table public.keyword_import_groups to authenticated;
grant all on table public.keyword_imports to service_role;
grant all on table public.keyword_import_chunks to service_role;
grant all on table public.keyword_import_groups to service_role;

drop policy if exists "keyword_imports: member select" on public.keyword_imports;
create policy "keyword_imports: member select"
  on public.keyword_imports
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

drop policy if exists "keyword_import_groups: member select" on public.keyword_import_groups;
create policy "keyword_import_groups: member select"
  on public.keyword_import_groups
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

-- No foreign key, so no index is built on the suggestions table: an import's
-- suggestions are read by brand (indexed) and this id, and outlive it.
alter table public.prompt_suggestions
  add column if not exists keyword_import_id uuid;

alter table public.prompt_suggestions drop constraint if exists prompt_suggestions_source_check;
alter table public.prompt_suggestions add constraint prompt_suggestions_source_check
  check (source = any (array['llm', 'heuristic', 'gsc', 'ga', 'catalog', 'business_hub', 'chatgpt', 'keyword_import']))
  not valid;
alter table public.prompt_suggestions validate constraint prompt_suggestions_source_check;
