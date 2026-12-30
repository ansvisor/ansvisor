-- ============================================================================
-- 00809: your own comment on a report (#4266)
-- ============================================================================
-- A saved report stays the snapshot it was (00023): its payload is never
-- touched. The comment is kept beside it, so it can be written and changed
-- afterwards. Members read it with the report (reports_member_select); there
-- is still no UPDATE policy, so only the app's own action writes it, after
-- its role, brand and plan checks.
--
-- Schema only, applied in seconds.

set lock_timeout = '5s';

alter table public.reports
  add column if not exists comment text,
  add column if not exists comment_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'reports_comment_length' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports
      add constraint reports_comment_length check (char_length(comment) between 1 and 1500);
  end if;
end;
$$;

comment on column public.reports.comment is
  'What an Admin or a Manager wrote for the report''s readers (#4266): plain text, up to 1,500 characters; null for none. Shown above the executive summary on the page, the shared link, the PDF and the deck.';

notify pgrst, 'reload schema';
