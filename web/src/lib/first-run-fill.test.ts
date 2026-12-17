import { describe, expect, it } from 'vitest';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import { newlyAnswered, platformFill } from './first-run-fill';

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
