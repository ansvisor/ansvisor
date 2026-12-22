import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WEEKLY_DAY,
  WEEKLY_PROMPT_DIVISOR,
  isWeeklyDay,
  isWeeklyPrompt,
  weeklyTrackingAllowed,
} from './weekly-tracking.js';

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00659_'));
const SQL = readFileSync(`${dir}/${file}`, 'utf8');

describe('weekly tracking (00659)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('counts a weekly prompt as the database does', () => {
    expect(WEEKLY_PROMPT_DIVISOR).toBe(5);
    expect(SQL).toMatch(
      new RegExp(
        `function public\\.weekly_prompt_divisor\\(\\)[\\s\\S]*?select ${WEEKLY_PROMPT_DIVISOR} \\$\\$`,
      ),
    );
  });

  it('is on for Growth and Enterprise on the cloud, unless staff say otherwise', () => {
    vi.stubEnv('IS_CLOUD', 'true');
    expect(weeklyTrackingAllowed('growth', null)).toBe(true);
    expect(weeklyTrackingAllowed('enterprise', undefined)).toBe(true);
    expect(weeklyTrackingAllowed('starter', null)).toBe(false);
    expect(weeklyTrackingAllowed('free', null)).toBe(false);
    expect(weeklyTrackingAllowed('starter', 'on')).toBe(true);
    expect(weeklyTrackingAllowed('growth', 'off')).toBe(false);
    expect(weeklyTrackingAllowed('growth', 'maybe')).toBe(true);
    expect(SQL).toContain("else coalesce(p_plan in ('growth', 'enterprise'), false)");
  });

  it('is on for self-host', () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect(weeklyTrackingAllowed('free', null)).toBe(true);
  });

  it('runs a prompt weekly only where the workspace may', () => {
    expect(isWeeklyPrompt({ tracking_frequency: 'weekly' }, true)).toBe(true);
    expect(isWeeklyPrompt({ tracking_frequency: 'weekly' }, false)).toBe(false);
    expect(isWeeklyPrompt({ tracking_frequency: 'daily' }, true)).toBe(false);
    expect(isWeeklyPrompt({}, true)).toBe(false);
  });

  it('takes ISO weekdays, Monday by default', () => {
    expect(DEFAULT_WEEKLY_DAY).toBe(1);
    for (const day of [1, 4, 7]) expect(isWeeklyDay(day)).toBe(true);
    for (const bad of [0, 8, 1.5, '1', null]) expect(isWeeklyDay(bad)).toBe(false);
  });
});
