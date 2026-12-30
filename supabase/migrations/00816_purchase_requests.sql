-- ============================================================================
-- 00816: Requests to buy more
-- ============================================================================
-- A customer asks for more than their plan holds (first: the questions a
-- customer simulation runs for), and Ansvisor's staff read it on the staff
-- Requests page and by e-mail.
--
--   * purchase_requests: what was asked, by whom, for which brand.
--   * purchase_request_settings: one row, whom the e-mail goes to. Empty: the
--     API's own address. Only the team's own domains, kept here too.
--
-- Read and written by the servers alone. Schema only: new, empty tables,
-- applied in seconds.

set lock_timeout = '5s';

create table if not exists public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  -- A person who deletes their account takes their requests with them.
  requested_by uuid not null references auth.users(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 320),
  kind text not null check (kind in ('simulation_questions')),
  amount integer not null check (amount between 1 and 1000000),
  period text not null check (period in ('month', 'year')),
  note text check (char_length(note) <= 1000),
  -- When an e-mail about it was accepted; null when none was.
  emailed_at timestamptz,
  -- Set by staff once it is dealt with, with who did.
  done_at timestamptz,
  done_by text,
  created_at timestamptz not null default now()
);

create index if not exists purchase_requests_org_idx
  on public.purchase_requests (organization_id, created_at desc);
create index if not exists purchase_requests_open_idx
  on public.purchase_requests (created_at desc)
  where done_at is null;

create table if not exists public.purchase_request_settings (
  id boolean primary key default true check (id),
  recipients text[] not null default '{}'::text[]
    check (
      cardinality(recipients) <= 20
      and array_to_string(recipients, ',') ~ '^([a-z0-9._%+-]+@(ansvisor\.com|empler\.ai)(,|$))*$'
    ),
  -- The language of the e-mail: that of the staff who last changed the list.
  locale text not null default 'en',
  updated_at timestamptz not null default now()
);

alter table public.purchase_requests enable row level security;
alter table public.purchase_request_settings enable row level security;
revoke all on table public.purchase_requests, public.purchase_request_settings
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.purchase_requests, public.purchase_request_settings to service_role;

comment on table public.purchase_requests is
  'Customers asking to buy more than their plan holds (00816), read by staff. For the servers only.';
comment on table public.purchase_request_settings is
  'One row: whom a purchase request is e-mailed to, and in which language (00816). For the servers only.';

reset lock_timeout;

notify pgrst, 'reload schema';
