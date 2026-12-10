// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00601: Citations › Outreach list. The repository has no database tests, so
 * the SQL is read: one read-only function, nothing filled and no index; it
 * checks access first, picks the sites by Competitor Gaps' rule from its
 * daily rollups (a single prompt from the raw rows), and reads the picked
 * sites' pages, prompts and competitors. Nothing about people is read.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00601_'));
if (!file) throw new Error('no migration 00601');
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

const FN = oneLine(
  RAW.match(/create or replace function public\.citation_outreach\s*\([\s\S]*?\$\$;/i)![0],
);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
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

describe('00601 applies in seconds: schema and functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.citation_outreach\(|revoke |grant |comment on function )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table)\b/,
    );
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('is a stable read the subscription guard counts as a read', () => {
    expect(FN).toMatch(/\) language plpgsql stable security definer set search_path to 'public'/);
  });

  it('lets signed-in members call it, never anon', () => {
    expect(STATEMENTS).toContain(`revoke all on function ${SIGNATURE} from public, anon`);
    expect(STATEMENTS).toContain(
      `grant execute on function ${SIGNATURE} to authenticated, service_role`,
    );
  });
});

describe('citation_outreach', () => {
  it('checks access before anything else', () => {
    expect(BODY).toMatch(
      /^#variable_conflict use_column declare .*? begin if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return; end if;/,
    );
  });

  it('reads whole UTC days, and caps the list at 500 sites', () => {
    expect(BODY).toContain("v_from timestamptz := p_day_from::timestamp at time zone 'utc'");
    expect(BODY).toContain("v_to timestamptz := (p_day_to + 1)::timestamp at time zone 'utc'");
    expect(BODY).toContain('v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500)');
    expect(BODY).toContain('v_raw boolean := p_prompt_ids is not null');
  });

  it("picks the sites from Competitor Gaps' rollups unless a prompt is picked", () => {
    const rolled = cte('rolled');
    expect(rolled).toContain(
      'from public.citation_gap_domain_daily d where not v_raw and d.brand_id = p_brand_id',
    );
    expect(rolled).toContain('sum(d.gap_answers)::bigint as n');
    expect(rolled).toContain('sum(d.present_answers)::bigint as pa');
    expect(cte('res')).toMatch(
      /where v_raw and pr\.brand_id = p_brand_id and pr\.prompt_id = any\(p_prompt_ids\)/,
    );
  });

  it('lists a third-party site only when the brand is in none of its answers', () => {
    const picked = cte('picked');
    expect(picked).toContain('where c.pa = 0 and c.n >= v_min');
    expect(picked).toContain('not exists (select 1 from unnest(p_brand_domains) e');
    expect(picked).toContain('not exists (select 1 from unnest(p_competitor_domains) e');
    expect(picked).toContain('order by c.n desc, c.last_day desc nulls last, c.dm limit v_limit');
  });

  it("reads the picked sites' pages in the brand's answers that name a competitor and not the brand", () => {
    const gap = cte('gap');
    expect(gap).toContain('from picked k join public.citation_urls cu on cu.domain = k.d');
    expect(gap).toContain(
      'join public.prompt_result_citations c on c.url_id = cu.id and c.brand_id = p_brand_id',
    );
    expect(gap).toContain('pr.brand_id = p_brand_id');
    expect(gap).toContain("pr.platform <> 'chatgpt-shopping'");
    expect(gap).toContain('coalesce(pr.mention_count, 0) = 0');
    expect(gap).toContain(
      "jsonb_path_exists(pr.competitor_mentions, '$[*] ? (@.mention_count > 0)')",
    );
    expect(gap).toContain('(not v_raw or c.prompt_result_id in (select r.rid from res r))');
  });

  it('keeps 20 pages and 20 prompts per site, with their full counts', () => {
    expect(BODY.match(/filter \(where pc\.rk <= 20\) as list, count\(\*\) as cnt/g)).toHaveLength(
      2,
    );
  });

  it('reads nothing about people: no e-mail, contact or profile', () => {
    expect(RAW.toLowerCase().replace(/--[^\n]*/g, '')).not.toMatch(
      /e-?mail|contact|profiles|auth\.users/,
    );
  });
});
