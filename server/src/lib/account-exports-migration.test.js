import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00642: account exports, as the migration leaves them. Read from the SQL,
 * as the other migration tests here do: the repository has no database tests.
 */

const RAW = readFileSync(
  new URL('../../../supabase/migrations/00642_account_exports.sql', import.meta.url),
  'utf8',
);
const oneLine = (sql) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const SQL = oneLine(RAW);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)[1]);
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);

describe('00642 applies in seconds: schema and functions only', () => {
  it('adds a table, its indexes and access, and the claim function', () => {
    const allowed =
      /^(?:create table if not exists public\.account_exports |create index if not exists account_exports_|alter table public\.account_exports enable row level security$|revoke |grant |drop policy if exists |create policy |comment on |create or replace function public\.claim_account_export\(|notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into public\.|\bupdate public\.(?!account_exports e)/);
  });

  it('lets only the workspace’s Admins read its exports', () => {
    expect(SQL).toContain('revoke all on table public.account_exports from anon, authenticated');
    expect(SQL).toContain('grant select on table public.account_exports to authenticated');
    expect(SQL).toMatch(/for select to authenticated using \( organization_id in \(/);
    expect(SQL).toContain("p.role = 'admin'");
    expect(SQL).toContain(
      'revoke all on function public.claim_account_export(interval) from public, anon, authenticated',
    );
  });

  it('keeps the scopes, formats and statuses the worker uses', () => {
    for (const v of ['workspace', 'brands', 'csv', 'ndjson']) expect(SQL).toContain(`'${v}'`);
    for (const v of ['queued', 'running', 'ready', 'failed', 'expired', 'cancelled']) {
      expect(SQL).toContain(`'${v}'`);
    }
    expect(SQL).toContain("scope = 'workspace' or cardinality(brand_ids) > 0");
  });

  it('takes each export once: skip locked, queued or stale', () => {
    expect(BODY).toContain('for update skip locked');
    expect(BODY).toContain("q.status = 'queued'");
    expect(BODY).toContain('q.heartbeat_at < now() - p_stale');
  });
});
