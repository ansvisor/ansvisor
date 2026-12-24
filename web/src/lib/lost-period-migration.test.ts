// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00598: Visibility › Lost by period (a day, 7 days or 30 days). The
 * repository has no database tests, so the SQL is read: the window read is
 * 00591's word for word over windows of p_days days, without its access
 * check; the period read checks access first and serves the stored 30 days
 * only when they fit; the store never writes over a newer one.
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

const RAW = read('00598_');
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

/** Replaces each `from` once, failing if it isn't there exactly once. */
function swapped(sql: string, swaps: [string, string][]): string {
  let out = sql;
  for (const [from, to] of swaps) {
    expect(out.split(from).length - 1, from).toBe(1);
    out = out.replace(from, to);
  }
  return out;
}

const ACCESS_CHECK =
  "if auth.role() is distinct from 'service_role' and not public.can_access_brand(p_brand_id) then return null; end if;";

describe('00598 applies in seconds: schema and functions only', () => {
  it('fills nothing and builds no index', () => {
    const allowed =
      /^(?:set lock_timeout = '5s'|reset lock_timeout|create table if not exists public\.visibility_lost_month_snapshots |alter table public\.visibility_lost_month_snapshots enable row level security|comment on |create or replace function |revoke |grant )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(STATEMENTS[0]).toBe("set lock_timeout = '5s'");
    expect(STATEMENTS.at(-1)).toBe('reset lock_timeout');
  });

  it('keeps the stored 30 days, the window read and the store from signed-in users', () => {
    expect(STATEMENTS).toContain(
      'revoke all on table public.visibility_lost_month_snapshots from anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'revoke all on function public.visibility_lost_window_live(uuid, integer, text, uuid, date) from public, anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'revoke all on function public.refresh_visibility_lost_month_snapshot(uuid) from public, anon, authenticated',
    );
  });

  it('lets signed-in users call the period read, which checks access itself', () => {
    expect(STATEMENTS).toContain(
      'revoke all on function public.visibility_lost_period(uuid, text, text, uuid) from public, anon',
    );
    expect(STATEMENTS).toContain(
      'grant execute on function public.visibility_lost_period(uuid, text, text, uuid) to authenticated, service_role',
    );
  });
});

describe('visibility_lost_window_live', () => {
  it('is 00591’s read over windows of p_days days, without the access check', () => {
    const old = definition(read('00591_'), 'visibility_lost_prompts');
    const expected = swapped(old, [
      ['function public.visibility_lost_prompts(', 'function public.visibility_lost_window_live('],
      ['p_brand_id uuid, p_region', 'p_brand_id uuid, p_days integer, p_region'],
      [ACCESS_CHECK, 'if p_days is null or p_days < 1 then return null; end if;'],
      ['((v_to - d.day) / 7) as week', '((v_to - d.day) / p_days) as week'],
      ['((v_to - cpd.day) / 7) as week', '((v_to - cpd.day) / p_days) as week'],
      ['d.day between v_to - 20 and v_to', 'd.day between v_to - (3 * p_days - 1) and v_to'],
      ['cpd.day between v_to - 13 and v_to', 'cpd.day between v_to - (2 * p_days - 1) and v_to'],
    ]);
    expect(definition(RAW, 'visibility_lost_window_live')).toBe(expected);
  });
});

describe('visibility_lost_period', () => {
  const NEW = definition(RAW, 'visibility_lost_period');

  it('checks access before anything else, and knows only its three periods', () => {
    expect(NEW).toContain('security definer');
    expect(NEW).toMatch(
      /begin if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return null; end if;/,
    );
    expect(NEW).toContain(
      "v_days := case p_period when 'day' then 1 when 'week' then 7 when 'month' then 30 end; if v_days is null then return null; end if;",
    );
  });

  it('reads the week as before, and a day live', () => {
    expect(NEW).toContain(
      'v_payload := public.visibility_lost_prompts(p_brand_id, p_region, p_topic_id, null);',
    );
    expect(NEW).toContain(
      'v_payload := public.visibility_lost_window_live(p_brand_id, 1, p_region, p_topic_id, v_to);',
    );
  });

  it('serves the stored 30 days for the latest day, or whatever is stored for a large brand', () => {
    expect(NEW).toContain('select count(*) > 1000 into v_large');
    expect(NEW).toContain(
      'if v_payload is not null and (v_as_of is not distinct from v_to or v_large) then',
    );
    // Without a prompt reworded or deleted since, or a rival renamed or deleted since.
    expect(NEW).toContain("on p.id = (c->>'prompt_id')::uuid and p.text = c->>'text'");
    expect(NEW).toContain("co.id is null or co.name is distinct from c->'rival'->>'name'");
    expect(NEW).toContain(
      "on co.id::text = c->'rival'->>'competitor_id' and co.brand_id = p_brand_id",
    );
    expect(NEW).toContain("v_extra := jsonb_build_object('stored_at', v_computed_at);");
  });

  it('never reads a large brand’s 30 days live', () => {
    expect(NEW).toContain(
      "elsif v_large then v_payload := null; v_extra := jsonb_build_object('preparing', true);",
    );
    expect(NEW).toContain(
      "elsif v_large then v_payload := null; v_extra := jsonb_build_object('too_large', true);",
    );
    expect(NEW).toContain(
      'v_payload := public.visibility_lost_window_live(p_brand_id, 30, null, null, v_to);',
    );
    expect(NEW).toContain(
      'v_payload := public.visibility_lost_window_live(p_brand_id, 30, p_region, p_topic_id, v_to);',
    );
  });

  it('counts each window’s days with answers, in the country picked', () => {
    expect(NEW).toContain("v_end := coalesce((v_payload->>'as_of')::date, v_to);");
    expect(NEW).toContain('and b.day between v_end - (2 * v_days - 1) and v_end');
    expect(NEW).toContain('and b.answer_count > 0');
    expect(NEW).toContain('and (p_region is null or b.region = p_region)');
    expect(NEW).toContain(
      "'coverage', jsonb_build_object( 'now_days', coalesce(v_now_days, 0), 'before_days', coalesce(v_before_days, 0), 'first_day', v_first)",
    );
  });

  it('writes nothing', () => {
    expect(NEW).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });
});

describe('refresh_visibility_lost_month_snapshot', () => {
  const NEW = definition(RAW, 'refresh_visibility_lost_month_snapshot');

  it('stores the 30 days of every country and topic', () => {
    expect(NEW).toContain(
      'v_payload := public.visibility_lost_window_live(p_brand_id, 30, null, null, v_to);',
    );
    expect(NEW).toContain('on conflict (brand_id) do update');
  });

  it('skips a store for the same latest day within 6 hours', () => {
    expect(NEW).toContain(
      "and s.as_of is not distinct from v_to and s.computed_at > v_now - interval '6 hours' ) then return false;",
    );
  });

  it('never writes over a newer store, and says whether it stored', () => {
    expect(NEW).toContain('v_now timestamptz := now()');
    expect(NEW).toContain('where s.computed_at < excluded.computed_at; return found;');
  });
});
