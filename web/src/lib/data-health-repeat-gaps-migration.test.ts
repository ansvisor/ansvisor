// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00693: Data health's list of the prompts a platform keeps leaving empty.
 * The repository has no database tests, so the SQL is read: one function,
 * nothing filled, RLS deciding the brand, the last whole days only.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => /^\d{5}_data_health_repeat_gaps\.sql$/.test(name));
if (!file) throw new Error('no repeat gaps migration');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const STATEMENTS = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'))
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);

describe('the repeat gaps migration applies in seconds: a function only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:set lock_timeout|create or replace function public\.brand_repeat_gaps\(|revoke |grant |comment on function )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('reads with the member’s rights, stable', () => {
    expect(oneLine(RAW)).toMatch(/language sql stable security invoker/);
    expect(oneLine(RAW)).toContain('to authenticated, service_role');
  });

  it('counts whole days before today, leaves weekly prompts out, and keeps no AI Overview apart', () => {
    expect(BODY).toContain("(now() at time zone 'utc')::date - 1 as day_to");
    expect(BODY).toContain("coalesce(p.tracking_frequency, 'daily') <> 'weekly'");
    expect(BODY).toContain("filter (where e.reason = 'no_overview')");
    expect(BODY).toContain("coalesce(m.reason, 'no_answer')");
    expect(BODY).toContain('where p.empty_days >= p_min_days or p.no_overview_days >= p_min_days');
  });
});
