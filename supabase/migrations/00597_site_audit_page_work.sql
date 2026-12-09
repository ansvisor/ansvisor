-- ============================================================================
-- 00597: a work status for each audited page (Site Audit › Pages)
-- ============================================================================
-- A team marks where it is with fixing an audited page, as Tracked Prompts
-- does for prompts (prompts.work_status): to do, in progress or done. One
-- row per page of a brand; no row means no status yet, so nothing needs
-- filling in for the pages audited before.
--
-- page_key is the page as the Pages list groups its audits (history.js
-- pageKey, lowercased as opportunities.js opportunityKey): the host without
-- "www." and the path without a trailing slash, so every spelling of a page
-- shares its row. Its own table, not site_audit_page_prefs: that one's rows
-- are pins and exclusions the auto-audit reads.
--
-- Schema only: a new, empty table. The server writes it with the service
-- role (PUT /api/audits/pages/work-status, admins and managers); members of
-- the brand's organization may read it, as site_audit_page_prefs (00165).

create table if not exists public.site_audit_page_work (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  page_key text not null,
  work_status text not null check (work_status in ('todo', 'in_progress', 'done')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, page_key)
);

alter table public.site_audit_page_work enable row level security;

create policy site_audit_page_work_member_select on public.site_audit_page_work
  for select using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

comment on table public.site_audit_page_work is
  'Site Audit › Pages: each audited page''s work status (todo, in_progress, done), by brand and page key; no row = no status.';

notify pgrst, 'reload schema';
