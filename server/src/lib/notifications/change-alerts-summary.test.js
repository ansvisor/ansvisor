import { beforeEach, describe, expect, it, vi } from 'vitest';

// The rows each table gives, and every filter asked of it.
const db = vi.hoisted(() => ({ alerts: [], competitors: [], error: null, asked: [] }));
vi.mock('../../config/supabase.js', () => {
  const query = (table) => {
    const filters = [];
    const q = {
      select: () => q,
      eq: (col, val) => (filters.push(['eq', col, val]), q),
      gte: (col, val) => (filters.push(['gte', col, val]), q),
      lte: (col, val) => (filters.push(['lte', col, val]), q),
      in: (col, val) => (filters.push(['in', col, val]), q),
      then: (resolve) => {
        db.asked.push([table, filters]);
        if (table === 'brand_change_alerts')
          return resolve(
            db.error ? { data: null, error: db.error } : { data: db.alerts, error: null },
          );
        return resolve({ data: db.competitors, error: null });
      },
    };
    return q;
  };
  return { default: { from: query } };
});

const { readChanges } = await import('./change-alerts-summary.js');

const row = (over = {}) => ({
  day: '2026-11-20',
  platform: 'gemini-web',
  competitor_id: null,
  metric: 'visibility',
  time_window: '3d',
  current_value: '29.8',
  baseline_value: '41.2',
  change: '-11.4',
  current_answers: 1240,
  ...over,
});
const WEEK = { brandId: 'b1', organizationId: 'o1', from: '2026-11-16', to: '2026-11-22' };

beforeEach(() => {
  db.alerts = [];
  db.competitors = [];
  db.error = null;
  db.asked = [];
});

describe('readChanges', () => {
  it("reads the brand's changes of the period, within its workspace, the best rise and biggest fall first", async () => {
    db.alerts = [
      row({ change: '-4' }),
      row({ competitor_id: 'c1', change: '11.4' }),
      row({ change: '-11.4' }),
      row({ metric: 'citation_share', change: '7' }),
    ];
    db.competitors = [{ id: 'c1', name: 'Peec AI' }];
    const changes = await readChanges(WEEK);
    expect(db.asked[0]).toEqual([
      'brand_change_alerts',
      [
        ['eq', 'brand_id', 'b1'],
        ['eq', 'organization_id', 'o1'],
        ['gte', 'day', '2026-11-16'],
        ['lte', 'day', '2026-11-22'],
      ],
    ]);
    // Competitor names only of the brand's own competitors.
    expect(db.asked[1]).toEqual([
      'competitors',
      [
        ['eq', 'brand_id', 'b1'],
        ['in', 'id', ['c1']],
      ],
    ]);
    expect(changes.total).toBe(4);
    // The best rise, then the biggest fall; same size: the brand's own first.
    expect(changes.top.map((c) => [c.competitorId, c.change])).toEqual([
      [null, 7],
      [null, -11.4],
      ['c1', 11.4],
    ]);
    expect(changes.top[1]).toMatchObject({ window: '3d', current: 29.8, baseline: 41.2 });
    expect(changes.competitors.get('c1')).toBe('Peec AI');
  });

  it('leaves out a competitor no longer tracked, and is null with nothing left', async () => {
    db.alerts = [row({ competitor_id: 'gone', change: '20' })];
    expect(await readChanges(WEEK)).toBeNull();
    db.alerts = [];
    expect(await readChanges(WEEK)).toBeNull();
  });

  it('is null on a database without 00691, and fails on another error', async () => {
    db.error = { code: '42P01', message: 'missing' };
    expect(await readChanges(WEEK)).toBeNull();
    db.error = { code: 'XX000', message: 'boom' };
    await expect(readChanges(WEEK)).rejects.toThrow('brand_change_alerts: boom');
  });
});
