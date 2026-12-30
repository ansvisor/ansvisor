import { describe, expect, it } from 'vitest';
import { parseSamePromptComparison } from '@/lib/insights-same-prompts';
import cases from './visibility-goal.cases.json';
import {
  goalProgress,
  goalView,
  goalWindows,
  isValidGoalTarget,
  type VisibilityGoal,
} from './visibility-goal';

describe('a goal’s status (#4235)', () => {
  // The Monday summary reads the same cases (server/src/lib/visibility-goal.test.js).
  it.each(cases)('$name', ({ goal, same, today, paused, expect: want }) => {
    const view = goalView(goal as VisibilityGoal, parseSamePromptComparison(same), {
      today,
      paused,
    });
    expect({ status: view.status, start: view.start, now: view.now }).toEqual(want);
  });

  it('measures its first 7 days against the latest 7, and never past its last day', () => {
    const goal = { startsOn: '2026-12-01', endsOn: '2027-03-10' };
    expect(goalWindows(goal, '2026-12-13')).toBeNull();
    expect(goalWindows(goal, '2026-12-14')).toEqual({
      start: { dayFrom: '2026-12-01', dayTo: '2026-12-07' },
      now: { dayFrom: '2026-12-08', dayTo: '2026-12-14' },
    });
    expect(goalWindows(goal, '2027-06-01')?.now).toEqual({
      dayFrom: '2027-03-04',
      dayTo: '2027-03-10',
    });
  });

  it('fills the bar by the way gone, either direction', () => {
    const view = goalView(
      { metric: 'leaderboard_rank', target: 3, startsOn: '2026-12-01', endsOn: '2027-03-10' },
      null,
      { today: '2027-01-23', paused: false },
    );
    expect(goalProgress({ ...view, start: 5, now: 4 })).toBe(50);
    expect(goalProgress({ ...view, start: 5, now: 6 })).toBe(0);
    expect(goalProgress(view)).toBe(0);
  });

  it('takes a target each measure can have', () => {
    expect(isValidGoalTarget('ai_visibility', 50.5)).toBe(true);
    expect(isValidGoalTarget('share_of_voice', 101)).toBe(false);
    expect(isValidGoalTarget('leaderboard_rank', 2.5)).toBe(false);
    expect(isValidGoalTarget('leaderboard_rank', 1)).toBe(true);
    expect(isValidGoalTarget('ai_visibility', Number.NaN)).toBe(false);
  });
});
