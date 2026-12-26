// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 00727: Overview's competitors read, one window at a time. No database tests here, so the SQL is read. */

const RAW = readFileSync(
  fileURLToPath(
    new URL('../../../supabase/migrations/00727_overview_competitor_sides.sql', import.meta.url),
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

describe('the Overview competitor sides migration', () => {
  it('adds one function and touches no table, index or data', () => {
    const allowed =
      /^(?:create or replace function public\.insights_window_competitors_side_daily\(|revoke all on function |grant execute on function |comment on function )/;
    expect(statements.filter((s) => !allowed.test(s))).toEqual([]);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toMatch(/\b(?:insert|update|delete|truncate|alter|drop)\b/);
  });

  it('checks the caller’s access to the brand before reading, and is closed to visitors', () => {
    const [body] = bodies;
    const check = body.indexOf('and not public.can_access_brand(p_brand_id) then return null');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(body.indexOf(' from public.'));
    expect(statements.filter((s) => s.endsWith('from public, anon'))).toHaveLength(1);
  });

  it('keeps every rollup read to this brand', () => {
    const [body] = bodies;
    const reads = body.match(/from public\.insights_\w+ /g) ?? [];
    expect(reads).toHaveLength(5);
    expect(body.match(/\w+\.brand_id = p_brand_id and \(p_models/g)).toHaveLength(reads.length);
  });
});
