// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00844: Data health doesn't call a day missing when nobody asked the prompt:
 * it or its brand was paused, or it runs weekly and it wasn't its day. The
 * repository has no database tests, so the SQL is read.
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

const RAW = read('00844_paused_days_not_missing.sql');
const SQL = oneLine(RAW);
const OUTSIDE = oneLine(RAW.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '$$$$'));
const HEALTH = oneLine(RAW.match(/\$function\$([\s\S]*?)\$function\$/)![1]);
/** One function's text, from its name to the end of its body. */
const fn = (name: string) => {
  const from = SQL.indexOf(`create or replace function public.${name}(`);
  return SQL.slice(from, SQL.indexOf('$$;', from));
};

describe('pauses are kept from now on', () => {
  it('adds an empty table and fills nothing', () => {
    expect(OUTSIDE).toContain('create table if not exists public.tracking_pauses');
    expect(OUTSIDE).toMatch(/^set lock_timeout = '5s';/);
    expect(OUTSIDE.split(';').filter((s) => /^\s*(?:insert|update|delete)\b/.test(s))).toEqual([]);
  });

  it('lets members read their brands’ pauses and nobody but the server write them', () => {
    expect(SQL).toContain('alter table public.tracking_pauses enable row level security');
    expect(SQL).toContain('using (brand_id in (select public.user_brand_ids()))');
    expect(SQL).toContain(
      'revoke all on table public.tracking_pauses from public, anon, authenticated',
    );
    expect(SQL).toContain('grant select on public.tracking_pauses to authenticated');
  });

  it('writes them whoever pauses: triggers on prompts and brands, closed to callers', () => {
    expect(SQL).toContain('after insert on public.prompts');
    expect(SQL).toContain('after update on public.prompts');
    expect(SQL).toContain('after update of is_active on public.brands');
    for (const name of ['keep_prompt_pauses', 'keep_brand_pauses']) {
      expect(fn(name)).toContain("security definer set search_path to ''");
      expect(SQL).toContain(
        `revoke all on function public.${name}() from public, anon, authenticated`,
      );
    }
  });
});

describe('Data health leaves out the days nobody asked', () => {
  it('takes them off what was expected, never off what came in', () => {
    expect(HEALTH).toContain('- coalesce(na.days, 0) as expected');
    expect(HEALTH).toContain('coalesce(g.received, 0) as received');
  });

  it('keeps a day that was asked: an answer, or an ask that came back empty', () => {
    expect(HEALTH).toContain(
      'q.days & ~ coalesce(a.days, b.no_days) & ~ coalesce(e.days, b.no_days)',
    );
    expect(HEALTH).toContain('asked_empty as');
  });

  it('counts a weekly prompt on its weekday only where its workspace may track weekly', () => {
    expect(HEALTH).toContain('public.weekly_tracking_allowed(o.plan, o.weekly_tracking)');
    expect(HEALTH).toContain('where extract(isodow from d::date - z.shift) <> w.weekly_day');
  });

  it('keeps 00774’s arguments and columns, and the member’s rights', () => {
    const shape = (raw: string) => {
      const sql = oneLine(raw.slice(raw.indexOf('CREATE OR REPLACE FUNCTION'))).split(
        'as $function$',
      )[0];
      return sql;
    };
    expect(shape(RAW)).toBe(shape(read('00774_data_health_added_day.sql')));
    expect(shape(RAW)).not.toContain('security definer');
  });

  it('doesn’t list a paused day as a gap unless it was asked', () => {
    const gaps = fn('brand_repeat_gaps');
    expect(gaps).toContain('and (m.prompt_id is not null or (pp.day is null and pb.day is null))');
    expect(gaps).toContain('security invoker');
    expect(fn('brand_paused_days')).toContain('security invoker');
  });
});
