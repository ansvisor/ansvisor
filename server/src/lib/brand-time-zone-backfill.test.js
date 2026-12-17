import { describe, expect, it, vi } from 'vitest';
import {
  MARKET_ZONES,
  US_STATE_ZONES,
  backfillBrandTimeZones,
  marketTimeZone,
} from './brand-time-zone-backfill.js';

/** A stand-in service-role client: brands to read, and every call made. */
function fakeDb(brands, { failOn = null } = {}) {
  const calls = [];
  const db = {
    calls,
    from: (table) => {
      const op = { table, steps: [] };
      calls.push(op);
      const chain = {};
      for (const method of ['select', 'is', 'eq', 'gte', 'order', 'range', 'update']) {
        chain[method] = (...args) => {
          op.steps.push([method, ...args]);
          return chain;
        };
      }
      chain.then = (resolve) => {
        const update = op.steps.find(([m]) => m === 'update');
        if (update) {
          const id = op.steps.find(([m, c]) => m === 'eq' && c === 'id')[2];
          if (id === failOn) return resolve({ data: null, error: { message: 'timeout' } });
          return resolve({ data: [{ id }], error: null });
        }
        return resolve({ data: brands, error: null });
      };
      return chain;
    },
  };
  return db;
}

const updates = (db) =>
  db.calls
    .filter((op) => op.steps.some(([m]) => m === 'update'))
    .map((op) => [
      op.steps.find(([m, c]) => m === 'eq' && c === 'id')[2],
      op.steps.find(([m]) => m === 'update')[1].tracking_time_zone,
    ]);

describe('marketTimeZone', () => {
  it('is the main zone of the brand’s country', () => {
    expect(marketTimeZone({ region: 'TR' })).toBe('Europe/Istanbul');
    expect(marketTimeZone({ region: 'de' })).toBe('Europe/Berlin');
    expect(marketTimeZone({ region: 'GB', state: 'CA' })).toBe('Europe/London');
  });

  it('is a US brand’s state’s zone, else New York’s', () => {
    expect(marketTimeZone({ region: 'US', state: 'CA' })).toBe('America/Los_Angeles');
    expect(marketTimeZone({ region: 'US', state: 'tx' })).toBe('America/Chicago');
    expect(marketTimeZone({ region: 'US', state: 'AZ' })).toBe('America/Phoenix');
    expect(marketTimeZone({ region: 'US', state: null })).toBe('America/New_York');
    expect(marketTimeZone({ region: 'US', state: 'ZZ' })).toBe('America/New_York');
  });

  it('is null for a market neither list names', () => {
    expect(marketTimeZone({ region: 'XX' })).toBeNull();
    expect(marketTimeZone({ region: null })).toBeNull();
  });

  it('names only zones this runtime knows', () => {
    for (const zone of [...Object.values(MARKET_ZONES), ...Object.values(US_STATE_ZONES)]) {
      expect(() => new Intl.DateTimeFormat('en-US', { timeZone: zone })).not.toThrow();
    }
  });
});

describe('backfillBrandTimeZones', () => {
  const brands = [
    { id: 'a', region: 'TR', state: null },
    { id: 'b', region: 'US', state: 'WA' },
    { id: 'c', region: 'XX', state: null },
  ];

  it('reads the non-demo brands without a zone, by id', async () => {
    const db = fakeDb([]);
    await backfillBrandTimeZones({ db, log: () => {}, sleep: async () => {} });
    expect(db.calls[0].steps).toEqual([
      ['select', 'id, region, state'],
      ['is', 'tracking_time_zone', null],
      ['eq', 'is_demo', false],
      ['order', 'id'],
      ['range', 0, 999],
    ]);
  });

  it('sets each brand’s market zone, only while its zone is still empty', async () => {
    const db = fakeDb(brands);
    const done = await backfillBrandTimeZones({ db, log: () => {}, sleep: async () => {} });

    expect(updates(db)).toEqual([
      ['a', 'Europe/Istanbul'],
      ['b', 'America/Los_Angeles'],
    ]);
    const update = db.calls.find((op) => op.steps.some(([m]) => m === 'update'));
    expect(update.steps).toContainEqual(['is', 'tracking_time_zone', null]);
    expect(done).toEqual({
      brands: 3,
      set: 2,
      unknown: 1,
      byZone: { 'Europe/Istanbul': 1, 'America/Los_Angeles': 1 },
    });
  });

  it('writes nothing on a dry run, and says how many go where', async () => {
    const db = fakeDb(brands);
    const log = vi.fn();
    const done = await backfillBrandTimeZones({ db, dryRun: true, log });

    expect(updates(db)).toEqual([]);
    expect(done.set).toBe(0);
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      '3 brand(s) without a zone: 2 to set, 1 with a market no list names (dry run)',
      '  America/Los_Angeles: 1',
      '  Europe/Istanbul: 1',
    ]);
  });

  it('resumes from a brand id', async () => {
    const db = fakeDb([]);
    await backfillBrandTimeZones({ db, fromBrand: 'b', log: () => {} });
    expect(db.calls[0].steps).toContainEqual(['gte', 'id', 'b']);
  });

  it('pauses after each update', async () => {
    const sleep = vi.fn(async () => {});
    await backfillBrandTimeZones({ db: fakeDb(brands), pauseMs: 7, log: () => {}, sleep });
    expect(sleep.mock.calls).toEqual([[7], [7]]);
  });

  it('stops at a failed update and names the brand to resume from', async () => {
    const db = fakeDb(brands, { failOn: 'b' });
    await expect(
      backfillBrandTimeZones({ db, log: () => {}, sleep: async () => {} }),
    ).rejects.toThrow('brand b: timeout. Resume with --from-brand b');
  });
});
