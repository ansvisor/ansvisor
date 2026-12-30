import { describe, expect, it } from 'vitest';
import {
  cardVerdict,
  clicksGap,
  draftsByResult,
  figuresAt,
  latestStage,
  movement,
  offersImprove,
  outcomesAt,
  readyOn,
  scorecardsOf,
  verdictOf,
  type DraftScorecard,
  type ScorecardRow,
  type ScorecardWindow,
  type Stage,
} from './scorecard';

const row = (over: Partial<ScorecardRow> = {}): ScorecardRow => ({
  draftId: 'd1',
  method: 'optimize',
  publishedOn: '2026-09-12',
  onDomain: true,
  stage: 60,
  citations: { cur: 45, prev: 11 },
  answers: { cur: 900, prev: 900 },
  ...over,
});
const EARLIER = '2026-01-01';

describe('movement', () => {
  it.each([
    [45, 11, 'gained'],
    [9, 22, 'lost'],
    [15, 14, 'flat'],
    // 20% but only two citations: chance.
    [12, 10, 'flat'],
    [15, 10, 'gained'],
    // Ten citations, but not 20%.
    [110, 100, 'flat'],
    [120, 100, 'gained'],
    [80, 100, 'lost'],
    [0, 10, 'lost'],
    [10, 0, 'gained'],
    [9, 1, 'low'],
    [0, 0, 'low'],
  ])('%i after %i before is %s', (cur, prev, expected) => {
    expect(movement(cur, prev)).toBe(expected);
  });
});

describe('verdictOf', () => {
  it('compares an optimized page with its own 30 days before', () => {
    expect(verdictOf(row(), EARLIER)).toBe('gained');
    expect(verdictOf(row({ citations: { cur: 9, prev: 22 } }), EARLIER)).toBe('lost');
  });

  it('says why a page has no result', () => {
    expect(verdictOf(row({ publishedOn: null, stage: null }), EARLIER)).toBe('noAddress');
    expect(verdictOf(row({ onDomain: false, stage: null }), EARLIER)).toBe('offDomain');
    expect(verdictOf(row({ stage: null }), EARLIER)).toBe('early');
  });

  it('never calls a new page lost, and needs enough citations to call it gained', () => {
    const fresh = (cur: number) => row({ method: 'create', citations: { cur, prev: 0 } });
    expect(verdictOf(fresh(10), EARLIER)).toBe('gained');
    expect(verdictOf(fresh(9), EARLIER)).toBe('low');
    expect(verdictOf(fresh(0), EARLIER)).toBe('low');
    // Nothing to compare with either way: tracking may have started after it went live.
    expect(verdictOf(fresh(10), '2026-09-20')).toBe('gained');
    // A page written new but cited before was there already.
    expect(verdictOf(row({ method: 'create' }), EARLIER)).toBe('gained');
  });

  it('does not compare what tracking did not cover', () => {
    // The first day of the 30 before is Aug 13.
    expect(verdictOf(row(), '2026-08-13')).toBe('gained');
    expect(verdictOf(row(), '2026-08-14')).toBe('trackedLate');
    expect(verdictOf(row({ answers: { cur: 900, prev: 0 } }), EARLIER)).toBe('trackedLate');
    // Day 60's window starts on Oct 13.
    expect(verdictOf(row(), '2026-10-14')).toBe('untracked');
    expect(verdictOf(row({ answers: { cur: 0, prev: 900 } }), EARLIER)).toBe('untracked');
    expect(verdictOf(row(), null)).toBe('untracked');
  });

  it('does not take a change in tracking for a change in citations', () => {
    expect(verdictOf(row({ answers: { cur: 1800, prev: 900 } }), EARLIER)).toBe('gained');
    expect(verdictOf(row({ answers: { cur: 1801, prev: 900 } }), EARLIER)).toBe('trackingChanged');
    expect(verdictOf(row({ answers: { cur: 400, prev: 900 } }), EARLIER)).toBe('trackingChanged');
  });
});

it('offers Improve for a loss or no clear change, and for few citations from day 60', () => {
  expect(offersImprove('lost', 30)).toBe(true);
  expect(offersImprove('flat', 30)).toBe(true);
  expect(offersImprove('low', 30)).toBe(false);
  expect(offersImprove('low', 60)).toBe(true);
  expect(offersImprove('gained', 90)).toBe(false);
  expect(offersImprove('trackedLate', 90)).toBe(false);
});

it('is ready once its last whole day is over', () => {
  expect(readyOn('2026-12-14', 30)).toBe('2027-01-14');
});

it('lists drafts by result', () => {
  const cards = scorecardsOf(
    [
      row(),
      row({ draftId: 'd2', stage: null }),
      row({ draftId: 'd3', citations: { cur: 1, prev: 2 } }),
    ],
    EARLIER,
  );
  const drafts = [{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }, { id: 'd4' }];
  expect(draftsByResult(drafts, cards, 'all')).toEqual(drafts);
  expect(draftsByResult(drafts, cards, 'gained')).toEqual([{ id: 'd1' }]);
  expect(draftsByResult(drafts, cards, 'early')).toEqual([{ id: 'd2' }]);
  expect(draftsByResult(drafts, null, 'lost')).toEqual([]);
});

const at = (stage: 0 | Stage, over: Partial<ScorecardWindow> = {}): ScorecardWindow => ({
  stage,
  answers: 900,
  citations: 11,
  prompts: 4,
  aiVisits: 18,
  gscClicks: 210,
  keyEvents: 3,
  transactions: 2,
  revenue: 80,
  goals: {},
  goalRevenue: [],
  ...over,
});
const card = (over: Partial<DraftScorecard> = {}): DraftScorecard => ({
  draftId: 'd1',
  method: 'optimize',
  url: 'https://acme.example/guide',
  publishedOn: '2026-09-12',
  onDomain: true,
  windows: [at(0), at(30, { citations: 29 }), at(60, { citations: 45 })],
  trackedSince: EARLIER,
  visitsSince: EARLIER,
  gscSince: EARLIER,
  gscUntil: '2026-12-01',
  analyticsSince: null,
  purchases: false,
  conversionsSince: null,
  ...over,
});
const figure = (c: DraftScorecard, stage: Stage, key: string) =>
  figuresAt(c, stage).find((f) => f.key === key);

describe('a page’s card', () => {
  it('opens on its latest stage, with the list’s verdict', () => {
    expect(latestStage(card())).toBe(60);
    expect(cardVerdict(card(), 60)).toBe('gained');
    expect(latestStage(card({ windows: [] }))).toBeNull();
    expect(cardVerdict(card({ windows: [] }), null)).toBe('early');
    expect(cardVerdict(card({ windows: [], publishedOn: null, url: null }), null)).toBe(
      'noAddress',
    );
    expect(cardVerdict(card({ windows: [], onDomain: false }), null)).toBe('offDomain');
  });

  it('gives the four figures against the days before', () => {
    expect(figuresAt(card(), 60)).toEqual([
      { key: 'citations', cur: 45, prev: 11 },
      { key: 'prompts', cur: 4, prev: 4 },
      { key: 'aiVisits', cur: 18, prev: 18 },
      { key: 'gscClicks', cur: 210, prev: 210 },
    ]);
  });

  it('never shows 0 for what was not measured', () => {
    const none = card({ trackedSince: null, visitsSince: null, gscSince: null, gscUntil: null });
    expect(figuresAt(none, 60).map((f) => [f.cur, f.prev])).toEqual(Array(4).fill([null, null]));
    // Visits started after the page went live: counted, not compared.
    expect(figure(card({ visitsSince: '2026-09-20' }), 60, 'aiVisits')).toEqual({
      key: 'aiVisits',
      cur: 18,
      prev: null,
    });
  });

  it('gives a new page counts with nothing before', () => {
    const fresh = card({
      method: 'create',
      windows: [at(0, { citations: 0, prompts: 0, aiVisits: 0, gscClicks: 0 }), at(30)],
    });
    expect(figuresAt(fresh, 30).map((f) => f.prev)).toEqual([null, null, null, null]);
    expect(figure(fresh, 30, 'citations')!.cur).toBe(11);
  });

  it('says what Search Console does not cover', () => {
    expect(clicksGap(card(), 60)).toBeNull();
    expect(clicksGap(card({ gscSince: null }), 60)).toBe('none');
    // Day 60 is Nov 11.
    expect(clicksGap(card({ gscUntil: '2026-11-10' }), 60)).toBe('late');
    expect(figure(card({ gscUntil: '2026-11-10' }), 60, 'gscClicks')!.cur).toBeNull();
    expect(clicksGap(card({ gscSince: '2026-10-20' }), 60)).toBe('kept');
    expect(figure(card({ gscSince: '2026-10-20' }), 60, 'gscClicks')!.cur).toBeNull();
    expect(clicksGap(card({ gscSince: '2026-09-01' }), 60)).toBe('before');
    expect(figure(card({ gscSince: '2026-09-01' }), 60, 'gscClicks')).toEqual({
      key: 'gscClicks',
      cur: 210,
      prev: null,
    });
  });
});

describe('outcomesAt', () => {
  it('shows nothing where nothing is measured', () => {
    expect(outcomesAt(card(), 60, 'ecommerce')).toEqual([]);
    // Analytics connected after the window started.
    expect(outcomesAt(card({ analyticsSince: '2026-10-20' }), 60, 'b2b')).toEqual([]);
  });

  it('takes the snippet’s conversions, by the kind of site', () => {
    const converted = card({
      conversionsSince: EARLIER,
      analyticsSince: EARLIER,
      purchases: true,
      windows: [
        at(0, { goals: { demo: 1 } }),
        at(60, {
          goals: { demo: 3, order: 5, booking: 2 },
          goalRevenue: [{ currency: 'EUR', value: 50 }],
        }),
      ],
    });
    expect(outcomesAt(converted, 60, 'b2b')).toEqual([
      { key: 'signup', cur: 0, prev: 0 },
      { key: 'demo', cur: 3, prev: 1 },
    ]);
    expect(outcomesAt(converted, 60, 'ecommerce')).toEqual([
      { key: 'order', cur: 5, prev: 0 },
      { key: 'revenue', cur: [{ currency: 'EUR', value: 50 }], prev: [] },
    ]);
    expect(outcomesAt(converted, 60, 'b2c').map((o) => o.key)).toEqual(['booking', 'revenue']);
    expect(outcomesAt(converted, 60, 'app').map((o) => o.key)).toEqual(['signup', 'newsletter']);
  });

  it('does not vouch for a 0 in a window conversions started in', () => {
    // Day 60's window is Oct 13 to Nov 11.
    expect(outcomesAt(card({ conversionsSince: '2026-11-01' }), 60, 'b2b')).toEqual([]);
    const some = card({
      conversionsSince: '2026-11-01',
      windows: [at(0), at(60, { goals: { demo: 2 } })],
    });
    expect(outcomesAt(some, 60, 'b2b')).toEqual([
      { key: 'signup', cur: 0, prev: null },
      { key: 'demo', cur: 2, prev: null },
    ]);
  });

  it('falls back to Analytics: purchases for a shop, key events otherwise', () => {
    const measured = card({ analyticsSince: EARLIER, purchases: true });
    expect(outcomesAt(measured, 60, 'ecommerce')).toEqual([
      { key: 'order', cur: 2, prev: 2 },
      {
        key: 'revenue',
        cur: [{ currency: null, value: 80 }],
        prev: [{ currency: null, value: 80 }],
      },
    ]);
    expect(outcomesAt(measured, 60, 'b2b')).toEqual([{ key: 'keyEvents', cur: 3, prev: 3 }]);
    expect(outcomesAt({ ...measured, purchases: false }, 60, 'ecommerce')).toEqual([
      { key: 'keyEvents', cur: 3, prev: 3 },
    ]);
  });
});
