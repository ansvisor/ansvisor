import { describe, expect, it } from 'vitest';
import type { QueryFanoutData } from '@/lib/actions/fanout';
import { fanoutWindows, mapAtOnce, packFanout, unpackFanout } from './fanout-windows';

const DAY = 86_400_000;
const now = Date.parse('2026-12-27T12:00:00.000Z');
const ago = (days: number) => new Date(now - days * DAY).toISOString();

describe('fanoutWindows', () => {
  it('covers each range with windows that meet, few enough at 90 days', () => {
    for (const [days, count] of [
      [1, 1],
      [7, 7],
      [30, 17],
      [90, 27],
    ]) {
      const windows = fanoutWindows(ago(days), undefined, now);
      expect(windows).toHaveLength(count);
      expect(windows[0].from).toBe(ago(days));
      expect(windows.at(-1)!.to).toBeNull();
      windows.slice(1).forEach((w, i) => expect(w.from).toBe(windows[i].to));
    }
  });

  it('cuts the latest ten days by the day, older ones longer', () => {
    const days = fanoutWindows(ago(90), undefined, now).map(
      (w) => ((w.to ? Date.parse(w.to) : now) - Date.parse(w.from)) / DAY,
    );
    expect(days.slice(-10)).toEqual(Array(10).fill(1));
    expect(days.slice(-17, -10)).toEqual(Array(7).fill(3));
    // The oldest takes what is left of the range.
    expect(days.slice(0, 10)).toEqual([5, ...Array(9).fill(6)]);
  });

  it('is one window for a range that starts at its end', () => {
    expect(fanoutWindows(ago(0), undefined, now)).toEqual([{ from: ago(0), to: null }]);
  });

  it('takes in the last moment of a custom range, and never runs past now', () => {
    const until = ago(1);
    expect(fanoutWindows(ago(2), until, now).at(-1)!.to).toBe(
      new Date(Date.parse(until) + 1).toISOString(),
    );
    const far = fanoutWindows(ago(2), '9999-01-01T00:00:00.000Z', now);
    expect(far).toHaveLength(2);
    expect(far[1].to).toBeNull();
    expect(fanoutWindows(ago(2), 'not a date', now)).toHaveLength(2);
  });
});

describe('mapAtOnce', () => {
  it('keeps the order and never runs more than the limit', async () => {
    let running = 0;
    let most = 0;
    const out = await mapAtOnce([1, 2, 3, 4, 5], 2, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50]);
    expect(most).toBe(2);
  });
});

describe('packFanout', () => {
  it('comes back the same', () => {
    const data: QueryFanoutData = {
      subQueries: [
        {
          query: 'best crm',
          engines: ['chatgpt-web', 'gemini'],
          timesSearched: 4,
          sourcedPrompts: [
            { id: 'p1', text: 'Best CRM?' },
            { id: 'p2', text: 'CRM for startups' },
          ],
          tracked: true,
          trackedPromptId: 'p3',
        },
        {
          query: 'crm price',
          engines: ['gemini'],
          timesSearched: 1,
          sourcedPrompts: [{ id: 'p2', text: 'CRM for startups' }],
          tracked: false,
          trackedPromptId: null,
        },
      ],
      totalObserved: 2,
      promptCoverage: [
        {
          id: 'p2',
          text: 'CRM for startups',
          totalRuns: 5,
          runsWithFanout: 2,
          platforms: ['copilot', 'gemini'],
          fanoutPlatforms: ['gemini'],
        },
      ],
      engines: [
        { platform: 'gemini', answers: 5, answersWithFanout: 2, subQueries: 2, lastFanoutAt: null },
      ],
      truncated: false,
    };
    const packed = packFanout(data);
    expect(packed.prompts).toHaveLength(2);
    expect(unpackFanout(JSON.parse(JSON.stringify(packed)))).toEqual(data);
  });
});
