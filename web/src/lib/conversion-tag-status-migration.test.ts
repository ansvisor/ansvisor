// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00615: the brand's conversions tag status and latest test, written by the
 * server only. The repository has no database tests, so the SQL is read, as
 * for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00615_'));
if (!file) throw new Error('no migration 00615');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
// Split at each `;` outside a quoted text (the comments hold some).
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);
const statement = (start: string) => {
  const found = STATEMENTS.find((s) => s.startsWith(start));
  if (!found) throw new Error(`no statement ${start}`);
  return found;
};

const COLUMNS = [
  'conversion_tag_seen_at',
  'conversion_test_at',
  'conversion_test_goal',
  'conversion_test_path',
];

describe('00615 applies in seconds: schema and functions only', () => {
  it('adds columns, their comments, a guard and its trigger', () => {
    const allowed =
      /^(?:alter table public\.brands add column if not exists conversion_|comment on column public\.brands\.conversion_|create or replace function public\.guard_brand_conversion_status\(\)|drop trigger if exists brands_guard_conversion_status on public\.brands$|create trigger brands_guard_conversion_status |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    // Nothing is filled, rewritten or indexed.
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:insert into|update public|delete from|create (?:unique )?index)\b/,
    );
    // The guard only reads the row: it writes nothing.
    expect(BODY).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
  });

  it('adds the four columns without a default (no table rewrite)', () => {
    const alter = statement('alter table public.brands');
    for (const column of COLUMNS) {
      expect(alter).toContain(`add column if not exists ${column} `);
    }
    expect(alter).not.toMatch(/\bdefault\b|\bnot null\b/);
  });

  it('takes only the goals a conversion can be', () => {
    expect(statement('alter table public.brands')).toContain(
      "check (conversion_test_goal in ('signup', 'demo', 'order', 'booking', 'newsletter', 'custom'))",
    );
  });
});

describe('guard_brand_conversion_status', () => {
  it('lets the server (a role that bypasses RLS) through first', () => {
    expect(BODY.indexOf('rolbypassrls')).toBeGreaterThan(-1);
    expect(BODY.indexOf('rolbypassrls')).toBeLessThan(BODY.indexOf("tg_op = 'insert'"));
    expect(
      statement('create or replace function public.guard_brand_conversion_status()'),
    ).toContain("set search_path = ''");
  });

  it('refuses a member’s insert that sets, or update that changes, any of the four', () => {
    const [insert, update] = BODY.split(' elsif ');
    for (const column of COLUMNS) {
      expect(insert).toContain(`new.${column} is not null`);
      expect(update).toContain(`new.${column} is distinct from old.${column}`);
    }
    expect(BODY.match(/raise exception/g)).toHaveLength(2);
    expect(BODY).toContain("errcode = '42501'");
  });

  it('runs before every insert and update of a brand', () => {
    expect(statement('create trigger brands_guard_conversion_status')).toBe(
      'create trigger brands_guard_conversion_status before insert or update on public.brands for each row execute function public.guard_brand_conversion_status()',
    );
  });
});
