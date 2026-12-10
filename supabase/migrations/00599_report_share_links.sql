-- Report share links (growth plan, first 10 PRs, PR8).
--
-- A read-only link to one saved report, for a client or a board: anyone
-- with the link reads that report, and nothing else, until it expires or
-- an Admin or a Manager turns it off. The link's token is shown once, when
-- it is made; only its SHA-256 is kept, so a leaked table gives no working
-- link. A report deleted takes its links with it.
--
-- RLS on with no policies: only the service role reads and writes this
-- table, after the member's own checks in the web app (lib/actions/
-- report-share.ts) and, for the public page, after the token's hash is
-- matched (lib/reports/share-link.ts).

create table if not exists public.report_share_links (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint report_share_links_expires_after_created check (expires_at > created_at)
);

create index if not exists report_share_links_report_idx
  on public.report_share_links (report_id, created_at desc);

alter table public.report_share_links enable row level security;
