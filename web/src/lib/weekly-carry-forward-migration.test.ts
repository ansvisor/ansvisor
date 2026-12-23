// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00660: a weekly prompt's latest answer counts on the days between its
 * runs (#3639). The repository has no database tests, so the SQL is read,
 * as for the other migrations; the migration was also tried on a local
 * Postgres.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00660_'));
if (!file) throw new Error('no migration 00660');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const body = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return SQL.slice(start, SQL.indexOf('$$;', SQL.indexOf('$$', start) + 2));
};

describe('00660', () => {
  it('applies in seconds: two columns with a constant default, functions, no backfill', () => {
    const outsideFunctions = SQL.replace(/\$\$.*?\$\$/g, '');
    expect(outsideFunctions).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain("set lock_timeout = '5s';");
    expect(SQL).toContain(
      'alter table public.insights_brand_daily add column if not exists carried_answers integer not null default 0;',
    );
    expect(SQL).toContain(
      'alter table public.insights_prompt_daily add column if not exists carried_answers integer not null default 0;',
    );
    expect(SQL).not.toContain('create index');
  });

  it('carries a weekly prompt’s answer for eight days, only where weekly tracking is on', () => {
    expect(body('weekly_carry_days')).toContain('select 8');
    const carried = body('weekly_carried_answers');
    expect(carried).toContain("p.tracking_frequency = 'weekly'");
    expect(carried).toContain('public.weekly_tracking_allowed(o.plan, o.weekly_tracking)');
    expect(carried).toContain(
      'a.answered_on >= d.day - public.weekly_carry_days() and a.answered_on < d.day',
    );
    expect(carried).toContain(
      'order by d.day, a.prompt_id, a.platform, a.model_used, a.region, a.created_at desc, a.id desc',
    );
    // Never on a day the prompt has an answer of its own there.
    expect(carried).toMatch(
      /where not exists \( select 1 from answers a where a\.answered_on = l\.day/,
    );
    expect(carried).toContain("pr.platform <> 'chatgpt-shopping'");
  });

  it('has the refresh count the carried answers in all four rollups, and say how many', () => {
    const refresh = body('refresh_insights_daily');
    expect(refresh).toContain(
      'create temp table insights_carried_answers on commit drop as select c.day, c.result_id from public.weekly_carried_answers(p_brand_id, p_day_from, p_day_to) c;',
    );
    expect(
      refresh.match(
        /from pg_temp\.insights_carried_answers c join public\.prompt_results pr on pr\.id = c\.result_id/g,
      ),
    ).toHaveLength(4);
    // The day's own answers keep 00609's rule: superseded ones never count.
    expect(refresh.match(/and pr\.id <> all \(v_superseded\)/g)).toHaveLength(4);
    expect(refresh.match(/count\(\*\) filter \(where pr\.carried\)/g)).toHaveLength(2);
    expect(refresh).not.toContain("(pr.created_at at time zone 'utc')::date, pr.");
    expect(refresh).toContain('update public.visibility_lost_snapshots');
    expect(SQL).toContain(
      'revoke execute on function public.refresh_insights_daily(uuid, date, date) from public, anon, authenticated;',
    );
    expect(SQL).toContain(
      'revoke execute on function public.weekly_carried_answers(uuid, date, date) from public, anon, authenticated;',
    );
  });
});
