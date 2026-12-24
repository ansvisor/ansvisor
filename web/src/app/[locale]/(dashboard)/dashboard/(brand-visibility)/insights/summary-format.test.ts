import { describe, expect, it } from 'vitest';
import type { CompetitorComparisonData, VisibilityRateTrendData } from '@/lib/actions/tracking';
import {
  isFirstMeasurement,
  summaryContext,
  summaryFacts,
  summaryText,
  type SummaryInput,
} from './summary-format';

// en.json's insights.summary / insights.compare, enough to read the output.
const messages: Record<string, string> = {
  visibility: 'visibility',
  rank: '#{rank}',
  ofCount: 'of {count}',
  pts: '{value} pts',
  behind: 'behind {name}',
  ahead: 'ahead of {name}',
  tied: 'tied with {name}',
  upMost: 'You gained most on:',
  downMost: 'You lost most on:',
  vs: 'vs {from} – {to}',
  lowSample: '(low sample · {count} answers)',
  newExcluded: '{count} new prompts excluded',
  newIncluded: 'includes {count} new prompts',
  firstMeasurement: 'First measurement · no earlier period to compare',
  asOf: 'As of {date}',
  stalePaused: 'Tracking is paused, so no change is shown.',
  staleNoRun: 'No run since then, so no change is shown.',
};
const t = (key: string, values: Record<string, string | number> = {}) =>
  messages[key].replace(/\{(\w+)\}/g, (_, k) => String(values[k]));

const trend = (rate: number, change: number | null) =>
  ({
    entities: [],
    points: [],
    summary: { rate, prevRate: null, change, prevFrom: '2026-08-14', prevTo: '2026-09-12' },
    pinned: [],
    windowDays: null,
    daily: [],
  }) as VisibilityRateTrendData;

const leaderboard = (...brands: [string, number, boolean?][]) =>
  ({
    providerRows: [],
    brands: brands.map(([name, score, own]) => ({ name, score, isOwnBrand: !!own })),
  }) as unknown as CompetitorComparisonData;

const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  trend: trend(17.4, 1.5),
  competitors: leaderboard(['Semrush', 36.3], ['Peec AI', 18.3], ['Ansvisor', 17.4, true]),
  comparison: { basis: 'same', samePrompts: 200, newPrompts: 509, droppedPrompts: 0 },
  platformChanges: [
    { name: 'Google AI Mode', cur: 21, prev: 4.9, change: 16.1 },
    { name: 'Gemini', cur: 24.8, prev: 22.4, change: 2.4 },
    { name: 'ChatGPT', cur: 8.1, prev: 11.3, change: -3.2 },
  ],
  ...over,
});

describe('summary line', () => {
  it('reads like the mockup, on screen and when copied', () => {
    const facts = summaryFacts(input(), t);
    const context = summaryContext(input(), t, t);

    expect(summaryText(facts, context)).toBe(
      '17.4 visibility +1.5 · #3 of 3 · 0.9 pts behind Peec AI · You gained most on: Google AI Mode +16.1 · ' +
        'You lost most on: ChatGPT −3.2 · vs Aug 14, 2026 – Sep 12, 2026 · 509 new prompts excluded',
    );
    // The change and the movers carry their tone for the screen.
    expect(facts[0].parts[2]).toEqual({ text: '+1.5', tone: 'good' });
    expect(facts[3].parts[2]).toEqual({ text: '−3.2', tone: 'bad' });
  });

  it('says ahead when first and tied when level', () => {
    const first = summaryFacts(
      input({ competitors: leaderboard(['Ansvisor', 20, true], ['B', 18.5]) }),
      t,
    );
    const tied = summaryFacts(
      input({ competitors: leaderboard(['Ansvisor', 20, true], ['B', 20]) }),
      t,
    );

    expect(summaryText([first[1]], null)).toBe('#1 of 2 · 1.5 pts ahead of B');
    expect(summaryText([tied[1]], null)).toBe('#1 of 2 · tied with B');
  });

  it('leaves out what it has no data for, never showing a made-up 0', () => {
    const facts = summaryFacts(
      input({ trend: null, competitors: null, platformChanges: null, comparison: null }),
      t,
    );

    expect(facts).toEqual([]);
    expect(summaryContext(input({ trend: trend(17.4, null), comparison: null }), t, t)).toBeNull();
  });

  it('says the change includes new prompts when Same prompts is off', () => {
    const context = summaryContext(
      input({ comparison: { basis: 'all', samePrompts: 200, newPrompts: 509, droppedPrompts: 0 } }),
      t,
      t,
    );

    expect(context).toBe('vs Aug 14, 2026 – Sep 12, 2026 · includes 509 new prompts');
  });

  it('marks a score on under 20 answers and reads no change into it (VIS-005)', () => {
    const facts = summaryFacts(input({ answers: 14 }), t);
    expect(facts[0].parts.map((p) => p.text)).toEqual([
      '17.4',
      'visibility',
      '(low sample · 14 answers)',
    ]);
    // 20 or more is a full sample: the change shows, no mark.
    expect(summaryFacts(input({ answers: 20 }), t)[0].parts.map((p) => p.text)).toEqual([
      '17.4',
      'visibility',
      '+1.5',
    ]);
  });

  it('writes every number in the UI’s locale (VIS-005)', () => {
    const tr = input({ locale: 'tr', trend: trend(1234.5, -3.2) });
    const text = summaryText(summaryFacts(tr, t), summaryContext(tr, t, t));
    expect(text).toContain('1.234,5 visibility −3,2');
    expect(text).toContain('0,9 pts behind Peec AI');
    expect(text).toContain('vs 14 Ağu 2026 – 12 Eyl 2026');
  });
});

/**
 * A brand's first day: every prompt is new and nothing was answered before,
 * so "50 new prompts excluded" read like data dropped.
 */
describe('a first measurement', () => {
  const first = { basis: 'same' as const, samePrompts: 0, newPrompts: 50, droppedPrompts: 0 };

  it('is no prompt answered in the period before', () => {
    expect(isFirstMeasurement({ comparison: first })).toBe(true);
    expect(isFirstMeasurement({ comparison: { ...first, basis: 'all' } })).toBe(true);
    // Prompts answered before, in both periods or only then: a comparison.
    expect(isFirstMeasurement({ comparison: { ...first, samePrompts: 1 } })).toBe(false);
    expect(isFirstMeasurement({ comparison: { ...first, droppedPrompts: 1 } })).toBe(false);
    // No read, or no answers at all: nothing is claimed.
    expect(isFirstMeasurement({ comparison: null })).toBe(false);
    expect(isFirstMeasurement({ comparison: { ...first, newPrompts: 0 } })).toBe(false);
  });

  it('says so instead of the prompts left out, with no change and no movers', () => {
    const day1 = input({ comparison: first });
    const facts = summaryFacts(day1, t);
    expect(summaryContext(day1, t, t)).toBe('First measurement · no earlier period to compare');
    expect(summaryText(facts, summaryContext(day1, t, t))).toBe(
      '17.4 visibility · #3 of 3 · 0.9 pts behind Peec AI · ' +
        'First measurement · no earlier period to compare',
    );
  });
});

/**
 * A brand's first days (lib/insights-first-days, the owner's mockup of 17
 * Dec 2026): on day 2 the period before has answers, but a day against a day
 * says nothing yet, so no change, no "Up most / Down most", no "vs" dates.
 */
describe("a brand's first days", () => {
  // insights.summary's own keys (the shared `t` above has compare's firstMeasurement).
  const tSummary = (key: string, values: Record<string, string | number> = {}) =>
    ({ firstMeasurement: 'First measurement', trendFromDay3: 'trend from day 3' })[key] ??
    t(key, values);

  it('drop the change, the movers and the compared dates, and say the trend comes from day 3', () => {
    const day2 = input({ firstDays: true });
    const facts = summaryFacts(day2, tSummary);
    expect(summaryText(facts, summaryContext(day2, tSummary, t))).toBe(
      '17.4 visibility · #3 of 3 · 0.9 pts behind Peec AI · First measurement · trend from day 3',
    );
  });

  it('leave old figures to say their day', () => {
    const old = input({ firstDays: true, stale: { day: 'Oct 8', paused: false } });
    expect(summaryContext(old, tSummary, t)).toBe(
      'As of Oct 8 · No run since then, so no change is shown.',
    );
  });
});

/**
 * A brand whose figures are old (paused, or no run in 36 hours): they stay,
 * dated, with no change and no mover, since nothing new came in.
 */
describe('figures that are old', () => {
  it('drop the change and the movers, and say the day they are as of', () => {
    const paused = input({ stale: { day: 'Oct 8', paused: true } });
    const facts = summaryFacts(paused, t);
    expect(summaryText(facts, summaryContext(paused, t, t))).toBe(
      '17.4 visibility · #3 of 3 · 0.9 pts behind Peec AI · ' +
        'As of Oct 8 · Tracking is paused, so no change is shown.',
    );
  });

  it('say why when the day is not known, or when no run came in', () => {
    expect(summaryContext(input({ stale: { day: null, paused: true } }), t, t)).toBe(
      'Tracking is paused, so no change is shown.',
    );
    expect(summaryContext(input({ stale: { day: 'Oct 8', paused: false } }), t, t)).toBe(
      'As of Oct 8 · No run since then, so no change is shown.',
    );
  });

  it('leave current figures as they are', () => {
    expect(summaryContext(input({ stale: null }), t, t)).toBe(summaryContext(input(), t, t));
  });
});
