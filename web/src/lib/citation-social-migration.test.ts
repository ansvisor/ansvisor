// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00664: Citations › Social (#3647). The repository has no database tests, so
 * the SQL is read: two read-only functions, nothing filled and no index; each
 * checks access first, and reads only the citations already stored.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00664_'));
if (!file) throw new Error('no migration 00664');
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

const BODIES = [...RAW.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => oneLine(m[1]));

const fn = (name: string) =>
  oneLine(
    RAW.match(
      new RegExp(String.raw`create or replace function public\.${name}\s*\([\s\S]*?\$\$;`, 'i'),
    )![0],
  );

const SIGNATURES = {
  citation_social_channels_daily:
    'public.citation_social_channels_daily( uuid, date, date, date, date, jsonb, text[], text[], uuid[], text[])',
  citation_reddit_communities:
    'public.citation_reddit_communities( uuid, text[], timestamptz, timestamptz, text[], text[], uuid[])',
};

describe('00664 applies in seconds: schema and functions only', () => {
  it('creates two functions and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.(?:citation_social_channels_daily|citation_reddit_communities)\(|revoke |grant |comment on function |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table)\b/,
    );
    for (const body of BODIES) expect(body).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it.each(Object.entries(SIGNATURES))(
    '%s is a stable read for members of the brand, never anon',
    (name, signature) => {
      expect(fn(name)).toMatch(
        /\) returns jsonb language plpgsql stable security definer set search_path to 'public'/,
      );
      expect(fn(name)).toMatch(
        /if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null; end if;/,
      );
      expect(STATEMENTS).toContain(`revoke all on function ${signature} from public, anon`);
      expect(STATEMENTS).toContain(
        `grant execute on function ${signature} to authenticated, service_role`,
      );
    },
  );

  it('reads the community from the stored address, on the given domains only', () => {
    expect(fn('citation_reddit_communities')).toContain('cu.domain = any (coalesce(p_domains');
    expect(fn('citation_social_channels_daily')).toContain('cu.domain = any (p_reddit_domains)');
    for (const name of Object.keys(SIGNATURES)) {
      expect(fn(name)).toContain(`'^https?://[^/]+/r/([^/?#]+)'`);
    }
  });
});
