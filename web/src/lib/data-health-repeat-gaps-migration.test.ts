// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00693: Data health's list of the prompts a platform keeps leaving empty,
 * and its count of the answers caught up the same day. The repository has
 * no database tests, so the SQL is read: functions only, nothing filled,
 * RLS deciding the brand, the last whole days only.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => /^\d{5}_data_health_repeat_gaps\.sql$/.test(name));
if (!file) throw new Error('no repeat gaps migration');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const STATEMENTS = oneLine(RAW.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, '$$$$'))
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
const HEALTH = oneLine(RAW.match(/\$function\$([\s\S]*?)\$function\$/)![1]);

describe('the repeat gaps migration applies in seconds: functions only', () => {
  it('creates two functions and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:set lock_timeout|create or replace function public\.(?:brand_repeat_gaps|brand_data_health)\(|drop function if exists public\.brand_data_health\(|revoke |grant |comment on function )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
    expect(HEALTH).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('reads with the member’s rights, stable', () => {
    expect(oneLine(RAW)).toMatch(/language sql stable security invoker/);
    expect(oneLine(RAW)).toContain('to authenticated, service_role');
  });

  it('counts whole days before today, leaves weekly prompts out, and keeps no AI Overview apart', () => {
    expect(BODY).toContain("(now() at time zone 'utc')::date - 1 as day_to");
    expect(BODY).toContain("coalesce(p.tracking_frequency, 'daily') <> 'weekly'");
    expect(BODY).toContain("filter (where e.reason = 'no_overview')");
    expect(BODY).toContain("coalesce(m.reason, 'no_answer')");
    expect(BODY).toContain('where p.empty_days >= p_min_days or p.no_overview_days >= p_min_days');
  });
});

describe('Data health counts the answers caught up the same day', () => {
  it('counts a received answer whose cell was kept failed or empty that day', () => {
    expect(oneLine(RAW)).toContain('caught_up bigint');
    expect(HEALTH).toContain('from public.tracking_cell_misses m');
    expect(HEALTH).toContain("m.reason in ('failed', 'no_answer')");
    expect(HEALTH).toContain('m.day = h.day');
    expect(HEALTH).toContain('count(*) filter (where h.caught)::bigint as caught_up');
  });

  it('keeps the member’s rights and jit off', () => {
    expect(oneLine(RAW)).toMatch(
      /language sql stable set search_path to 'public' set jit to 'off'/,
    );
    expect(oneLine(RAW)).not.toMatch(/brand_data_health[^;]*security definer/);
  });
});
