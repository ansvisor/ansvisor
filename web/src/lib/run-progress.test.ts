import { describe, expect, it } from 'vitest';
import { parseRunProgress, rowDone, rowsJustDone, runWeekday } from './run-progress';

const read = (rows: Record<string, { due: string[]; in: string[] }>) =>
  parseRunProgress({
    platforms: [{ id: 'chatgpt-web', total: 3, done: 1 }],
    prompts: 3,
    answered: 1,
    rows,
  });

describe('a run while it goes on', () => {
  it('names the platforms, and is none when the run asks nothing', () => {
    expect(read({})?.platforms).toEqual([
      { id: 'chatgpt-web', label: 'ChatGPT', total: 3, done: 1 },
    ]);
    expect(parseRunProgress({ platforms: [], prompts: 0, answered: 0, rows: {} })).toBeNull();
  });

  it('knows a row whose platforms are all in', () => {
    expect(rowDone({ due: ['a', 'b'], in: ['a', 'b'] })).toBe(true);
    expect(rowDone({ due: ['a', 'b'], in: ['a'] })).toBe(false);
    expect(rowDone(undefined)).toBe(false);
  });

  it('lights the rows that just got their last answer, not those of another page', () => {
    const before = read({ p1: { due: ['a', 'b'], in: ['a'] }, p2: { due: ['a'], in: ['a'] } });
    const now = read({
      p1: { due: ['a', 'b'], in: ['a', 'b'] },
      p2: { due: ['a'], in: ['a'] },
      p3: { due: ['a'], in: ['a'] },
    });
    expect(rowsJustDone(before, now)).toEqual(['p1']);
    expect(rowsJustDone(null, now)).toEqual([]);
  });

  it("reads the weekday in the brand's zone, UTC without one it knows", () => {
    // Monday 22:30 in UTC is Tuesday in Istanbul.
    expect(runWeekday('2026-12-28T22:30:00Z', 'Europe/Istanbul')).toBe(2);
    expect(runWeekday('2026-12-28T22:30:00Z', null)).toBe(1);
    expect(runWeekday('2026-12-28T22:30:00Z', 'Mars/Base')).toBe(1);
  });
});
