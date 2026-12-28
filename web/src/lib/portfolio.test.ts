// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  ALL,
  BULK_AT_ONCE,
  NONE,
  clientGroups,
  filterPortfolio,
  hasPortfolio,
  isBulkReportTemplate,
  normalizeClientGroup,
  revenueChange,
  revenueWindows,
  runFewAtATime,
  sortPortfolio,
  summarizePortfolio,
  templatePeriod,
  weekWindows,
  type PortfolioBrand,
} from './portfolio';

const brand = (name: string, over: Partial<PortfolioBrand> = {}): PortfolioBrand => ({
  id: name.toLowerCase(),
  name,
  domain: `${name.toLowerCase()}.example`,
  logoUrl: null,
  isActive: true,
  clientGroup: null,
  ownerId: null,
  visibility: 40,
  trend: [38, 39, 41, 40],
  change: -1,
  lostPrompts: 0,
  openActions: 2,
  lastReport: null,
  aiRevenue: null,
  failed: false,
  ...over,
});

describe('hasPortfolio (development plan, item 06)', () => {
  it('needs two of the account’s own brands: the demo brand isn’t one', () => {
    expect(hasPortfolio([{ isDemo: false }])).toBe(false);
    expect(hasPortfolio([{ isDemo: false }, { isDemo: true }])).toBe(false);
    expect(hasPortfolio([{ isDemo: false }, { isDemo: false }])).toBe(true);
  });
});

describe('weekWindows', () => {
  it('gives the last four weeks of whole UTC days, oldest first, the last ending today', () => {
    expect(weekWindows(new Date('2026-12-08T23:30:00Z'))).toEqual([
      { dayFrom: '2026-11-11', dayTo: '2026-11-17' },
      { dayFrom: '2026-11-18', dayTo: '2026-11-24' },
      { dayFrom: '2026-11-25', dayTo: '2026-12-01' },
      { dayFrom: '2026-12-02', dayTo: '2026-12-08' },
    ]);
  });
});

describe('AI revenue (growth plan item 12)', () => {
  it('reads the four weeks the line covers and the four before, day for day', () => {
    const weeks = weekWindows(new Date('2026-12-08T12:00:00Z'));
    expect(revenueWindows(weeks)).toEqual({
      current: { dayFrom: '2026-11-11', dayTo: '2026-12-08' },
      previous: { dayFrom: '2026-10-14', dayTo: '2026-11-10' },
    });
  });

  it('crosses a month and a year end without losing a day', () => {
    const weeks = weekWindows(new Date('2027-01-03T00:30:00Z'));
    expect(revenueWindows(weeks)).toEqual({
      current: { dayFrom: '2026-12-07', dayTo: '2027-01-03' },
      previous: { dayFrom: '2026-11-09', dayTo: '2026-12-06' },
    });
  });

  it('gives the change in whole percent, and none with nothing before', () => {
    expect(revenueChange({ current: 1250.5, previous: 1000 })).toBe(25);
    expect(revenueChange({ current: 400, previous: 1000 })).toBe(-60);
    expect(revenueChange({ current: 300, previous: 0 })).toBeNull();
    expect(revenueChange(null)).toBeNull();
  });
});

describe('sortPortfolio', () => {
  const brands = [
    brand('Orkide', { change: 0.6, visibility: 58.2, openActions: 4 }),
    brand('Sedir', { change: -2.6, visibility: 46.9, openActions: 5 }),
    brand('Kıvılcım', { change: -0.8, visibility: 38.8, openActions: 4 }),
    brand('Yeni', { change: null, visibility: null, openActions: null }),
  ];
  const names = (sort: Parameters<typeof sortPortfolio>[1]) =>
    sortPortfolio(brands, sort, 'tr').map((b) => b.name);

  it('puts the biggest drop first, and a brand with no change last', () => {
    expect(names('drops')).toEqual(['Sedir', 'Kıvılcım', 'Orkide', 'Yeni']);
  });

  it('sorts by visibility or open actions, highest first, ties by name', () => {
    expect(names('visibility')).toEqual(['Orkide', 'Sedir', 'Kıvılcım', 'Yeni']);
    expect(names('actions')).toEqual(['Sedir', 'Kıvılcım', 'Orkide', 'Yeni']);
  });

  it('sorts by name in the reader’s language', () => {
    expect(names('name')).toEqual(['Kıvılcım', 'Orkide', 'Sedir', 'Yeni']);
  });
});

describe('summarizePortfolio', () => {
  it('averages the scores and changes the brands have, and adds up the rest', () => {
    expect(
      summarizePortfolio([
        brand('A', { visibility: 46.9, change: -2.6, lostPrompts: 4, openActions: 5 }),
        brand('B', { visibility: 58.2, change: 0.6, lostPrompts: 2, openActions: 4 }),
        brand('C', { visibility: null, change: null, lostPrompts: null, openActions: null }),
      ]),
    ).toEqual({
      brands: 3,
      averageVisibility: 52.6,
      averageChange: -1,
      down: 1,
      lostPrompts: 6,
      openActions: 9,
    });
  });

  it('has no average while no brand has a score', () => {
    expect(summarizePortfolio([brand('A', { visibility: null, change: null })])).toMatchObject({
      averageVisibility: null,
      averageChange: null,
      down: 0,
    });
  });
});

describe('client groups and owners (00600)', () => {
  const brands = [
    brand('Orkide', { clientGroup: 'Acme Group', ownerId: 'u1' }),
    brand('Sedir', { clientGroup: 'acme group', ownerId: 'u2' }),
    brand('Kivilcim', { clientGroup: 'Beta', ownerId: null }),
    brand('Lale'),
  ];
  const names = (rows: PortfolioBrand[]) => rows.map((b) => b.name);

  it('tidies a client group, and refuses one too long', () => {
    expect(normalizeClientGroup('  Acme   Group ')).toBe('Acme Group');
    expect(normalizeClientGroup('   ')).toBeNull();
    expect(normalizeClientGroup(null)).toBeNull();
    expect(normalizeClientGroup('x'.repeat(80))).toHaveLength(80);
    expect(normalizeClientGroup('x'.repeat(81))).toBeNull();
  });

  it('lists each client group once, whatever its case, in alphabetical order', () => {
    expect(clientGroups(brands, 'en')).toEqual(['Acme Group', 'Beta']);
  });

  it('keeps one client’s brands, the ungrouped ones, or everything', () => {
    expect(names(filterPortfolio(brands, { client: 'Acme Group', owner: ALL }, 'en'))).toEqual([
      'Orkide',
      'Sedir',
    ]);
    expect(names(filterPortfolio(brands, { client: NONE, owner: ALL }, 'en'))).toEqual(['Lale']);
    expect(filterPortfolio(brands, { client: ALL, owner: ALL }, 'en')).toHaveLength(4);
  });

  it('keeps one person’s brands, the ones without an owner, and both filters together', () => {
    expect(names(filterPortfolio(brands, { client: ALL, owner: 'u2' }, 'en'))).toEqual(['Sedir']);
    expect(names(filterPortfolio(brands, { client: ALL, owner: NONE }, 'en'))).toEqual([
      'Kivilcim',
      'Lale',
    ]);
    expect(names(filterPortfolio(brands, { client: 'Acme Group', owner: 'u1' }, 'en'))).toEqual([
      'Orkide',
    ]);
  });

  it('never takes a client group named like a fixed choice for one', () => {
    const odd = [brand('Nimbus', { clientGroup: 'None' }), brand('Lale')];
    expect(names(filterPortfolio(odd, { client: NONE, owner: ALL }, 'en'))).toEqual(['Lale']);
    expect(names(filterPortfolio(odd, { client: 'None', owner: ALL }, 'en'))).toEqual(['Nimbus']);
  });
});

describe('bulk actions (growth plan item 20)', () => {
  it('runs a few at a time, the next as one finishes, and keeps each result in order', async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const results = await runFewAtATime(
      ['a', 'b', 'c', 'd', 'e'],
      2,
      async (id) => {
        running += 1;
        most = Math.max(most, running);
        // The first finishes last: the others don't wait for it.
        await new Promise((resolve) => setTimeout(resolve, id === 'a' ? 20 : 1));
        running -= 1;
        return `${id}!`;
      },
      'failed',
      (id) => order.push(id),
    );
    expect(most).toBe(2);
    expect(results).toEqual(['a!', 'b!', 'c!', 'd!', 'e!']);
    expect(order).toEqual(['b', 'c', 'd', 'e', 'a']);
  });

  it('gives a failure its own result and goes on with the rest', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: [string, string][] = [];
    const results = await runFewAtATime(
      ['a', 'b', 'c'],
      BULK_AT_ONCE.report,
      async (id) => {
        if (id === 'b') throw new Error('offline');
        return 'done';
      },
      'failed',
      (id, result) => seen.push([id, result]),
    );
    spy.mockRestore();
    expect(results).toEqual(['done', 'failed', 'done']);
    expect(seen).toContainEqual(['b', 'failed']);
  });

  it('runs nothing for no brands', async () => {
    const work = vi.fn();
    expect(await runFewAtATime([], 4, work, 'failed')).toEqual([]);
    expect(work).not.toHaveBeenCalled();
  });

  it("offers the Reports page's template cards only", () => {
    expect(isBulkReportTemplate('weekly_visibility')).toBe(true);
    expect(isBulkReportTemplate('citation_sources')).toBe(true);
    // A template that isn't a card, and anything else.
    expect(isBulkReportTemplate('competitor_benchmark')).toBe(false);
    expect(isBulkReportTemplate('nope')).toBe(false);
    expect(isBulkReportTemplate(undefined)).toBe(false);
  });

  it("covers a template's default period in whole days, as a Reports card does", () => {
    const now = new Date('2026-12-10T09:30:00Z');
    expect(templatePeriod('7d', now)).toEqual({
      dateFrom: '2026-12-04T00:00:00.000Z',
      dateTo: '2026-12-10T23:59:59.999Z',
    });
    expect(templatePeriod('30d', now).dateFrom).toBe('2026-11-11T00:00:00.000Z');
  });
});
