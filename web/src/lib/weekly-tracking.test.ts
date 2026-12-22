// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import {
  DEFAULT_WEEKLY_DAY,
  WEEKLY_PROMPT_DIVISOR,
  isTrackingFrequency,
  isWeeklyDay,
  toWeeklyTrackingOverride,
  weeklyTrackingAllowed,
  weightedLocations,
} from './weekly-tracking';

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00659_'));
if (!file) throw new Error('no migration 00659');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const SQL = oneLine(RAW);

describe('weekly tracking (00659)', () => {
  it('counts a weekly prompt as the database does: a fifth, rounded up per brand', () => {
    expect(WEEKLY_PROMPT_DIVISOR).toBe(5);
    expect(SQL).toContain(
      `create or replace function public.weekly_prompt_divisor() returns integer language sql immutable set search_path = '' as $$ select ${WEEKLY_PROMPT_DIVISOR} $$;`,
    );
    expect(weightedLocations(3, 10)).toBe(5);
    expect(weightedLocations(0, 1)).toBe(1);
    expect(weightedLocations(7, 0)).toBe(7);
    expect(weightedLocations(0, 1250)).toBe(250);
  });

  it('is on for the plans the database names, unless staff say otherwise', () => {
    const withIt = (['starter', 'growth', 'enterprise'] as const).filter((id) =>
      weeklyTrackingAllowed(PLANS[id], null),
    );
    expect(withIt).toEqual(['growth', 'enterprise']);
    expect(SQL).toContain(`else coalesce(p_plan in ('growth', 'enterprise'), false)`);
    expect(weeklyTrackingAllowed(PLANS.self_hosted, null)).toBe(true);
    expect(weeklyTrackingAllowed(PLANS.starter, 'on')).toBe(true);
    expect(weeklyTrackingAllowed(PLANS.growth, 'off')).toBe(false);
    expect(weeklyTrackingAllowed(PLANS.growth, 'maybe')).toBe(true);
    expect(toWeeklyTrackingOverride('on')).toBe('on');
    expect(toWeeklyTrackingOverride(null)).toBeNull();
  });

  it('takes daily or weekly, on an ISO weekday, Monday by default', () => {
    expect(isTrackingFrequency('daily')).toBe(true);
    expect(isTrackingFrequency('weekly')).toBe(true);
    expect(isTrackingFrequency('monthly')).toBe(false);
    expect(DEFAULT_WEEKLY_DAY).toBe(1);
    for (const day of [1, 4, 7]) expect(isWeeklyDay(day)).toBe(true);
    for (const bad of [0, 8, 2.5, '1', null]) expect(isWeeklyDay(bad)).toBe(false);
  });
});

describe('00659 applies in seconds: schema and functions only', () => {
  it('fills nothing, and adds the columns with constant defaults', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain(
      "alter table public.prompts add column if not exists tracking_frequency text not null default 'daily';",
    );
    expect(SQL).toContain(
      'alter table public.prompts add column if not exists weekly_day smallint not null default 1;',
    );
    expect(SQL).toContain(
      'alter table public.organizations add column if not exists weekly_tracking text;',
    );
    expect(SQL).toContain("set lock_timeout = '5s';");
  });

  it('validates each check apart from the lock that adds it', () => {
    for (const name of [
      'prompts_tracking_frequency_check',
      'prompts_weekly_day_range',
      'prompts_weekly_one_run',
      'organizations_weekly_tracking_check',
    ]) {
      expect(SQL).toMatch(new RegExp(`add constraint ${name} check \\(.*?\\) not valid;`));
      expect(SQL).toContain(`validate constraint ${name};`);
    }
    expect(SQL).toContain("check (tracking_frequency = 'daily' or daily_runs = 1)");
  });

  it('indexes only the weekly prompts, none yet', () => {
    expect(SQL.match(/\bcreate (?:unique )?index\b/g)).toHaveLength(1);
    expect(SQL).toContain("where tracking_frequency = 'weekly';");
  });
});

describe('the counts that limit prompts', () => {
  it('weigh a weekly prompt only where the workspace may have weekly tracking', () => {
    for (const fn of [
      'org_prompt_location_usage(p_organization_id uuid)',
      'prompt_usage_actual(p_brand_ids uuid[] default null)',
      'org_platform_slot_usage(p_organization_id uuid)',
    ]) {
      const at = SQL.indexOf(`create or replace function public.${fn}`);
      expect(at).toBeGreaterThan(-1);
      const body = SQL.slice(at, SQL.indexOf('$$;', SQL.indexOf('as $$', at)));
      expect(body).toContain(
        "p.tracking_frequency = 'weekly' and public.weekly_tracking_allowed(o.plan, o.weekly_tracking)",
      );
      expect(body).toContain('::numeric / public.weekly_prompt_divisor()');
      expect(body).toContain('ceil(');
    }
  });

  it("keeps the staff's override for the server alone", () => {
    const at = SQL.indexOf('create or replace function public.guard_organization_server_columns()');
    const guard = SQL.slice(at, SQL.indexOf('$$;', at));
    expect(guard).toContain('or new.weekly_tracking is not null');
    expect(guard).toContain('or new.weekly_tracking is distinct from old.weekly_tracking');
    // Every column 00638's guard kept stays kept.
    expect(guard).toContain('or new.max_daily_runs is distinct from old.max_daily_runs');
    expect(guard).toContain('or new.automation_settings is distinct from old.automation_settings');
  });
});
