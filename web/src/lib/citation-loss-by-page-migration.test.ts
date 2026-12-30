// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00780: a page's addresses count as one page in Citations › Decay and in the
 * Action Center's citation signals. The repository has no database tests, so
 * the SQL is read.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00780_'));
if (!file) throw new Error('no migration 00780');
const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

/** One function's text, from its create to the end of its body. */
const body = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  return SQL.slice(start, SQL.indexOf('$$;', start));
};

describe('00780 counts a page under one key', () => {
  it('creates functions only, and fills nothing', () => {
    expect(SQL).not.toMatch(/\b(?:create (?:unique )?index|create table|alter table)\b/);
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
  });

  it.each(['citation_url_decay', 'citation_url_decay_detail', 'ae_owned_citations'])(
    '%s compares by citation_page_key',
    (name) => {
      expect(body(name)).toContain('public.citation_page_key(');
    },
  );

  it('answers only a person who can access the brand, or the service role', () => {
    for (const name of ['citation_url_decay', 'citation_url_decay_detail']) {
      expect(body(name)).toMatch(
        /if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null;/,
      );
      expect(SQL).toMatch(
        new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon;`),
      );
    }
    expect(SQL).toMatch(
      /revoke all on function public\.ae_owned_citations\([^)]*\) from public, anon, authenticated;/,
    );
  });

  it("finds a page's addresses among the brand's own cited ones", () => {
    expect(body('citation_url_decay_detail')).toMatch(
      /from public\.citation_url_daily u where u\.brand_id = p_brand_id/,
    );
  });
});

describe("00781 opens a page's details by its addresses' ids", () => {
  const name81 = readdirSync(dir).find((name) => name.startsWith('00781_'));
  if (!name81) throw new Error('no migration 00781');
  const DETAIL = readFileSync(`${dir}/${name81}`, 'utf8')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();

  it('keeps one function, and its guard and grants', () => {
    expect(DETAIL).toMatch(/drop function if exists public\.citation_url_decay_detail\(/);
    expect(DETAIL).toMatch(
      /revoke execute on function public\.citation_url_decay_detail\([^)]*bigint\[\]\) from public, anon;/,
    );
    expect(
      DETAIL.match(/not public\.can_access_brand\(p_brand_id\) then return null;/g),
    ).toHaveLength(2);
  });

  it("reads only the brand's own citations, whatever ids it is given", () => {
    expect(DETAIL).toMatch(/c\.url_id = any \(v_url_ids\) and c\.brand_id = p_brand_id/);
  });
});

describe('00784 a platform that cites less is no fall', () => {
  const name = readdirSync(dir).find((each) => each.startsWith('00784_'))!;
  const NEXT = readFileSync(`${dir}/${name}`, 'utf8')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');

  it('changes the list only, still for the brand’s own people', () => {
    expect(NEXT.match(/create or replace function public\.\w+/g)).toEqual([
      'create or replace function public.citation_url_decay',
    ]);
    expect(NEXT).toMatch(/not public\.can_access_brand\(p_brand_id\) then return null;/);
    expect(NEXT).toMatch(/revoke execute on function [^;]* from public, anon;/);
  });

  it('gives the citations at each platform’s level, sites and pages apart', () => {
    expect(NEXT).toContain("'levels', to_jsonb(pp.levels)");
    expect(NEXT).toMatch(/s\.platform = c\.platform and s\.site = pu\.site/);
    expect(NEXT).toMatch(/when l\.day >= v_now then 1 when n\.answers is null then 0/);
  });
});
