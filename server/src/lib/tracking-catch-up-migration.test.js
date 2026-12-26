import { readFileSync, readdirSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00692: missing answers caught up the same day, as the migration leaves
 * it. Read from the SQL, as the other migration tests here do.
 */

const DIR = new URL('../../../supabase/migrations/', import.meta.url);
const FILE = readdirSync(DIR).find((f) => /^\d{5}_tracking_catch_up\.sql$/.test(f));
const SQL = readFileSync(new URL(FILE, DIR), 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const STATEMENTS = (SQL.match(/(?:'(?:[^']|'')*'|\$\$[\s\S]*?\$\$|[^;'$])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('the catch-up migration applies in seconds: schema and functions only', () => {
  it('adds a table, its indexes, a nullable column and three functions, nothing else', () => {
    const allowed =
      /^(?:set lock_timeout|create table if not exists public\.tracking_cell_misses |create index if not exists tracking_cell_misses_|alter table public\.tracking_cell_misses enable row level security$|drop policy if exists |create policy |alter table public\.tracking_runs add column if not exists catch_up_at timestamptz$|create or replace function public\.(?:record_tracking_miss|claim_tracking_retries|tracking_caught_up_by_brand)\(|revoke |grant |comment on )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    // Nothing filled: the only insert is inside the function body.
    expect(SQL.replace(/\$\$[\s\S]*?\$\$/g, '')).not.toMatch(
      /\binsert into |\bupdate public\.|create trigger/,
    );
  });

  it('keeps one row a cell a day, with the reasons the server writes', () => {
    expect(SQL).toContain('primary key (brand_id, prompt_id, platform, region, day)');
    expect(SQL).toContain("reason in ('failed', 'no_overview', 'wrong_location', 'no_answer')");
  });

  it('lets members read their brands’ rows, and only the server write', () => {
    expect(SQL).toContain('using (brand_id in (select public.user_brand_ids()))');
    expect(SQL).toContain('grant select on public.tracking_cell_misses to authenticated');
    for (const fn of [
      'record_tracking_miss',
      'claim_tracking_retries',
      'tracking_caught_up_by_brand',
    ]) {
      expect(SQL).toMatch(
        new RegExp(
          `revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`,
        ),
      );
      expect(SQL).toMatch(
        new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role`),
      );
    }
  });

  it('schedules a retry only for a failed job, while its retries last', () => {
    expect(SQL).toContain(
      "case when p_reason = 'failed' and p_max_retries > 0 then now() + p_retry_after end",
    );
    expect(SQL).toContain("when excluded.reason = 'failed' and m.retries < p_max_retries");
  });
});
