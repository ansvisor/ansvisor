-- ============================================================================
-- 00749: answers that likely mean something else with the brand's name (#3533)
-- ============================================================================
-- An answer can name the brand while it means another company, a person or a
-- place called the same. The entities each answer names are kept since 00653;
-- the server now judges each new answer by fixed rules
-- (server/src/lib/brand-confusion.js) and keeps the likely ones here.
--
-- One row per flagged answer and none for the rest: the Mentions tab counts
-- and lists them from this small table instead of reading every answer's
-- entities. A note only: no mention, score or sentiment changes with it.
--
-- Members who may see the brand read it; only the server writes.
--
-- Schema only, applied in seconds: one new, empty table. Nothing is
-- backfilled: answers stored before it have no note.
--
-- Safe to run twice.

-- The foreign keys need a moment's lock on prompt_results and brands: give up
-- after 5 s instead of queueing their writes behind it (apply it again).
set lock_timeout = '5s';

create table if not exists public.prompt_result_name_notes (
  prompt_result_id uuid primary key references public.prompt_results (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  -- The answer's prompt; its answers go with it, and these rows with them.
  prompt_id uuid not null,
  -- 'site': the answer ties the name to another company's site (host).
  -- 'person', 'place': it types the name as a person or as geography.
  reason text not null
    constraint prompt_result_name_notes_reason check (reason in ('site', 'person', 'place')),
  host text
    constraint prompt_result_name_notes_host check ((reason = 'site') = (host is not null)),
  -- The answer's own created_at, so a window reads the same answers.
  created_at timestamptz not null
);

create index if not exists prompt_result_name_notes_brand_created_idx
  on public.prompt_result_name_notes (brand_id, created_at desc);
create index if not exists prompt_result_name_notes_prompt_idx
  on public.prompt_result_name_notes (prompt_id);

alter table public.prompt_result_name_notes enable row level security;
revoke all on table public.prompt_result_name_notes from anon, authenticated;
grant select on table public.prompt_result_name_notes to authenticated;
grant all on table public.prompt_result_name_notes to service_role;

drop policy if exists "prompt_result_name_notes: member read" on public.prompt_result_name_notes;
create policy "prompt_result_name_notes: member read"
  on public.prompt_result_name_notes
  for select
  to authenticated
  using (brand_id in (select public.user_brand_ids()));

comment on table public.prompt_result_name_notes is
  'Answers whose brand name likely means another company, a person or a place (#3533, 00749), one row each, judged by fixed rules when the answer is stored. A note beside the figures: it changes none.';

reset lock_timeout;

notify pgrst, 'reload schema';
