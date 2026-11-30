-- ============================================================================
-- 00571: integration requests (Settings › Integrations, Coming soon)
-- ============================================================================
-- Settings › Integrations lists the integrations in the works (web
-- src/config/integrations-soon.ts), each with an I want this button, and a
-- "Don't see yours?" box for one it doesn't list. Each request is a row here,
-- for the team to see which ones people want first.
--
--   * integration_key: a Coming soon key (shopify, ghost …), or 'other' for a
--     "Don't see yours?" request, whose words are its note. The web checks a
--     key against its list; here only its shape is checked.
--   * One row per person and key (I want this again takes it back, a delete);
--     'other' rows add up, at most 5 a day per person, and are never taken
--     back, so the daily limit holds.
--   * brand_id: the brand on screen when it was asked for, when one was.
--
-- Schema only: a new, empty table, no backfill. The web writes it as the
-- person (lib/actions/integration-requests.ts), never with the service role:
-- row-level security keeps every row the person's own, in their own
-- organization, on a brand they can access. Ansvisor's team reads the counts
-- with the service role. No update: a request is added or taken back.

create table if not exists public.integration_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- A Coming soon key or 'other': lowercase words joined by dashes.
  integration_key text not null check (
    char_length(integration_key) <= 40
    and integration_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  -- The person's words, only on an 'other' request.
  note text check (note is null or char_length(note) between 2 and 200),
  created_at timestamptz not null default now(),
  constraint integration_requests_note_only_other
    check ((integration_key = 'other') = (note is not null))
);

-- One request per person for each listed integration; 'other' rows add up.
create unique index if not exists integration_requests_one_per_key
  on public.integration_requests (organization_id, user_id, integration_key)
  where integration_key <> 'other';

-- The person's own requests, newest first: the page's read and the daily limit.
create index if not exists integration_requests_user_created_idx
  on public.integration_requests (user_id, created_at desc);

-- ─── The daily limits ───────────────────────────────────────────────────────
-- At most 5 "Don't see yours?" requests a day per person, and 60 rows of any
-- kind, so the table can't be filled through the API around the page. Counted
-- as the table's owner, whatever the caller may read.

create or replace function public.integration_requests_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_others integer;
  v_all integer;
begin
  select count(*) filter (where r.integration_key = 'other'), count(*)
    into v_others, v_all
    from public.integration_requests r
   where r.user_id = new.user_id
     and r.created_at > now() - interval '1 day';
  if (new.integration_key = 'other' and v_others >= 5) or v_all >= 60 then
    raise exception 'integration_requests: daily limit reached'
      using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke execute on function public.integration_requests_limit() from public, anon, authenticated;

drop trigger if exists trg_integration_requests_limit on public.integration_requests;
create trigger trg_integration_requests_limit
  before insert on public.integration_requests
  for each row execute function public.integration_requests_limit();

-- ─── Who reads and writes ───────────────────────────────────────────────────
-- The person, on their own rows, in their own organization. A row made on a
-- brand is theirs while they can access that brand (00388); one made on no
-- brand stays theirs. A demo brand's rows are refused (00381): the demo asks
-- for nothing.

alter table public.integration_requests enable row level security;
revoke all on table public.integration_requests from anon, authenticated;
grant select, insert, delete on table public.integration_requests to authenticated;
grant all on table public.integration_requests to service_role;

drop policy if exists "integration_requests: read own" on public.integration_requests;
create policy "integration_requests: read own"
  on public.integration_requests
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and organization_id in (
      select p.organization_id from public.profiles p where p.id = (select auth.uid())
    )
    and (brand_id is null or public.can_access_brand(brand_id))
  );

-- Added as the person, in their organization, on no brand or one they can access.
drop policy if exists "integration_requests: add own" on public.integration_requests;
create policy "integration_requests: add own"
  on public.integration_requests
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and organization_id in (
      select p.organization_id from public.profiles p where p.id = (select auth.uid())
    )
    and (
      brand_id is null
      or (
        public.can_access_brand(brand_id)
        and exists (
          select 1
          from public.brands b
          where b.id = integration_requests.brand_id
            and b.organization_id = integration_requests.organization_id
        )
      )
    )
  );

-- I want this, clicked again: the person's own request for a listed integration.
drop policy if exists "integration_requests: withdraw own" on public.integration_requests;
create policy "integration_requests: withdraw own"
  on public.integration_requests
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and integration_key <> 'other'
    and organization_id in (
      select p.organization_id from public.profiles p where p.id = (select auth.uid())
    )
    and (brand_id is null or public.can_access_brand(brand_id))
  );

drop trigger if exists integration_requests_refuse_demo_brand_writes on public.integration_requests;
create trigger integration_requests_refuse_demo_brand_writes
  before insert or update or delete on public.integration_requests
  for each row execute function public.refuse_demo_brand_writes();

comment on table public.integration_requests is
  'Requests for integrations still to come (00571): I want this on a Coming soon card (one row per person and key, taken back by deleting it) or a "Don''t see yours?" note (integration_key ''other'', at most 5 a day). The person adds, reads and takes back their own rows by RLS; the team reads the counts with the service role.';
comment on column public.integration_requests.integration_key is
  'A Coming soon key from web src/config/integrations-soon.ts, or ''other'' for a "Don''t see yours?" request.';
comment on column public.integration_requests.note is
  'The person''s words on an ''other'' request (2–200 characters); null otherwise.';

notify pgrst, 'reload schema';
