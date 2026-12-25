// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00708: Chosen first (#3835). The competitor rollup gains
 * first_place_answers, the refresh writes it, and insights_chosen_first_daily
 * reads both rollups. The repository has no database tests, so the SQL is read.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string): string => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const RAW = read('00708_');
const TOP = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'));
const STATEMENTS = TOP.split(';')
  .map((s) => s.trim())
  .filter(Boolean);

function definition(sql: string, name: string): string {
  const m = sql.match(
    new RegExp(String.raw`create or replace function public\.${name}\s*\([\s\S]*?\$\$;`, 'i'),
  );
  if (!m) throw new Error(`no function ${name}`);
  return oneLine(m[0]);
}

const READ = definition(RAW, 'insights_chosen_first_daily');

describe('00708 applies in seconds: schema and functions only', () => {
  it('fills nothing, rewrites nothing and builds no index', () => {
    const allowed =
      /^(?:set lock_timeout = '5s'|reset lock_timeout|notify pgrst, 'reload schema'|alter table public\.insights_competitor_prompt_daily add column if not exists first_place_answers integer$|comment on |create or replace function |revoke |grant execute )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS[0]).toBe("set lock_timeout = '5s'");
  });
});

describe('refresh_insights_daily', () => {
  it('is 00688’s refresh with only the competitors’ firsts written', () => {
    let next = definition(RAW, 'refresh_insights_daily');
    for (const added of [
      ', first_place_answers',
      ", count(*) filter (where (cm.value->>'mention_position')::numeric = 1)",
    ]) {
      const at = next.lastIndexOf(added);
      expect(at, added).toBeGreaterThan(-1);
      next = next.slice(0, at) + next.slice(at + added.length);
    }
    const tidy = (sql: string) => sql.replace(/\s+/g, ' ').replace(/ ([,)])/g, '$1');
    expect(tidy(next)).toBe(tidy(definition(read('00688_'), 'refresh_insights_daily')));
  });

  it('stays out of reach of signed-in users', () => {
    expect(TOP).toMatch(
      /revoke execute on function public\.refresh_insights_daily\(uuid, date, date\) from public, anon, authenticated/,
    );
  });
});

describe('insights_chosen_first_daily', () => {
  it('checks whose brand it is, and is closed to anonymous callers', () => {
    expect(READ).toContain('security definer');
    expect(READ).toContain('can_access_brand(p_brand_id)');
    expect(TOP).toMatch(
      /revoke (?:all|execute) on function public\.insights_chosen_first_daily\([^)]*\) from public, anon/,
    );
  });

  it('only reads', () => {
    expect(READ).toContain(' stable ');
    expect(READ).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
  });

  it('never plans nested loops from stale statistics (the 24-hour view)', () => {
    expect(READ).toMatch(/set enable_nestloop (?:=|to) '?off'?/);
  });
});
