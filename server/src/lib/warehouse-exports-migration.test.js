import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00645: warehouse exports, as the migration leaves them. Read from the SQL,
 * as the other migration tests here do: the repository has no database tests.
 */

const RAW = readFileSync(
  new URL('../../../supabase/migrations/00645_warehouse_exports.sql', import.meta.url),
  'utf8',
);
const SQL = RAW.replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const STATEMENTS = (SQL.match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('00645 applies in seconds: schema only', () => {
  it('adds two tables, their indexes and access, nothing else', () => {
    const allowed =
      /^(?:create table if not exists public\.warehouse_export(?:s|_files) |create index if not exists warehouse_export|alter table public\.warehouse_export(?:s|_files) enable row level security$|revoke |grant |comment on |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into |\bupdate public\./);
  });

  it('is the service role’s alone: the app checks the Admin and the plan', () => {
    for (const t of ['warehouse_exports', 'warehouse_export_files']) {
      expect(SQL).toContain(`revoke all on table public.${t} from anon, authenticated`);
      expect(SQL).toContain(`grant all on table public.${t} to service_role`);
    }
    expect(SQL).not.toContain('create policy');
    expect(SQL).not.toMatch(/grant select on table public\.warehouse_export\w* to authenticated/);
  });

  it('keeps the providers, formats and statuses the worker uses', () => {
    for (const v of ['s3', 'gcs', 'ndjson', 'csv', 'active', 'paused', 'failed']) {
      expect(SQL).toContain(`'${v}'`);
    }
    for (const v of ['queued', 'writing', 'written', 'empty']) expect(SQL).toContain(`'${v}'`);
    expect(SQL).toContain('organization_id uuid not null unique');
    expect(SQL).toContain('unique (export_id, brand_id, day)');
    expect(SQL).toContain("provider <> 's3' or (role_arn is not null and region is not null)");
  });
});
