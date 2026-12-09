// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00593: the Overview's reads on their day index, without JIT. The
 * repository has no database tests, so the SQL is read: functions only, each
 * rewritten body 00592's with only its day bounds changed (to the case form
 * an index scan can use under row-level security), and every read the
 * Overview makes set to run without JIT.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  return { file, sql: file ? readFileSync(`${dir}/${file}`, 'utf8') : '' };
};
const { file, sql } = read('00593_');
const before = read('00592_').sql;

const oneLine = (text: string) =>
  text
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const code = oneLine(sql);

/** Each function's definition in a migration: from its CREATE to the end of its body. */
function definition(text: string, name: string): string {
  const start = text.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return '';
  const quote = text.slice(start).match(/ as (\$[a-z]*\$)/)?.[1] ?? '$$';
  const open = text.indexOf(` as ${quote}`, start);
  const close = text.indexOf(quote, open + quote.length + 4);
  return text.slice(start, close + quote.length);
}

/** The reads whose day bounds change. */
const REWRITTEN = [
  'ai_visibility_aggregates_daily',
  'competitor_aggregates_daily',
  'insights_aggregates_daily',
  'insights_kpi_series',
  'insights_platform_compare_daily',
  'insights_topic_competitors_daily',
  'share_of_voice_aggregates_daily',
  'tracked_prompt_count_daily',
  'visibility_rate_trend_daily',
  'visible_prompt_stats_daily',
];

/** The other reads the Overview, its breakdown panel and its Data health card make. */
const JIT_ONLY = [
  'ai_visibility_aggregates',
  'brand_data_health',
  'competitor_aggregates',
  'insights_aggregates',
  'insights_breakdown_groups',
  'insights_change_drivers',
  'insights_change_drivers_daily',
  'insights_funnel_share_daily',
  'insights_platform_compare',
  'insights_same_prompt_compare',
  'insights_same_prompt_compare_daily',
  'insights_trend_markers',
  'share_of_voice_aggregates',
  'tracked_prompt_count',
  'visibility_rate_trend',
  'visible_prompt_stats',
];

/** 00593's rewrite of a day bound, applied to 00592's text. */
function rewriteBounds(text: string): string {
  return text
    .replace(
      /\(p_day_from is null or (\w+)\.day >= p_day_from\)/g,
      "$1.day >= (case when p_day_from is null then '-infinity'::date else p_day_from end)",
    )
    .replace(
      /\(p_day_to is null or (\w+)\.day <= p_day_to\)/g,
      "$1.day <= (case when p_day_to is null then 'infinity'::date else p_day_to end)",
    )
    .replace(
      /coalesce\(p_cur_from, '-infinity'::date\)/g,
      "(case when p_cur_from is null then '-infinity'::date else p_cur_from end)",
    )
    .replace(
      /coalesce\(p_cur_to, 'infinity'::date\)/g,
      "(case when p_cur_to is null then 'infinity'::date else p_cur_to end)",
    );
}

describe('00593_insights_reads_day_index', () => {
  it('is one transaction of functions and their settings', () => {
    expect(file).toBe('00593_insights_reads_day_index.sql');
    expect(code.startsWith('begin;')).toBe(true);
    expect(code.endsWith('commit;')).toBe(true);
    const outside = code.replace(/(\$[a-z]*\$).*?\1/g, '$$$$').replace(/'(?:[^']|'')*'/g, "''");
    const kinds = outside
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(' ').slice(0, 2).join(' '));
    expect(new Set(kinds)).toEqual(new Set(['begin', 'commit', 'create or', 'alter function']));
    expect(code).not.toMatch(/\b(insert into|update public|delete from|truncate|alter table)\b/);
  });

  it("changes each rewritten read's day bounds and nothing else", () => {
    const old = oneLine(before);
    for (const name of REWRITTEN) {
      const now = definition(code, name);
      expect(now, name).not.toBe('');
      expect(now.replace(" set jit to 'off'", ''), name).toBe(rewriteBounds(definition(old, name)));
      // No bound left that an index can't use.
      expect(now, name).not.toMatch(/p_day_(from|to) is null or \w+\.day/);
      expect(now, name).not.toMatch(/coalesce\(p_cur_(from|to)/);
      expect(now, name).toMatch(/\(case when p_(day|cur)_from is null then '-infinity'::date/);
      expect(code.split(`create or replace function public.${name}(`), name).toHaveLength(2);
    }
  });

  it('runs every Overview read without JIT', () => {
    for (const name of REWRITTEN) {
      expect(definition(code, name), name).toContain(" set jit to 'off'");
    }
    for (const name of JIT_ONLY) {
      expect(code, name).toMatch(
        new RegExp(`alter function public\\.${name}\\([^)]*\\) set jit to 'off';`),
      );
      expect(code, name).not.toContain(`create or replace function public.${name}(`);
    }
  });
});
