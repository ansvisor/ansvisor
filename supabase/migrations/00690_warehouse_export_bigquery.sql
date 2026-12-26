-- ============================================================================
-- 00690: Warehouse exports straight into the customer's BigQuery dataset
-- ============================================================================
-- Enterprise (owner, 2026-12-24): beside the S3 and GCS buckets (00645), a
-- workspace can send each brand's day straight into a BigQuery dataset of
-- its own. The customer creates the dataset, gives our service account
-- BigQuery Data Editor on it, and labels it with the workspace's id; we
-- create the tables `answers` and `summary` (partitioned by day, clustered
-- by brand) and load each brand's day after its last run
-- (warehouse-bigquery.js).
--
--   * warehouse_exports.provider: 'bigquery' joins 's3' and 'gcs'.
--   * warehouse_exports.bq_project, bq_dataset: where the dataset is.
--   * warehouse_exports.bucket: no longer required, as a dataset has none;
--     still required for 's3' and 'gcs'.
--
-- Schema only. warehouse_exports holds one row per workspace (a few dozen
-- at most), so the checks are added NOT VALID and validated right away.
--
-- Safe to run twice.

alter table public.warehouse_exports
  add column if not exists bq_project text,
  add column if not exists bq_dataset text;

alter table public.warehouse_exports alter column bucket drop not null;

alter table public.warehouse_exports drop constraint if exists warehouse_exports_provider_check;
alter table public.warehouse_exports add constraint warehouse_exports_provider_check
  check (provider in ('s3', 'gcs', 'bigquery')) not valid;
alter table public.warehouse_exports validate constraint warehouse_exports_provider_check;

-- A bucket for 's3' and 'gcs'; a project and dataset for 'bigquery'.
alter table public.warehouse_exports drop constraint if exists warehouse_exports_bucket_needed;
alter table public.warehouse_exports add constraint warehouse_exports_bucket_needed
  check (provider = 'bigquery' or bucket is not null) not valid;
alter table public.warehouse_exports validate constraint warehouse_exports_bucket_needed;

alter table public.warehouse_exports drop constraint if exists warehouse_exports_bigquery_dataset;
alter table public.warehouse_exports add constraint warehouse_exports_bigquery_dataset
  check (
    provider <> 'bigquery'
    or (
      bq_project is not null
      and bq_dataset is not null
      -- Google Cloud project ids: 6–30 lower-case letters, digits and dashes.
      and bq_project ~ '^[a-z][a-z0-9-]{4,28}[a-z0-9]$'
      -- Dataset ids: letters, digits and underscores.
      and bq_dataset ~ '^[A-Za-z0-9_]+$' and char_length(bq_dataset) <= 1024
    )
  ) not valid;
alter table public.warehouse_exports validate constraint warehouse_exports_bigquery_dataset;

comment on column public.warehouse_exports.bq_project is
  'BigQuery only (00690): the Google Cloud project that holds the dataset.';
comment on column public.warehouse_exports.bq_dataset is
  'BigQuery only (00690): the dataset the tables answers and summary are written to. It must carry the label ansvisor_workspace = the workspace''s id.';

notify pgrst, 'reload schema';
