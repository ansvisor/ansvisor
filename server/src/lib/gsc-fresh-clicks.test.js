import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Search Console's fresh clicks (00685): the property's clicks by day, read
 * with dataState "all", come in as provisional for the days Google is still
 * collecting, and a later read replaces them with its final figures.
 */

const state = vi.hoisted(() => ({ responses: [], calls: [], stored: new Map() }));

vi.mock('./composio.js', () => ({
  isComposioConfigured: () => true,
  queryGscSearchAnalytics: async () => [],
  queryGscSearchAnalyticsWithMetadata: async (_target, args) => {
    state.calls.push(args);
    const next = state.responses.shift();
    if (next instanceof Error) throw next;
    return next ?? { rows: [], metadata: null };
  },
}));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('./brand-integrations.js', () => ({
  connectedBrands: async () => [],
  composioTarget: (c) => c,
}));
// The admin client keeps upserted rows by their conflict key, as Postgres would.
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      upsert: async (rows, { onConflict }) => {
        for (const row of rows) {
          const key = [table, ...onConflict.split(',').map((col) => row[col])].join('|');
          state.stored.set(key, row);
        }
        return { error: null };
      },
    }),
  },
}));

import { mapDailyTotals, mapHourlyTotals, provisionalFrom, syncFreshClicks } from './gsc-sync.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const day = (date, clicks) => ({ keys: [date], clicks, impressions: clicks * 10 });
const storedDays = () =>
  [...state.stored.values()]
    .filter((row) => row.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, clicks, is_final }) => ({ date, clicks, is_final }));

describe('provisionalFrom', () => {
  it("takes Google's first incomplete date", () => {
    expect(provisionalFrom({ first_incomplete_date: '2026-12-21' }, NOW)).toBe('2026-12-21');
  });

  it('takes the last days as provisional when the response says nothing', () => {
    expect(provisionalFrom(null, NOW)).toBe('2026-12-21');
    expect(provisionalFrom({ first_incomplete_date: 'soon' }, NOW)).toBe('2026-12-21');
  });
});

describe('mapDailyTotals', () => {
  const opts = { from: '2026-12-18', firstProvisional: '2026-12-21', syncedAt: 'now' };

  it('marks the days from the first incomplete one as provisional', () => {
    const rows = mapDailyTotals('b1', [day('2026-12-20', 30), day('2026-12-21', 41)], opts);
    expect(rows.map(({ date, clicks, is_final }) => [date, clicks, is_final])).toEqual([
      ['2026-12-18', 0, true],
      ['2026-12-19', 0, true],
      ['2026-12-20', 30, true],
      ['2026-12-21', 41, false],
    ]);
    expect(rows[2]).toMatchObject({ brand_id: 'b1', impressions: 300, synced_at: 'now' });
  });

  it('writes the days Google left out as no clicks, up to its latest day only', () => {
    const rows = mapDailyTotals('b1', [day('2026-12-18', 5), day('2026-12-20', 7)], opts);
    expect(rows.map((r) => [r.date, r.clicks])).toEqual([
      ['2026-12-18', 5],
      ['2026-12-19', 0],
      ['2026-12-20', 7],
    ]);
  });

  it('writes nothing for an empty response', () => {
    expect(mapDailyTotals('b1', [], opts)).toEqual([]);
  });
});

describe('mapHourlyTotals', () => {
  it("stores Google's Pacific Time hours as instants", () => {
    expect(
      mapHourlyTotals(
        'b1',
        [{ keys: ['2026-12-23T01:00:00-08:00'], clicks: 2 }, { keys: ['x'] }],
        'now',
      ),
    ).toEqual([
      {
        brand_id: 'b1',
        hour: '2026-12-23T09:00:00.000Z',
        clicks: 2,
        impressions: 0,
        synced_at: 'now',
      },
    ]);
  });
});

describe('syncFreshClicks', () => {
  const brand = { id: 'b1', gsc_property: 'sc-domain:acme.com', connection: { entityId: 'e' } };

  beforeEach(() => {
    state.responses = [];
    state.calls = [];
    state.stored = new Map();
  });

  it('reads by date with fresh data, then by hour', async () => {
    await syncFreshClicks(brand, 7, NOW);
    expect(state.calls.map((a) => [a.dimensions, a.data_state, a.start_date, a.end_date])).toEqual([
      [['date'], 'all', '2026-12-16', '2026-12-23'],
      [['hour'], 'hourly_all', '2026-12-21', '2026-12-23'],
    ]);
  });

  it('replaces provisional days with final ones on the next read', async () => {
    // Today's read: Google is still collecting the 22nd and the 23rd.
    state.responses = [
      {
        rows: [day('2026-12-21', 28), day('2026-12-22', 30), day('2026-12-23', 11)],
        metadata: { first_incomplete_date: '2026-12-22' },
      },
    ];
    await syncFreshClicks(brand, 2, NOW);
    expect(storedDays()).toEqual([
      { date: '2026-12-21', clicks: 28, is_final: true },
      { date: '2026-12-22', clicks: 30, is_final: false },
      { date: '2026-12-23', clicks: 11, is_final: false },
    ]);

    // A day later the 22nd is final, with its full count.
    state.responses = [
      {
        rows: [day('2026-12-22', 41), day('2026-12-23', 39), day('2026-12-24', 6)],
        metadata: { first_incomplete_date: '2026-12-23' },
      },
    ];
    await syncFreshClicks(brand, 2, NOW + 86_400_000);
    expect(storedDays()).toEqual([
      { date: '2026-12-21', clicks: 28, is_final: true },
      { date: '2026-12-22', clicks: 41, is_final: true },
      { date: '2026-12-23', clicks: 39, is_final: false },
      { date: '2026-12-24', clicks: 6, is_final: false },
    ]);
  });

  it('keeps the days when the hourly read fails', async () => {
    state.responses = [{ rows: [day('2026-12-23', 3)], metadata: null }, new Error('GSC 500')];
    expect(await syncFreshClicks(brand, 0, NOW)).toEqual({ daily: 1, hourly: null });
    expect(storedDays()).toEqual([{ date: '2026-12-23', clicks: 3, is_final: false }]);
  });
});
