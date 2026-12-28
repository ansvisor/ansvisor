// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00761: a thank-you page gives way to the site's own count of the same kind
 * (orders and bookings, or forms), whatever its goal. The repository has no
 * database tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const sqlOf = (number: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(`${number}_`));
  if (!file) throw new Error(`no migration ${number}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};
const RAW = sqlOf('00761');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A function's whole definition, its body included, on one line. */
const fn = (raw: string, name: string) => {
  const start = raw.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return oneLine(raw.slice(start, raw.indexOf('$$;', raw.indexOf('$$', start) + 2)));
};

const sameKind = (a: string, b: string) =>
  `(${a} in ('order', 'booking')) = (${b} in ('order', 'booking'))`;

const FUNCTIONS = [
  { name: 'record_thank_you_conversion', from: '00619', pairs: [['e.goal', 'v_rule.goal']] },
  { name: 'drop_thank_you_conversions', from: '00616', pairs: [['e.goal', 'p_goal']] },
  {
    name: 'apply_thank_you_page',
    from: '00619',
    pairs: [
      ['c.goal', 'e.goal'],
      ['c.goal', 'v_rule.goal'],
    ],
  },
] as const;

describe('00761: one lead, once', () => {
  it.each(FUNCTIONS)(
    '$name compares the kind, and changes nothing else',
    ({ name, from, pairs }) => {
      let expected = fn(sqlOf(from), name);
      for (const [a, b] of pairs) {
        expect(expected).toContain(`${a} = ${b}`);
        expected = expected.replace(`${a} = ${b}`, sameKind(a, b));
      }
      expect(fn(RAW, name)).toBe(expected);
    },
  );

  it('is functions only: no table, index or row outside them', () => {
    const outside = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '')).replace(/'(?:[^']|'')*'/g, '');
    expect(outside).not.toMatch(/\b(?:insert into|update|delete from|alter table|create index)\b/);
  });
});
