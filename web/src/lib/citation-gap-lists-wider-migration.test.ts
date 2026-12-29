// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00767: Competitor Gaps and the Outreach list hold the sites cited beside
 * the brand too. The repository has no database tests, so the SQL is read:
 * functions only, each dropped one made and granted again, and the brand's
 * own answers left out of the Outreach list's pages and prompts.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00767_'));
if (!file) throw new Error('no migration 00767');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const body = (name: string) =>
  oneLine(
    RAW.match(
      new RegExp(
        String.raw`create or replace function public\.${name}\([\s\S]*?\$\$([\s\S]*?)\$\$`,
      ),
    )![1],
  );
const OUTSIDE = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, ''));

describe('00767', () => {
  it('touches functions only, and changes no data', () => {
    expect(OUTSIDE).not.toMatch(/\b(?:create (?:unique )?index|create table|alter table|insert)\b/);
    for (const name of ['citation_gaps_daily_json', 'citation_outreach']) {
      expect(body(name)).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
    }
  });

  it.each(['citation_outreach', 'citation_gap_domains', 'citation_competitor_sources'])(
    'drops %s and grants it again, never to anonymous visitors',
    (name) => {
      expect(OUTSIDE).toContain(`drop function if exists public.${name}(`);
      expect(OUTSIDE).toMatch(
        new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon;`),
      );
      expect(OUTSIDE).toMatch(
        new RegExp(
          `grant execute on function public\\.${name}\\([^)]*\\) to authenticated, service_role;`,
        ),
      );
      expect(body(name)).toMatch(/can_access_brand\(p_brand_id\)/);
    },
  );

  it('keeps the lists the Gap class and the API read, and adds the wider ones', () => {
    const json = body('citation_gaps_daily_json');
    expect(json).toContain('where s.pa = 0');
    for (const key of ['gaps', 'wide', 'missing', 'sources']) expect(json).toContain(`'${key}'`);
  });

  it('leaves the answers citing the brand out of a site’s pages and prompts', () => {
    expect(body('citation_outreach')).toContain(
      'where not exists (select 1 from own_cited oc where oc.rid = gc.rid)',
    );
  });
});
