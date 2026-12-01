import { describe, expect, it } from 'vitest';
import type { LocationQuota } from '@/lib/actions/prompt';
import { resumeQuota } from './_resume-quota';

const quota = (maxPrompts: number, used: number): LocationQuota => ({
  maxPrompts,
  used,
  planId: 'growth',
  planName: 'Growth',
});

const paused = (regions: string[]) => ({ isActive: false, regions });
const active = (regions: string[]) => ({ isActive: true, regions });

describe('resumeQuota', () => {
  it('counts every location the paused prompts bring back', () => {
    expect(
      resumeQuota([paused(['US', 'GB']), active(['US']), paused(['DE'])], quota(10, 4)),
    ).toEqual({ adding: 3, left: 6, fits: true });
  });

  it('fits exactly at the limit and not one past it', () => {
    expect(resumeQuota([paused(['US', 'GB'])], quota(6, 4))?.fits).toBe(true);
    expect(resumeQuota([paused(['US', 'GB', 'DE'])], quota(6, 4))).toEqual({
      adding: 3,
      left: 2,
      fits: false,
    });
  });

  it('never reports fewer than 0 left on a plan already over its limit', () => {
    expect(resumeQuota([paused(['US'])], quota(5, 8))).toEqual({ adding: 1, left: 0, fits: false });
  });

  it('says nothing without a limit, a loaded quota or anything to resume', () => {
    expect(resumeQuota([paused(['US'])], quota(-1, 40))).toBeNull();
    expect(resumeQuota([paused(['US'])], null)).toBeNull();
    expect(resumeQuota([active(['US'])], quota(10, 4))).toBeNull();
  });
});
