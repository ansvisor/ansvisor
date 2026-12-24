import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00690: BigQuery as a warehouse export's destination, as the migration
 * leaves it. Read from the SQL, as the other migration tests here do.
 */

const RAW = readFileSync(
  new URL('../../../supabase/migrations/00690_warehouse_export_bigquery.sql', import.meta.url),
  'utf8',
);
const SQL = RAW.replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const STATEMENTS = (SQL.match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('00690 applies in seconds: schema only', () => {
  it('only changes warehouse_exports’ columns and checks', () => {
    const allowed =
      /^(?:alter table public\.warehouse_exports |comment on column public\.warehouse_exports\.|notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into |\bupdate public\.|\bdelete from /);
  });

  it('adds checks without locking the table while they are checked', () => {
    for (const name of [
      'warehouse_exports_provider_check',
      'warehouse_exports_bucket_needed',
      'warehouse_exports_bigquery_dataset',
    ]) {
      expect(SQL).toMatch(new RegExp(`add constraint ${name} check .* not valid`));
      expect(SQL).toContain(`validate constraint ${name}`);
    }
  });

  it('keeps the bucket for s3 and gcs, and a dataset for bigquery', () => {
    expect(SQL).toContain("check (provider in ('s3', 'gcs', 'bigquery'))");
    expect(SQL).toContain("check (provider = 'bigquery' or bucket is not null)");
    expect(SQL).toContain('add column if not exists bq_project text');
    expect(SQL).toContain('add column if not exists bq_dataset text');
  });
});
