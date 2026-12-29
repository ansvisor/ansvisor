import { describe, expect, it } from 'vitest';
import { resolvePromptRange } from '@/config/prompt-options';
import { getDateRange } from '@/lib/date-range';
import {
  CACHED_VISIBILITY_READS,
  citationsFiltersKey,
  dayAligned,
  insightsWindowKey,
  mentionsWindowKey,
} from './keys';

/**
 * The cache's keys: requests a live read would answer the same share one;
 * windows that move with the clock have none.
 */

const at = (iso: string) => Date.parse(iso);

describe('mentionsWindowKey', () => {
  const rolling = (preset: '24h' | '7d' | '30d', now: string) => {
    // What the page sends: the preset's start a moment before the request.
    const realNow = Date.now;
    Date.now = () => at(now) - 300;
    try {
      return { from: resolvePromptRange(preset, undefined, 'UTC').from };
    } finally {
      Date.now = realNow;
    }
  };

  it('gives a rolling 30 days the same key all day', () => {
    const morning = mentionsWindowKey(
      rolling('30d', '2026-11-20T08:00:00Z'),
      at('2026-11-20T08:00:00Z'),
    );
    const evening = mentionsWindowKey(
      rolling('30d', '2026-11-20T21:00:00Z'),
      at('2026-11-20T21:00:00Z'),
    );
    expect(morning).not.toBeNull();
    expect(evening).toEqual(morning);
    expect(morning).toMatchObject({ days: 30, dayTo: '2026-11-20', open: true });
  });

  it('moves to the next day after midnight', () => {
    const today = mentionsWindowKey(
      rolling('7d', '2026-11-20T12:00:00Z'),
      at('2026-11-20T12:00:00Z'),
    );
    const tomorrow = mentionsWindowKey(
      rolling('7d', '2026-11-21T12:00:00Z'),
      at('2026-11-21T12:00:00Z'),
    );
    expect(tomorrow).not.toEqual(today);
  });

  it('has no key for the 24h window, read from the raw answers between exact bounds', () => {
    expect(
      mentionsWindowKey(rolling('24h', '2026-11-20T12:00:00Z'), at('2026-11-20T12:00:00Z')),
    ).toBeNull();
  });

  it('keys a custom range by its days, and its filters as the database reads them', () => {
    const base = { from: '2026-11-01T00:00:00.000Z', to: '2026-11-10T23:59:59.999Z' };
    const a = mentionsWindowKey({ ...base, search: '  Ferry ' }, at('2026-11-20T12:00:00Z'));
    const b = mentionsWindowKey({ ...base, search: 'ferry' }, at('2026-11-20T15:00:00Z'));
    expect(a).toEqual(b);
    expect(a).toMatchObject({ days: 10, dayTo: '2026-11-10', open: false });
    expect(
      mentionsWindowKey({ ...base, platform: 'perplexity' }, at('2026-11-20T12:00:00Z')),
    ).not.toEqual(a);
  });

  it('has no key next to a day boundary, where the database could round the other way', () => {
    // A custom range ending today: its length in days crosses a whole day at 01:00 UTC.
    const q = { from: '2026-11-18T00:00:00.000Z', to: '2026-11-20T01:00:00.000Z' };
    expect(mentionsWindowKey(q, at('2026-11-20T12:00:00Z'))).toBeNull();
  });

  it('refuses anything that is not a query', () => {
    expect(mentionsWindowKey(null, Date.now())).toBeNull();
    expect(mentionsWindowKey({ from: 'yesterday' }, Date.now())).toBeNull();
  });
});

describe('citationsFiltersKey', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const filters = (preset: '24h' | '7d' | 'custom', extra = {}) => {
    const { dateFrom, dateTo } = getDateRange(
      preset,
      { from: '2026-11-01', to: '2026-11-10' },
      now,
    );
    return { datePreset: preset, dateFrom, dateTo, ...extra };
  };

  it('keys the rollup presets by preset, not by the moving start', () => {
    const a = citationsFiltersKey(filters('24h'));
    const b = citationsFiltersKey({ ...filters('24h'), dateFrom: '2026-11-19T12:34:56.789Z' });
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
    expect(citationsFiltersKey(filters('7d'))).toMatchObject({ preset: '7d', dateFrom: null });
  });

  it('keys a custom range by its days', () => {
    expect(citationsFiltersKey(filters('custom'))).toMatchObject({
      dateFrom: '2026-11-01T00:00:00.000Z',
      dateTo: '2026-11-10T23:59:59.999Z',
    });
  });

  it('has no key for one prompt over a moving window (raw answers)', () => {
    expect(citationsFiltersKey(filters('7d', { promptIds: ['p1'] }))).toBeNull();
    expect(citationsFiltersKey(filters('custom', { promptIds: ['p1'] }))).not.toBeNull();
  });

  it('keeps the source scope and the filters apart', () => {
    const plain = citationsFiltersKey(filters('7d'));
    expect(citationsFiltersKey(filters('7d', { sourceScope: 'competitor' }))).not.toEqual(plain);
    expect(citationsFiltersKey(filters('7d', { regions: ['US'] }))).not.toEqual(plain);
    expect(citationsFiltersKey(filters('7d', { regions: [] }))).toEqual(plain);
  });
});

describe('insightsWindowKey', () => {
  it('keys whole-day windows and anchored ones, not a timestamp inside a day', () => {
    const week = getDateRange('7d', { from: '', to: '' }, new Date('2026-11-20T12:00:00Z'));
    expect(insightsWindowKey(week, false)).toMatchObject({
      days: { dayFrom: '2026-11-14', dayTo: '2026-11-20' },
      samePrompts: true,
    });
    const raw24h = { dateFrom: '2026-11-19T12:34:56.789Z' };
    expect(insightsWindowKey(raw24h, false)).toBeNull();
    expect(insightsWindowKey(raw24h, true)).not.toBeNull();
  });

  it('keeps Same prompts and the filters apart', () => {
    const base = { days: { dayFrom: '2026-11-14', dayTo: '2026-11-20' } };
    expect(insightsWindowKey({ ...base, samePrompts: false }, false)).not.toEqual(
      insightsWindowKey(base, false),
    );
    expect(insightsWindowKey({ ...base, topicId: 't1' }, false)).not.toEqual(
      insightsWindowKey(base, false),
    );
  });

  it('keeps each funnel stage apart, and the key without one as it was', () => {
    const base = { days: { dayFrom: '2026-11-14', dayTo: '2026-11-20' } };
    const learn = insightsWindowKey({ ...base, stage: 'learn' }, false);
    expect(learn).not.toEqual(insightsWindowKey(base, false));
    expect(learn).not.toEqual(insightsWindowKey({ ...base, stage: 'choose' }, false));
    expect(insightsWindowKey(base, false)).not.toHaveProperty('stage');
  });
});

describe('the cached reads', () => {
  it('are the Mentions, Citations and Lost reads and the filters', () => {
    expect(Object.keys(CACHED_VISIBILITY_READS).sort()).toEqual([
      'citationGaps',
      'citationsOverview',
      'filterOptions',
      'lostPrompts',
      'mentionsAnswerForms',
      'mentionsAnswerForms',
      'mentionsAnswerLanguage',
      'mentionsAnswerPlace',
      'mentionsList',
      'mentionsOverview',
      'mentionsPerception',
    ]);
  });

  it('keys Lost by its period, country and topic alone', () => {
    const key = CACHED_VISIBILITY_READS.lostPrompts!;
    const now = at('2026-12-08T12:00:00Z');
    expect(key([{ region: 'de', topicId: 't1', period: 'month' }], now)).toEqual({
      period: 'month',
      region: 'de',
      topicId: 't1',
    });
    // Empty and absent are the same "no filter".
    expect(key([{ region: '', topicId: null }], now)).toEqual(key([undefined], now));
  });

  it('keeps each period of Lost apart, an unknown or absent one with the week', () => {
    const key = CACHED_VISIBILITY_READS.lostPrompts!;
    const now = at('2026-12-08T12:00:00Z');
    const of = (period?: unknown) => key([{ region: 'de', period }], now);
    expect(of('day')).not.toEqual(of('week'));
    expect(of('month')).not.toEqual(of('week'));
    expect(of('day')).not.toEqual(of('month'));
    for (const same of [undefined, null, '', 'year', 7]) expect(of(same)).toEqual(of('week'));
  });

  it('keys a Mentions table page by its window, table state and page', () => {
    const key = CACHED_VISIBILITY_READS.mentionsList!;
    const q = { from: '2026-11-01T00:00:00.000Z', to: '2026-11-10T23:59:59.999Z' };
    const table = { sentiment: '', competitor: '', sort: 'newest', group: '' };
    const now = at('2026-11-20T12:00:00Z');
    expect(key([q, table, 0], now)).not.toEqual(key([q, table, 1], now));
    expect(key([q, { ...table, sort: 'oldest' }, 0], now)).not.toEqual(key([q, table, 0], now));
    expect(key([q, { ...table, place: 'end' }, 0], now)).not.toEqual(key([q, table, 0], now));
    // No place chosen keeps the key it had.
    expect(key([q, { ...table, place: '', form: '', language: '' }, 0], now)).toEqual(
      key([q, table, 0], now),
    );
    expect(key([q, null, 0], now)).toBeNull();
  });
});

describe('dayAligned', () => {
  it('accepts absent bounds, bare days and a day’s first or last moment', () => {
    for (const v of [
      undefined,
      null,
      '',
      '2026-11-20',
      '2026-11-20T00:00:00.000Z',
      '2026-11-20T23:59:59.999Z',
    ]) {
      expect(dayAligned(v)).toBe(true);
    }
    expect(dayAligned('2026-11-20T12:00:00.000Z')).toBe(false);
    expect(dayAligned(5)).toBe(false);
  });
});
