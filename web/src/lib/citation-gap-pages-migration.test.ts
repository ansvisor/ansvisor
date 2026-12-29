// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00776: the pages of Competitor Gaps' sites. The repository has no database
 * tests, so the SQL is read: one function, read only, and closed to anyone
 * who can't see the brand.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00776_'));
if (!file) throw new Error('no migration 00776');
const sql = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

describe('00776', () => {
  it('adds a read-only function and nothing else', () => {
    expect(sql.match(/create or replace function/g)).toHaveLength(1);
    expect(sql).not.toMatch(
      /\b(?:insert into|update \w+ set|delete from|truncate|create table|alter table|create (?:unique )?index)\b/,
    );
  });

  it('answers only people who can see the brand, never anonymous visitors', () => {
    expect(sql).toMatch(
      /auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null/,
    );
    expect(sql).toMatch(
      /revoke all on function public\.citation_gap_pages\([^)]*\) from public, anon;/,
    );
  });

  it("reads only the brand's own answers", () => {
    expect(sql).toContain('r.brand_id = p_brand_id');
    expect(sql.match(/c\.brand_id = p_brand_id/g)).toHaveLength(2);
    expect(sql).toContain("r.platform <> 'chatgpt-shopping'");
  });
});
