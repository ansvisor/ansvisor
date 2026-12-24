import { readFileSync, readdirSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00681: Stream to your SIEM, as the migration leaves it. Read from the SQL,
 * as the other migration tests here do.
 */

const DIR = new URL('../../../supabase/migrations/', import.meta.url);
const FILE = readdirSync(DIR).find((f) => /^\d{5}_log_streams\.sql$/.test(f));
const SQL = readFileSync(new URL(FILE, DIR), 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const STATEMENTS = (SQL.match(/(?:'(?:[^']|'')*'|\$\$[\s\S]*?\$\$|[^;'$])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('the log streams migration applies in seconds: schema and functions only', () => {
  it('adds two tables, their indexes, four functions and access, nothing else', () => {
    const allowed =
      /^(?:create table if not exists public\.log_stream(?:s|_deliveries) |create index if not exists log_stream|create or replace function public\.(?:claim_log_streams|log_stream_activity_rows|log_stream_scim_rows|log_stream_waiting)\(|alter table public\.log_stream(?:s|_deliveries) enable row level security$|revoke |grant |comment on |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into |create trigger/);
  });

  it('is the service role’s alone: the app checks the Admin and the plan', () => {
    for (const t of ['log_streams', 'log_stream_deliveries']) {
      expect(SQL).toContain(`revoke all on table public.${t} from anon, authenticated`);
      expect(SQL).toContain(`grant all on table public.${t} to service_role`);
    }
    expect(SQL).not.toContain('create policy');
    for (const fn of [
      'claim_log_streams',
      'log_stream_activity_rows',
      'log_stream_scim_rows',
      'log_stream_waiting',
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

  it('keeps one https stream a workspace, with the destinations and statuses the worker uses', () => {
    expect(SQL).toContain('organization_id uuid not null unique');
    expect(SQL).toContain("url ~ '^https://'");
    for (const v of [
      'splunk',
      'datadog',
      'elastic',
      'https',
      'streaming',
      'retrying',
      'paused',
      'activity',
      'scim',
    ]) {
      expect(SQL).toContain(`'${v}'`);
    }
  });

  it('reads each log after its place, settled, a page at a time, and skips a stream another pass holds', () => {
    expect(SQL).toContain('(created_at, id) > (p_after_at, p_after_id)');
    expect(SQL).toContain('(at, id) > (p_after_at, p_after_id)');
    expect(SQL).toContain('created_at < p_until');
    expect(SQL).toContain('for update skip locked');
    expect(SQL).toContain("status <> 'paused'");
  });
});
