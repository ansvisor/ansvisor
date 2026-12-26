// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00686: Citations › Google vs AI's read (#3481). The repository has no
 * database tests, so the SQL is read: one function, nothing filled, the brand
 * checked, both sides over the same 28 days.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00686_'));
if (!file) throw new Error('no migration 00686');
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

describe('00686 applies in seconds: functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:set lock_timeout|reset lock_timeout|create or replace function public\.citation_google_vs_ai\(|revoke |grant |comment on function |notify pgrst)/;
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
      /revoke execute on function public\.citation_google_vs_ai\([^)]*\) from public, anon/,
    );
  });

  it('reads the one brand, both sides over the same 28 days ending on Search Console’s last day', () => {
    expect(BODY).toContain(
      'select max(g.date) into v_day_to from public.gsc_page_stats g where g.brand_id = p_brand_id',
    );
    expect(BODY).toContain('v_day_from := v_day_to - 27');
    expect(BODY).toContain('g.brand_id = p_brand_id and g.date between v_day_from and v_day_to');
    expect(BODY).toContain('u.brand_id = p_brand_id and u.day between v_day_from and v_day_to');
    expect(BODY).toContain('from public.brand_domains bd where bd.brand_id = p_brand_id');
    expect(BODY).not.toContain('prompt_result_citations');
  });

  it('keys Search Console pages by page_key and weights the position by impressions', () => {
    expect(BODY).toContain('group by g.page_key');
    expect(BODY).toContain('sum(g.position * g.impressions) / sum(g.impressions)');
  });
});
