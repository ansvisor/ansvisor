// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00724: Data health reads a long range in one pass. The repository has no
 * database tests, so the SQL is read: one function replaced, nothing filled,
 * RLS still deciding the brand, the same columns and arguments.
 */

const read = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../supabase/migrations/${name}`, import.meta.url)),
    'utf8',
  );
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const RAW = read('00724_data_health_one_pass.sql');
const HEAD = oneLine(RAW.slice(0, RAW.indexOf('$function$')));
const BODY = oneLine(RAW.match(/\$function\$([\s\S]*?)\$function\$/)![1]);

describe('Data health in one pass', () => {
  it('replaces the one function and touches no table, index or data', () => {
    const statements = oneLine(RAW.replace(/\$function\$[\s\S]*?\$function\$/g, '$$$$'))
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^create or replace function public\.brand_data_health\(/);
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate|alter|drop)\b/);
  });

  it('keeps the arguments and columns, so the grants of 00693 still hold', () => {
    const before = oneLine(read('00693_data_health_repeat_gaps.sql'));
    const shape = HEAD.slice(0, HEAD.indexOf(' language sql'));
    expect(shape).toContain('caught_up bigint)');
    expect(before).toContain(shape);
  });

  it('reads with the member’s rights', () => {
    expect(HEAD).toContain('language sql stable');
    expect(HEAD).not.toContain('security definer');
  });

  it('counts a cell’s day once and catches up only on an answered day', () => {
    expect(BODY).toContain('group by c.cell, c.platform');
    expect(BODY).toContain('and c.first_day <= d.day');
    expect(BODY).toContain('count(distinct (a.cell, m.day))');
    expect(BODY).toContain('get_bit(a.days, m.day - b.day_from) = 1');
    expect(BODY).toContain("m.reason in ('failed', 'no_answer')");
  });
});
