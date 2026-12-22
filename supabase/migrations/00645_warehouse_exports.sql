-- ============================================================================
-- 00645: Warehouse exports — each brand's day as a file in the customer's bucket
-- ============================================================================
-- Enterprise (scale plan PR 18, owner 2026-12-17): every morning, after a
-- brand's tracking for the day is done, its day lands in the workspace's own
-- Amazon S3 or Google Cloud Storage bucket as two gzip files, every AI answer
-- and a small summary per platform, for Snowflake, BigQuery, Databricks or
-- Redshift to read. No key is stored: on S3 the customer's role trusts our
-- AWS account with the workspace's External ID; on GCS our service account
-- gets Storage Object Creator on the bucket. Write only, never read or delete.
--
--   * warehouse_exports: the workspace's one connection (where, how, which
--     brands) and how it last went.
--   * warehouse_export_files: one row a brand and day (UTC, as Visibility's
--     days): written, empty (no answers that day), failed, queued by a
--     person ("Write a past day…", a retry), or being written. The API's
--     sweep (warehouse-export-worker.js) writes the days that are due; it
--     takes a day by inserting or moving its row to 'writing' first, so two
--     servers never write the same day.
--
-- Both are read and written by the service role only: the app checks the
-- person is the workspace's Admin, and the plan, before it reads or changes
-- them (web lib/actions/warehouse-export.ts).
--
-- Schema only: two new, empty tables and their indexes.

create table if not exists public.warehouse_exports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('s3', 'gcs')),
  -- A bucket's name as both clouds allow it: 3–63 lower-case letters, digits, dots, dashes, underscores.
  bucket text not null check (bucket ~ '^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$'),
  -- The folder in the bucket, without slashes at either end ('' = the top).
  prefix text not null default '' check (char_length(prefix) <= 200),
  -- S3 only: the bucket's region and the role our account takes there.
  region text check (region is null or region ~ '^[a-z]{2}(-[a-z]+)+-[0-9]$'),
  role_arn text check (role_arn is null or role_arn ~ '^arn:aws[a-z-]*:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_/-]{1,512}$'),
  format text not null default 'ndjson' check (format in ('ndjson', 'csv')),
  -- The brands sent: null for all of them (new brands join on their own).
  brand_ids uuid[],
  status text not null default 'active' check (status in ('active', 'paused', 'failed')),
  -- The first day sent: the connect day, or 30 days before it when the
  -- history box was ticked. Days before it are never written on their own.
  start_day date not null,
  -- Why the last write failed (a short code), and since when it fails.
  last_error text check (last_error is null or char_length(last_error) <= 300),
  failing_since timestamptz,
  -- A failing connection is tried again from this time ("Try again now" sets it to now).
  retry_at timestamptz,
  last_written_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint warehouse_exports_s3_role
    check (provider <> 's3' or (role_arn is not null and region is not null)),
  constraint warehouse_exports_brands check (brand_ids is null or cardinality(brand_ids) > 0)
);

-- The sweep's list: the connections that write.
create index if not exists warehouse_exports_writing
  on public.warehouse_exports (status)
  where status in ('active', 'failed');

create table if not exists public.warehouse_export_files (
  id uuid primary key default gen_random_uuid(),
  export_id uuid not null references public.warehouse_exports (id) on delete cascade,
  brand_id uuid not null references public.brands (id) on delete cascade,
  day date not null,
  status text not null check (status in ('queued', 'writing', 'written', 'empty', 'failed')),
  row_count integer not null default 0 check (row_count >= 0),
  byte_size bigint not null default 0 check (byte_size >= 0),
  -- The files of this day already in the bucket: a retry skips them (a
  -- Storage Object Creator may add a file, not replace it).
  written_keys text[] not null default '{}',
  error text check (error is null or char_length(error) <= 300),
  attempts integer not null default 0 check (attempts >= 0),
  written_at timestamptz,
  -- When a server took the day ('writing'); one quiet for long is taken again.
  claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (export_id, brand_id, day)
);

-- The panel's list (the last 30 days, newest first) and the sweep's look-ups.
create index if not exists warehouse_export_files_export_day
  on public.warehouse_export_files (export_id, day desc);

-- A brand's rows go with it (on delete cascade).
create index if not exists warehouse_export_files_brand
  on public.warehouse_export_files (brand_id);

alter table public.warehouse_exports enable row level security;
alter table public.warehouse_export_files enable row level security;
revoke all on table public.warehouse_exports from anon, authenticated;
revoke all on table public.warehouse_export_files from anon, authenticated;
grant all on table public.warehouse_exports to service_role;
grant all on table public.warehouse_export_files to service_role;

comment on table public.warehouse_exports is
  'Warehouse exports (00645, Enterprise): a workspace''s connection to its own S3 or GCS bucket, where each brand''s day is written as gzip files every morning. Service role only; the app checks the Admin and the plan.';

comment on table public.warehouse_export_files is
  'Warehouse exports (00645): one row per brand and UTC day — written, empty, failed, queued or being written. Written by the API''s sweep (warehouse-export-worker.js). Service role only.';

notify pgrst, 'reload schema';
