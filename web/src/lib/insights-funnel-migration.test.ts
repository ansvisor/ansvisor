// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00590: Overview's Share of funnel. The repository has no database tests, so
 * the SQL is read: one read-only function and nothing else (a migration
 * applies in seconds: schema and functions only), with the brand-access
 * check the other Insights functions make (00434), reading the rollups the
 * Share of voice card adds up.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00590_'));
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

describe('00590_insights_funnel_share', () => {
  it('only creates the function and describes it', () => {
    expect(file).toBe('00590_insights_funnel_share.sql');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(
      /^create or replace function public\.insights_funnel_share_daily\(/,
    );
    expect(statements[1]).toMatch(
      /^comment on function public\.insights_funnel_share_daily\(uuid, date, date, text\[\], text, uuid\)/,
    );
  });

  it('reads past RLS only for a brand the caller can see', () => {
    expect(statements[0]).toContain('security definer');
    expect(statements[0]).toContain('stable');
    expect(statements[0]).toContain("set search_path to 'public'");
    expect(body).toMatch(
      /^ declare v_result jsonb; begin if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null; end if;/,
    );
  });

  it('writes nothing', () => {
    expect(body).not.toMatch(/\b(insert|update|delete|truncate|alter|drop)\b/);
  });

  it('keeps every read to the brand', () => {
    expect(body).toContain('where ps.brand_id = p_brand_id');
    expect(body).toContain('where d.brand_id = p_brand_id');
    expect(body).toContain('where cpd.brand_id = p_brand_id');
    expect(body).toContain('c.brand_id = p_brand_id');
  });

  it('adds up the mentions Share of voice adds up, by intent', () => {
    expect(body).toContain('sum(total_mentions) as mentions');
    expect(body).toContain('sum(mention_count) as mentions');
    expect(body).toContain('left join public.prompt_volumes pv on pv.prompt_id = p.id');
    expect(body).toContain('group by intent');
    expect(body).toContain(
      "'complete', not exists (select 1 from brand_rows where total_mentions is null)",
    );
  });

  it('takes the page’s window, models, region and topic', () => {
    for (const filter of [
      'd.day >= p_day_from',
      'd.day <= p_day_to',
      'd.model_used = any (p_models)',
      'd.region = p_region',
      'cpd.day >= p_day_from',
      'cpd.day <= p_day_to',
      'cpd.model_used = any (p_models)',
      'cpd.region = p_region',
      'p.topic_id = p_topic_id',
    ]) {
      expect(body).toContain(filter);
    }
  });
});
