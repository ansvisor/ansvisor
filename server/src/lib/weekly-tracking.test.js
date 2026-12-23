import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WEEKLY_DAY,
  WEEKLY_PROMPT_DIVISOR,
  isWeeklyDay,
  isWeeklyPrompt,
  isoWeekdayIn,
  runPromptsFor,
  weeklyDayIsToday,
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

describe('which prompts a run asks (00659)', () => {
  // 2026-12-21 is a Monday.
  const monday = new Date('2026-12-21T01:30:00Z');
  const weekly = (id, weekly_day) => ({ id, tracking_frequency: 'weekly', weekly_day });
  const daily = (id) => ({ id, tracking_frequency: 'daily' });
  const ids = (list) => list.map((p) => p.id);

  it('reads the weekday in the brand’s zone', () => {
    expect(isoWeekdayIn(monday, null)).toBe(1);
    // Still Sunday evening in New York.
    expect(isoWeekdayIn(monday, 'America/New_York')).toBe(7);
    // Already Monday morning in Istanbul.
    expect(isoWeekdayIn(new Date('2026-12-20T22:30:00Z'), 'Europe/Istanbul')).toBe(1);
    expect(isoWeekdayIn(new Date('2026-12-27T12:00:00Z'), null)).toBe(7);
  });

  it('leaves the weekly prompts of other days out of a full run', () => {
    const prompts = [daily('a'), weekly('mon', 1), weekly('thu', 4), weekly('none', null)];
    const run = (opts) =>
      ids(
        runPromptsFor(prompts, { fullRun: true, allowed: true, zone: null, now: monday, ...opts }),
      );
    expect(run({})).toEqual(['a', 'mon', 'none']);
    expect(run({ now: new Date('2026-12-24T03:00:00Z') })).toEqual(['a', 'thu']);
    expect(weeklyDayIsToday(weekly('x', 1), 'America/New_York', monday)).toBe(false);
  });

  it('asks every chosen prompt, and every prompt where weekly isn’t allowed', () => {
    const prompts = [daily('a'), weekly('thu', 4)];
    expect(
      ids(runPromptsFor(prompts, { fullRun: false, allowed: true, zone: null, now: monday })),
    ).toEqual(['a', 'thu']);
    expect(
      ids(runPromptsFor(prompts, { fullRun: true, allowed: false, zone: null, now: monday })),
    ).toEqual(['a', 'thu']);
  });
});
