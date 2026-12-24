import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IDLE_TIMEOUT_MINUTES,
  IDLE_WARNING_MS,
  IDLE_WRITE_EVERY_MS,
  countdownLabel,
  idlePhase,
  idleSignInPath,
  isIdleTimeoutMinutes,
  shouldWriteActivity,
  startingLastActive,
} from './idle-sign-out';

const MIN = 60_000;

describe('isIdleTimeoutMinutes', () => {
  it('takes the presets only', () => {
    for (const m of IDLE_TIMEOUT_MINUTES) expect(isIdleTimeoutMinutes(m)).toBe(true);
    for (const v of [0, 1, 45, 1440, -30, '30', null, undefined, 30.5, NaN]) {
      expect(isIdleTimeoutMinutes(v)).toBe(false);
    }
  });

  it('matches the migration’s check', () => {
    const sql = readFileSync(
      join(__dirname, '../../../supabase/migrations/00678_idle_sign_out.sql'),
      'utf8',
    );
    expect(sql).toContain(`in (${IDLE_TIMEOUT_MINUTES.join(', ')})`);
  });
});

describe('idlePhase', () => {
  const start = 1_000_000;

  it('is active until a minute before the limit', () => {
    expect(idlePhase(start, start, 30)).toEqual({ phase: 'active', warnInMs: 29 * MIN });
    expect(idlePhase(start + 29 * MIN - 1, start, 30)).toEqual({ phase: 'active', warnInMs: 1 });
  });

  it('warns in the last minute, with the time left', () => {
    expect(idlePhase(start + 29 * MIN, start, 30)).toEqual({
      phase: 'warning',
      msLeft: IDLE_WARNING_MS,
    });
    expect(idlePhase(start + 30 * MIN - 1, start, 30)).toEqual({ phase: 'warning', msLeft: 1 });
  });

  it('expires at the limit and after it (a computer that slept)', () => {
    expect(idlePhase(start + 30 * MIN, start, 30)).toEqual({ phase: 'expired' });
    expect(idlePhase(start + 10 * 60 * MIN, start, 30)).toEqual({ phase: 'expired' });
  });

  it('starts over when another tab writes newer activity', () => {
    const later = start + 29.5 * MIN;
    expect(idlePhase(later, start, 30).phase).toBe('warning');
    expect(idlePhase(later, later - 1000, 30).phase).toBe('active');
  });
});

describe('startingLastActive', () => {
  const now = 5_000_000;

  it('uses the stored time from this session', () => {
    expect(startingLastActive(String(now - MIN), now, now - 10 * MIN)).toBe(now - MIN);
  });

  it('keeps an old time from this session, so a reopened browser signs out', () => {
    expect(startingLastActive(String(now - 300 * MIN), now, now - 600 * MIN)).toBe(now - 300 * MIN);
  });

  it('starts now for a time from before this sign-in', () => {
    expect(startingLastActive(String(now - 300 * MIN), now, now - MIN)).toBe(now);
  });

  it('starts now for nothing stored, junk, or a time in the future', () => {
    expect(startingLastActive(null, now, null)).toBe(now);
    expect(startingLastActive('soon', now, null)).toBe(now);
    expect(startingLastActive(String(now + MIN), now, null)).toBe(now);
  });
});

describe('shouldWriteActivity', () => {
  it('writes at most every few seconds', () => {
    expect(shouldWriteActivity(10_000, 10_000 - IDLE_WRITE_EVERY_MS + 1)).toBe(false);
    expect(shouldWriteActivity(10_000, 10_000 - IDLE_WRITE_EVERY_MS)).toBe(true);
  });
});

describe('countdownLabel', () => {
  it('reads m:ss, rounding up, never below zero', () => {
    expect(countdownLabel(60_000)).toBe('1:00');
    expect(countdownLabel(52_300)).toBe('0:53');
    expect(countdownLabel(7_000)).toBe('0:07');
    expect(countdownLabel(-5)).toBe('0:00');
  });
});

describe('idleSignInPath', () => {
  it('carries the note and the page to come back to', () => {
    expect(idleSignInPath('/dashboard/prompts', '?brand=1')).toBe(
      '/sign-in?signed_out=idle&next=%2Fdashboard%2Fprompts%3Fbrand%3D1',
    );
  });

  it('never carries another site', () => {
    expect(idleSignInPath('//evil.example', '')).toBe('/sign-in?signed_out=idle');
  });
});
