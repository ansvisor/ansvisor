// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00595: Visibility › Lost this week, stored per brand. The repository has
 * no database tests, so the SQL is read: the live read is 00591's word for
 * word without its access check, the rollup refresh is 00587's with only the
 * set-aside added, and the read serves the stored view only when it fits.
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

const RAW = read('00595_');
const STATEMENTS = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'))
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

/** A function's whole definition (header and body) in a migration, on one line. */
function definition(sql: string, name: string): string {
  const m = sql.match(
    new RegExp(String.raw`create or replace function public\.${name}\s*\([\s\S]*?\$\$;`, 'i'),
  );
  if (!m) throw new Error(`no function ${name}`);
  return oneLine(m[0]);
}

const ACCESS_CHECK =
  "if auth.role() is distinct from 'service_role' and not public.can_access_brand(p_brand_id) then return null; end if;";

describe('00595 applies in seconds: schema and functions only', () => {
  it('fills nothing and builds no index', () => {
    const allowed =
      /^(?:set lock_timeout = '5s'|reset lock_timeout|create table if not exists public\.visibility_lost_snapshots |alter table public\.visibility_lost_snapshots enable row level security|comment on |create or replace function |revoke |grant )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(STATEMENTS[0]).toBe("set lock_timeout = '5s'");
    expect(STATEMENTS.at(-1)).toBe('reset lock_timeout');
  });

  it('keeps the stored views from signed-in users', () => {
    expect(STATEMENTS).toContain(
      'revoke all on table public.visibility_lost_snapshots from anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'revoke all on function public.visibility_lost_prompts_live(uuid, text, uuid, date) from public, anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'revoke all on function public.refresh_visibility_lost_snapshot(uuid) from public, anon, authenticated',
    );
  });
});

describe('visibility_lost_prompts_live', () => {
  it('is 00591’s read, word for word, without the access check', () => {
    const old = definition(read('00591_'), 'visibility_lost_prompts');
    expect(old).toContain(ACCESS_CHECK);
    const expected = old
      .replace(ACCESS_CHECK, '')
      .replace(
        'function public.visibility_lost_prompts(',
        'function public.visibility_lost_prompts_live(',
      )
      .replace(/\s+/g, ' ');
    expect(definition(RAW, 'visibility_lost_prompts_live')).toBe(expected);
  });
});

describe('visibility_lost_prompts', () => {
  const NEW = definition(RAW, 'visibility_lost_prompts');

  it('checks access before anything else', () => {
    expect(NEW).toContain('security definer');
    expect(NEW).toMatch(
      /begin if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null; end if;/,
    );
  });

  it('serves the stored view only for every country and topic, the same week, names unchanged', () => {
    expect(NEW).toContain('if p_region is null and p_topic_id is null then');
    expect(NEW).toContain(
      'select max(d.day) into v_to from public.insights_prompt_daily d where d.brand_id = p_brand_id;',
    );
    expect(NEW).toContain('if v_to = v_as_of and not exists (');
    expect(NEW).toContain("p.text is distinct from c->>'text'");
    expect(NEW).toContain("co.name is distinct from c->'rival'->>'name'");
    expect(NEW).toContain(
      "on co.id::text = c->'rival'->>'competitor_id' and co.brand_id = p_brand_id",
    );
  });

  it('reads live otherwise, and writes nothing', () => {
    expect(NEW).toContain(
      'return public.visibility_lost_prompts_live(p_brand_id, p_region, p_topic_id, p_to);',
    );
    expect(NEW).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });
});

describe('refresh_visibility_lost_snapshot', () => {
  const NEW = definition(RAW, 'refresh_visibility_lost_snapshot');

  it('stores the live view of every country and topic', () => {
    expect(NEW).toContain('public.visibility_lost_prompts_live(p_brand_id, null, null, null)');
    expect(NEW).toContain('on conflict (brand_id) do update');
  });

  it('never writes over a newer store or a set-aside', () => {
    expect(NEW).toContain('v_now timestamptz := now()');
    expect(NEW).toContain('where s.computed_at < excluded.computed_at');
  });
});

describe('refresh_insights_daily', () => {
  it('is 00587’s refresh with only the set-aside added at its end', () => {
    const NEW = definition(RAW, 'refresh_insights_daily');
    const OLD = definition(read('00587_'), 'refresh_insights_daily');
    const setAside =
      'update public.visibility_lost_snapshots set as_of = null, computed_at = clock_timestamp() where brand_id = p_brand_id;';
    expect(NEW).toContain(`${setAside} end; $$;`);
    expect(NEW.replace(` ${setAside}`, '')).toBe(OLD);
  });

  it('stays out of reach of signed-in users', () => {
    expect(STATEMENTS).toContain(
      'revoke execute on function public.refresh_insights_daily(uuid, date, date) from public, anon, authenticated',
    );
  });
});
