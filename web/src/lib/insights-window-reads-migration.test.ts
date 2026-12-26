// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 00726: Overview's window reads in two passes. No database tests here, so the SQL is read. */

const RAW = readFileSync(
  fileURLToPath(
    new URL('../../../supabase/migrations/00726_overview_window_reads.sql', import.meta.url),
  ),
  'utf8',
);
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const bodies = [...RAW.matchAll(/\$function\$([\s\S]*?)\$function\$/g)].map((m) => oneLine(m[1]));
const statements = oneLine(
  RAW.replace(/\$function\$[\s\S]*?\$function\$/g, '$$$$').replace(/\$c\$[\s\S]*?\$c\$/g, "''"),
)
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

describe('the Overview window reads migration', () => {
  it('adds two functions and touches no table, index or data', () => {
    const allowed =
      /^(?:create or replace function public\.insights_window_(?:prompts|competitors)_daily\(|revoke all on function |grant execute on function |comment on function )/;
    expect(statements.filter((s) => !allowed.test(s))).toEqual([]);
    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(body).not.toMatch(/\b(?:insert|update|delete|truncate|alter|drop)\b/);
    }
  });

  it('checks the caller’s access to the brand before reading, and is closed to visitors', () => {
    for (const body of bodies) {
      const check = body.indexOf('and not public.can_access_brand(p_brand_id) then return null');
      expect(check).toBeGreaterThan(-1);
      expect(check).toBeLessThan(body.indexOf(' from public.'));
    }
    expect(statements.filter((s) => s.endsWith('from public, anon'))).toHaveLength(2);
  });

  it('reads each rollup’s rows once a pass, for this brand only', () => {
    const count = (body: string, table: string) => body.split(`from public.${table} `).length - 1;
    const [prompts, competitors] = bodies;
    expect(count(prompts, 'insights_prompt_daily')).toBe(1);
    expect(count(prompts, 'insights_competitor_prompt_daily')).toBe(0);
    expect(count(competitors, 'insights_prompt_daily')).toBe(1);
    expect(count(competitors, 'insights_competitor_prompt_daily')).toBe(1);
    for (const body of bodies) {
      const reads = body.match(/from public\.insights_\w+ /g) ?? [];
      expect(body.match(/\w+\.brand_id = p_brand_id and \(p_models/g)).toHaveLength(reads.length);
    }
  });
});
