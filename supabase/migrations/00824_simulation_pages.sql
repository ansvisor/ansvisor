-- ============================================================================
-- 00824: What a brand's own pages say, for the customer simulation
-- ============================================================================
-- When a simulation runs, a model looks through the brand's own pages the
-- answers cite and notes which of the things customers look for they say. It
-- is kept here so that a page that hasn't changed isn't read, or paid for,
-- again. What a result shows is copied into its prediction (00813), so an old
-- result stays as it was.
--
-- The page's text isn't kept: only its hash and the short quotes.
--
-- Read and written by the servers alone. Schema only: a new, empty table,
-- applied in seconds.

set lock_timeout = '5s';

create table if not exists public.simulation_pages (
  -- A hash of the brand and the address: an address can be too long for a key.
  page_key text primary key,
  brand_id uuid not null references public.brands(id) on delete cascade,
  url text not null,
  -- What the page said and the reader's version, as a hash.
  fingerprint text not null,
  -- False: it held only an error, a sign-in form or the like.
  content boolean not null,
  -- By the need's words: { says: yes | no | missing | unsure, quote }.
  facts jsonb not null default '{}'::jsonb check (jsonb_typeof(facts) = 'object'),
  read_at timestamptz not null default now()
);

create index if not exists simulation_pages_brand_idx
  on public.simulation_pages (brand_id);

alter table public.simulation_pages enable row level security;
revoke all on table public.simulation_pages from public, anon, authenticated;
grant select, insert, update, delete on table public.simulation_pages to service_role;

comment on table public.simulation_pages is
  'What a brand''s own pages say of the things customers look for (00824), kept so that an unchanged page is read once. For the servers only.';

notify pgrst, 'reload schema';
