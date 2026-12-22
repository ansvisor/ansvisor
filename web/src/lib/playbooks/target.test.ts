import { describe, expect, it } from 'vitest';
import type { FunnelIntent } from '@/lib/insights-funnel';
import { goalTarget, parseTeamTarget, targetWindow } from './target';

const now = new Date('2026-12-20T10:00:00Z');
const weekAgo = '2026-12-10T08:00:00Z';
const names = new Map([
  ['n', 'Northwind'],
  ['c', 'Contoso'],
  ['f', 'Fabrikam'],
]);

const row = (
  intent: string | null,
  answers: number,
  mentions: number,
  competitors: Record<string, number>,
): FunnelIntent => ({ intent, prompts: 5, answers, mentions, competitors });

const read = (option: string, intents: FunnelIntent[] | null, firstAnswerAt = weekAgo) =>
  goalTarget({ option, intents, names, firstAnswerAt, now });

describe('goalTarget', () => {
  it('aims at the brand right above you in the goal’s questions', () => {
    // Comparisons: comparison + vs-review. 18 of 100 mentions are yours.
    const target = read('compare', [
      row('comparison', 30, 10, { n: 20, c: 40 }),
      row('vs-review', 10, 8, { n: 6, f: 16 }),
      // Another goal's questions are left out.
      row('how-to', 50, 50, { c: 1 }),
    ]);
    expect(target).toEqual({
      kind: 'pass',
      you: 18,
      rival: { name: 'Northwind', share: 26 },
      gap: 8,
    });
  });

  it('says to stay first, with the nearest behind, when no brand is above', () => {
    expect(read('compare', [row('comparison', 40, 31, { n: 26, c: 20, f: 23 })])).toEqual({
      kind: 'first',
      you: 31,
      follower: { name: 'Northwind', share: 26 },
      lead: 5,
    });
    expect(read('compare', [row('comparison', 40, 10, {})])).toEqual({
      kind: 'first',
      you: 100,
      follower: null,
      lead: null,
    });
  });

  it('waits for a week of answers, counting the days so far', () => {
    expect(read('compare', [], '2026-12-18T09:00:00Z')).toEqual({ kind: 'waiting', days: 2 });
    expect(read('compare', [], null as unknown as string)).toEqual({ kind: 'waiting', days: 0 });
  });

  it('sets no target on too few answers or no brand named', () => {
    expect(read('compare', [row('comparison', 10, 5, { n: 1 })])).toEqual({ kind: 'lowSample' });
    expect(read('compare', [row('comparison', 40, 0, {})])).toEqual({ kind: 'lowSample' });
  });

  it('leaves goals with no competitor level to the team', () => {
    expect(read('demand', null)).toEqual({ kind: 'manualOnly' });
    expect(read('trust', null)).toEqual({ kind: 'manualOnly' });
  });

  it('reads nothing when the sums could not be read, or the goal is unknown', () => {
    expect(read('compare', null)).toBeNull();
    expect(read('nope', [])).toBeNull();
  });

  it('leaves out a competitor without a name', () => {
    expect(read('compare', [row('comparison', 40, 10, { gone: 80, n: 10 })])).toMatchObject({
      kind: 'first',
      follower: { name: 'Northwind' },
    });
  });
});

describe('targetWindow', () => {
  it('is the last 7 UTC days, today included', () => {
    expect(targetWindow(now)).toEqual({ dayFrom: '2026-12-14', dayTo: '2026-12-20' });
  });
});

describe('parseTeamTarget', () => {
  it('keeps a share over 0 and at most 100, to one decimal', () => {
    expect(parseTeamTarget(30)).toBe(30);
    expect(parseTeamTarget('26.54')).toBe(26.5);
    expect(parseTeamTarget(100)).toBe(100);
    expect(parseTeamTarget(0)).toBeNull();
    expect(parseTeamTarget(101)).toBeNull();
    expect(parseTeamTarget('abc')).toBeNull();
    expect(parseTeamTarget(Number.NaN)).toBeNull();
  });
});
