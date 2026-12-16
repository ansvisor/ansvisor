// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPORT_FORMATS, EXPORT_LAYOUTS, EXPORT_MAX_DAYS, EXPORT_STATUSES } from './answer-export';

/**
 * 00633: answer exports (Visibility › Export › All answers). The repository
 * has no database tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00633_'));
if (!file) throw new Error('no migration 00633');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(RAW);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);

describe('00633 applies in seconds: schema and functions only', () => {
  it('adds a table, its indexes and access, the claim function and a bucket', () => {
    const allowed =
      /^(?:create table if not exists public\.answer_exports |create index if not exists answer_exports_|alter table public\.answer_exports enable row level security$|revoke |grant |drop policy if exists |create policy |comment on |create or replace function public\.claim_answer_export\(|insert into storage\.buckets |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
  });

  it('keeps the formats, statuses and longest range the app uses', () => {
    for (const format of EXPORT_FORMATS) expect(SQL).toContain(`'${format}'`);
    for (const status of EXPORT_STATUSES) expect(SQL).toContain(`'${status}'`);
    for (const layout of EXPORT_LAYOUTS) expect(SQL).toContain(`'${layout}'`);
    expect(SQL).toContain("layout text not null default 'single'");
    expect(SQL).toContain(`< ${EXPORT_MAX_DAYS}`);
  });

  it('lets members read their brands’ exports and nothing more', () => {
    expect(SQL).toContain('revoke all on table public.answer_exports from anon, authenticated');
    expect(SQL).toContain('grant select on table public.answer_exports to authenticated');
    expect(SQL).toMatch(
      /for select to authenticated using \(\s?brand_id in \(select public\.user_brand_ids\(\)\)/,
    );
    expect(SQL).toContain(
      'revoke all on function public.claim_answer_export(interval) from public, anon, authenticated',
    );
  });

  it('takes each export once: skip locked, queued or stale', () => {
    expect(BODY).toContain('for update skip locked');
    expect(BODY).toContain("status = 'queued'");
    expect(BODY).toContain('heartbeat_at');
  });

  it('keeps the files in a private bucket', () => {
    expect(SQL).toMatch(
      /insert into storage\.buckets \(id, name, public\) values \('answer-exports', 'answer-exports', false\)/,
    );
  });
});
