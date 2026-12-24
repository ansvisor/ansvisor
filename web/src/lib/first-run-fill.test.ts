import { describe, expect, it } from 'vitest';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import { fillDone, fillProgress, newlyAnswered, platformFill } from './first-run-fill';

const cell = (runs: Record<string, number>): PromptPositionCell => ({
  avg: null,
  delta: null,
  performance: null,
  dots: Object.entries(runs).map(([id, n]) => ({
    id,
    label: id === 'chatgpt' ? 'ChatGPT' : 'Gemini',
    state: n > 0 ? 'mentioned' : 'no_runs',
    avg: null,
    runs: n,
    mentionedRuns: 0,
  })),
});

describe('platformFill', () => {
  it("counts each platform's answers in, of the active prompts tracking it", () => {
    const prompts = [
      { id: 'a', isActive: true },
      { id: 'b', isActive: true },
      { id: 'c', isActive: true, platforms: ['chatgpt'] },
      { id: 'd', isActive: false },
    ];
    const positions = {
      a: cell({ chatgpt: 1, gemini: 0 }),
      b: cell({ chatgpt: 1, gemini: 1 }),
      d: cell({ chatgpt: 1, gemini: 1 }),
    };
    expect(platformFill(prompts, positions)).toEqual([
      { id: 'chatgpt', label: 'ChatGPT', done: 2, total: 3 },
      { id: 'gemini', label: 'Gemini', done: 1, total: 2 },
    ]);
  });

  it('says nothing before any cell names a platform', () => {
    expect(platformFill([{ id: 'a', isActive: true, platforms: ['chatgpt'] }], {})).toEqual([]);
  });
});

describe('newlyAnswered', () => {
  it('names the prompts answered since the last read', () => {
    expect(newlyAnswered(new Set(['a']), new Set(['a', 'b']))).toEqual(['b']);
  });

  it('names none on the first read, so nothing lights up on arrival', () => {
    expect(newlyAnswered(null, new Set(['a', 'b']))).toEqual([]);
    expect(newlyAnswered(new Set(), new Set(['a', 'b']))).toEqual([]);
  });
});

describe('fillProgress and fillDone', () => {
  const fill = (done: number, total: number) => ({ id: `p${done}`, label: 'P', done, total });

  it('sums the answers in over the platforms, a platform never past its total', () => {
    expect(fillProgress([fill(3, 3), fill(2, 3), fill(0, 3)])).toEqual({ current: 5, total: 9 });
    expect(fillProgress([fill(5, 3)])).toEqual({ current: 3, total: 3 });
  });

  it('has no count with nothing expected', () => {
    expect(fillProgress([])).toBeNull();
  });

  it('is done only once every platform has all its answers', () => {
    expect(fillDone([fill(3, 3), fill(2, 3)])).toBe(false);
    expect(fillDone([fill(3, 3), fill(3, 3)])).toBe(true);
    expect(fillDone([])).toBe(false);
  });
});
