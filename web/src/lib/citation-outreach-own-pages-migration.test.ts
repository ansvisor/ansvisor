// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00611: the Outreach list's step 2 starts from the brand's own cited pages
 * (its daily URL rollups) instead of every brand's pages on the picked sites,
 * which ran past the statement timeout on a live brand (12 Dec 2026). The
 * repository has no database tests, so the SQL is read, as for 00601.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};
const RAW = read('00611_');
const BEFORE = read('00601_');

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

const fn = (raw: string) =>
  oneLine(raw.match(/create or replace function public\.citation_outreach\s*\([\s\S]*?\$\$;/i)![0]);
const body = (raw: string) => oneLine(raw.match(/\$\$([\s\S]*?)\$\$/)![1]);
const BODY = body(RAW);
const SIGNATURE =
  'public.citation_outreach( uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer )';

/** A CTE's body, from `name as [materialized] (` to the next CTE. */
function cte(name: string): string {
  const m = BODY.match(
    new RegExp(String.raw`\b${name} as (?:materialized )?\((.*?)\), \w+ as (?:materialized )?\(`),
  );
  if (!m) throw new Error(`no CTE ${name}`);
  return m[1];
}

describe('00611 applies in seconds: schema and functions only', () => {
  it('replaces one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.citation_outreach\(|revoke |grant |comment on function )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table)\b/,
    );
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('keeps 00601’s signature, settings and grants', () => {
    const head = (raw: string) => fn(raw).split(' as $$')[0];
    expect(head(RAW)).toBe(head(BEFORE));
    expect(STATEMENTS).toContain(`revoke all on function ${SIGNATURE} from public, anon`);
    expect(STATEMENTS).toContain(
      `grant execute on function ${SIGNATURE} to authenticated, service_role`,
    );
  });
});

describe('citation_outreach (00611)', () => {
  it('changes step 2 only: access, step 1 and the lists are 00601’s', () => {
    const before = body(BEFORE);
    const step1 = (b: string) => b.slice(0, b.indexOf(' own_urls as materialized ('));
    expect(step1(BODY)).toBe(before.slice(0, before.indexOf(' gap as materialized (')));
    const lists = (b: string) => b.slice(b.indexOf(' seen as ('));
    expect(lists(BODY)).toBe(lists(before));
  });

  it("starts from the brand's own cited pages, never every brand's pages on a site", () => {
    const own = cte('own_urls');
    expect(own).toContain('from public.citation_url_daily u where u.brand_id = p_brand_id');
    // A superset: a day either side of the window, and no topic filter.
    expect(own).toContain('u.day >= p_day_from - 1');
    expect(own).toContain('u.day <= p_day_to + 1');
    expect(own).not.toContain('topic');
    expect(cte('own_pages')).toContain('join public.citation_urls cu on cu.id = ou.url_id');
    expect(cte('picked_pages')).toContain('where op.domain in (select k.d from picked k)');
    expect(BODY).not.toMatch(/cu\.domain = k\.d/);
  });

  it('applies the window to the raw citations, and reads each answer by its key', () => {
    const cits = cte('gap_cits');
    expect(cits).toContain(
      'join public.prompt_result_citations c on c.url_id = pp.id and c.brand_id = p_brand_id',
    );
    expect(cits).toContain('(v_from is null or c.created_at >= v_from)');
    expect(cits).toContain('(v_to is null or c.created_at < v_to)');
    expect(cits).toContain('(not v_raw or c.prompt_result_id in (select r.rid from res r))');

    const gap = cte('gap');
    expect(gap).toContain('from gap_cits gc cross join lateral (');
    expect(gap).toContain('where r.id = gc.rid and r.brand_id = p_brand_id');
    expect(gap).toMatch(/limit 1 \) pr ?$/);
  });

  it('keeps the gap answers’ filters: a competitor named, the brand not', () => {
    const gap = cte('gap');
    expect(gap).toContain("r.platform <> 'chatgpt-shopping'");
    expect(gap).toContain('coalesce(r.mention_count, 0) = 0');
    expect(gap).toContain("jsonb_typeof(r.competitor_mentions) = 'array'");
    expect(gap).toContain(
      "jsonb_path_exists(r.competitor_mentions, '$[*] ? (@.mention_count > 0)')",
    );
    expect(gap).toContain('(p_models is null or r.model_used = any(p_models))');
    expect(gap).toContain('(p_regions is null or r.region = any(p_regions))');
    expect(gap).toContain('(p_prompt_ids is null or r.prompt_id = any(p_prompt_ids))');
    expect(gap).toContain('pp.topic_id = any(p_topic_ids)');
  });

  it('reads nothing about people: no e-mail, contact or profile', () => {
    expect(RAW.toLowerCase().replace(/--[^\n]*/g, '')).not.toMatch(
      /e-?mail|contact|profiles|auth\.users/,
    );
  });
});
