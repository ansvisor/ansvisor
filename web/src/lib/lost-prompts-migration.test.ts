// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00591: Visibility › Lost this week. The repository has no database tests,
 * so the SQL is read: one read-only function and nothing else (a migration
 * applies in seconds: schema and functions only), with the brand-access
 * check the Insights functions make (00434), over 21 days of the
 * prompt-grain rollups.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00591_'));
const sql = file ? readFileSync(`${dir}/${file}`, 'utf8') : '';
const oneLine = sql
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const body = oneLine.match(/as \$\$(.*)\$\$;/)?.[1] ?? '';
const statements = oneLine
  .replace(/\$\$.*?\$\$/g, '$$$$')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

describe('00591_visibility_lost_prompts', () => {
  it('only creates the function and describes it', () => {
    expect(file).toBe('00591_visibility_lost_prompts.sql');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^create or replace function public\.visibility_lost_prompts\(/);
    expect(statements[1]).toMatch(
      /^comment on function public\.visibility_lost_prompts\(uuid, text, uuid, date\)/,
    );
  });

  it('reads past RLS only for a brand the caller can see', () => {
    expect(statements[0]).toContain('security definer');
    expect(statements[0]).toContain('stable');
    expect(statements[0]).toContain("set search_path to 'public'");
    expect(body).toMatch(
      /^ declare v_to date; v_result jsonb; begin if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null; end if;/,
    );
  });

  it('ends the week on p_to when given, else on the brand’s latest rollup day', () => {
    expect(statements[0]).toContain('p_to date default null');
    expect(body).toContain(
      'v_to := p_to; if v_to is null then select max(d.day) into v_to from public.insights_prompt_daily d where d.brand_id = p_brand_id; end if;',
    );
  });

  it('writes nothing', () => {
    expect(body).not.toMatch(/\b(insert|update|delete|truncate|alter|drop)\b/);
  });

  it('keeps every read to the brand, and to three weeks of rollups', () => {
    expect(body).toContain('where d.brand_id = p_brand_id');
    expect(body).toContain('where ps.brand_id = p_brand_id');
    expect(body).toContain('where cpd.brand_id = p_brand_id');
    expect(body).toContain('c.brand_id = p_brand_id');
    expect(body).toContain('d.day between v_to - 20 and v_to');
    expect(body).toContain('cpd.day between v_to - 13 and v_to');
  });

  it('calls a spot lost when the brand is gone from it, or named 2 or more places lower', () => {
    expect(body).toContain("when coalesce(c.mentions0, 0) = 0 then 'gone'");
    expect(body).toContain("when round(c.position0) - round(c.position1) >= 2 then 'dropped'");
    // Only where it was named last week, and this week has answers.
    expect(body).toContain(
      'when coalesce(c.answers1, 0) > 0 and coalesce(c.mentions1, 0) > 0 and coalesce(c.answers0, 0) > 0',
    );
  });

  it('names the live competitor that gained the most there, and leaves out deleted ones', () => {
    expect(body).toContain(
      'join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id',
    );
    expect(body).toContain('(cc.mentions0 - cc.mentions1) desc, cc.mentions0 desc');
  });

  it('says when a row read predates the rollups’ newer columns, as chat_why_cells does', () => {
    expect(body).toContain('(d.mention_answers is null or d.negative_count is null) as stale');
    expect(body).toContain("'complete', not exists (select 1 from brand_rows r where r.stale)");
  });

  it('caps the list', () => {
    expect(body).toContain('limit 200');
  });
});
