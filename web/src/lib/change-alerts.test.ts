import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHANGE_ALERTS,
  balanceChangeAlerts,
  isBadNews,
  pickChangeAlerts,
  parseChangeThreshold,
  parseMinAnswers,
  rowFromSettings,
  settingsFromRow,
  steadiestPlatform,
  validSettings,
  type ChangeAlert,
} from './change-alerts';

describe('parseChangeThreshold', () => {
  it('takes a number above 0 with one decimal at most, up to the metric’s largest', () => {
    expect(parseChangeThreshold('visibility', '10')).toBe(10);
    expect(parseChangeThreshold('visibility', ' 7.5 ')).toBe(7.5);
    expect(parseChangeThreshold('visibility', 100)).toBe(100);
    expect(parseChangeThreshold('average_position', '1.5')).toBe(1.5);
  });

  it('gives null for empty, the metric off', () => {
    expect(parseChangeThreshold('visibility', '')).toBeNull();
    expect(parseChangeThreshold('visibility', null)).toBeNull();
  });

  it('refuses 0, too large, two decimals and words', () => {
    expect(parseChangeThreshold('visibility', '0')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '101')).toBeUndefined();
    expect(parseChangeThreshold('average_position', '21')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '2.55')).toBeUndefined();
    expect(parseChangeThreshold('visibility', 'ten')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '-3')).toBeUndefined();
  });
});

describe('parseMinAnswers', () => {
  it('takes a whole number from 10 to 100,000', () => {
    expect(parseMinAnswers('30')).toBe(30);
    expect(parseMinAnswers(10)).toBe(10);
    expect(parseMinAnswers('9')).toBeUndefined();
    expect(parseMinAnswers('100001')).toBeUndefined();
    expect(parseMinAnswers('30.5')).toBeUndefined();
    expect(parseMinAnswers('')).toBeUndefined();
  });
});

describe('validSettings', () => {
  it('keeps valid settings, a metric turned off included', () => {
    const settings = {
      ...DEFAULT_CHANGE_ALERTS,
      thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, citation_share: null },
    };
    expect(validSettings(settings)).toEqual(settings);
  });

  it('refuses a bad threshold, bad answers or a missing switch', () => {
    const bad = (patch: object) => validSettings({ ...DEFAULT_CHANGE_ALERTS, ...patch });
    expect(
      bad({ thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, visibility: 0 } }),
    ).toBeUndefined();
    expect(bad({ minAnswers: 5 })).toBeUndefined();
    expect(bad({ enabled: 'yes' })).toBeUndefined();
    expect(validSettings(null)).toBeUndefined();
  });
});

describe('rows', () => {
  it('gives the defaults with no row, and round-trips a saved one', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_CHANGE_ALERTS);
    const settings = {
      enabled: false,
      competitors: false,
      minAnswers: 50,
      thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, average_position: null, visibility: 7.5 },
    };
    const row = rowFromSettings(settings);
    expect(row).toMatchObject({
      enabled: false,
      competitors: false,
      min_answers: 50,
      visibility_points: 7.5,
      position_places: null,
      share_of_voice_points: 5,
    });
    expect(settingsFromRow(row)).toEqual(settings);
  });

  it('reads numeric columns sent as text', () => {
    const row = { ...rowFromSettings(DEFAULT_CHANGE_ALERTS), visibility_points: '12.5' };
    expect(settingsFromRow(row as never).thresholds.visibility).toBe(12.5);
  });
});

describe('isBadNews', () => {
  it('reads each move the brand’s way', () => {
    expect(isBadNews({ competitorId: null, metric: 'visibility', change: -10 })).toBe(true);
    expect(isBadNews({ competitorId: null, metric: 'visibility', change: 10 })).toBe(false);
    expect(isBadNews({ competitorId: null, metric: 'negative_sentiment', change: 10 })).toBe(true);
    expect(isBadNews({ competitorId: null, metric: 'average_position', change: 1.2 })).toBe(true);
    expect(isBadNews({ competitorId: null, metric: 'average_position', change: -1 })).toBe(false);
    expect(isBadNews({ competitorId: 'c1', metric: 'visibility', change: 12 })).toBe(true);
    expect(isBadNews({ competitorId: 'c1', metric: 'share_of_voice', change: -6 })).toBe(false);
  });
});

describe('pickChangeAlerts', () => {
  const base: ChangeAlert = {
    id: 'a',
    day: '2026-12-24',
    platform: 'gemini-web',
    competitorId: null,
    competitorName: null,
    metric: 'visibility',
    window: '3d',
    current: 30,
    baseline: 40,
    change: -10,
    currentAnswers: 100,
  };
  const now = Date.parse('2026-12-24T12:00:00Z');

  it('lists newest first, then bad news, then the biggest move', () => {
    const picked = pickChangeAlerts(
      [
        { ...base, id: 'old', day: '2026-12-22', change: -30 },
        { ...base, id: 'good', change: 20 },
        { ...base, id: 'small', change: -6 },
        { ...base, id: 'big', change: -15 },
      ],
      {},
      now,
    );
    expect(picked.map((a) => a.id)).toEqual(['big', 'small', 'good', 'old']);
  });

  it('leaves out a change closed within the week, and brings it back after', () => {
    const day = 86_400_000;
    expect(pickChangeAlerts([base], { a: now - day }, now)).toEqual([]);
    expect(pickChangeAlerts([base], { a: now - 8 * day }, now)).toHaveLength(1);
  });
});

describe('balanceChangeAlerts', () => {
  const at = (id: string, change: number, over: Partial<ChangeAlert> = {}): ChangeAlert => ({
    id,
    day: '2026-12-24',
    platform: 'gemini-web',
    competitorId: null,
    competitorName: null,
    metric: 'visibility',
    window: '3d',
    current: 30,
    baseline: 40,
    change,
    currentAnswers: 100,
    ...over,
  });

  it('puts the first rise, then the first fall, then the rest in order, and counts each', () => {
    const { ordered, up, down } = balanceChangeAlerts([
      at('d1', -20),
      at('d2', -15),
      at('u1', 12),
      at('d3', -11),
      at('u2', 10),
    ]);
    expect(ordered.map((a) => a.id)).toEqual(['u1', 'd1', 'd2', 'd3', 'u2']);
    expect([up, down]).toEqual([2, 3]);
  });

  it('reads a rival’s loss as up and its gain as down', () => {
    const { ordered, up, down } = balanceChangeAlerts([
      at('gain', 12, { competitorId: 'c1' }),
      at('loss', -9, { competitorId: 'c1' }),
    ]);
    expect(ordered.map((a) => a.id)).toEqual(['loss', 'gain']);
    expect([up, down]).toEqual([1, 1]);
  });

  it('keeps the order with one way only', () => {
    expect(balanceChangeAlerts([at('a', -3), at('b', -2)]).ordered.map((a) => a.id)).toEqual([
      'a',
      'b',
    ]);
    expect(balanceChangeAlerts([])).toEqual({ ordered: [], up: 0, down: 0 });
  });
});

describe('steadiestPlatform', () => {
  const row = (name: string, visibility: number | null, change: number | null, status = 'ok') => ({
    name,
    status,
    visibility,
    change,
  });

  it('picks the smallest move, the higher score on a tie', () => {
    expect(steadiestPlatform([row('A', 20, 2), row('B', 18, -0.5), row('C', 40, 0.5)])?.name).toBe(
      'C',
    );
  });

  it('skips low samples, no change, a zero score and any move of 5 or more', () => {
    expect(
      steadiestPlatform([
        row('low', 30, 0, 'lowSample'),
        row('none', 30, null),
        row('zero', 0, 0),
        row('moved', 30, 5),
      ]),
    ).toBeNull();
    expect(steadiestPlatform(null)).toBeNull();
  });
});
