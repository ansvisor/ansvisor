// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00668: Citations › Decay's page drawer (#3648). The repository has no
 * database tests, so the SQL is read: one function, nothing filled, every
 * citation and answer read limited to the brand.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00668_'));
if (!file) throw new Error('no migration 00668');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Bodies and quoted text (the comment's ';') don't split statements.
const STATEMENTS = oneLine(
  RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$').replace(/'(?:[^']|'')*'/g, "''"),
)
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);

describe('00668 applies in seconds: functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:set lock_timeout|reset lock_timeout|create or replace function public\.citation_url_decay_detail\(|revoke |grant |comment on function |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table)\b/,
    );
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('answers only a person who can access the brand, or the service role', () => {
    expect(BODY).toMatch(
      /if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null;/,
    );
    expect(oneLine(RAW)).toMatch(
      /revoke execute on function public\.citation_url_decay_detail\([^)]*\) from public, anon/,
    );
  });

  it("reads the one page's citations and the brand's answers only", () => {
    expect(BODY).toContain('where c.url_id = v_url_id and c.brand_id = p_brand_id');
    expect(BODY).toContain('and pr.brand_id = p_brand_id');
    expect(BODY).toContain('on pr.brand_id = p_brand_id and pr.prompt_id = p.prompt_id');
    // Another page's citations come only from those brand answers.
    expect(BODY).toContain('join public.prompt_result_citations c on c.prompt_result_id = s.id');
  });
});
