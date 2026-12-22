import { describe, expect, it } from 'vitest';
import {
  cellKey,
  citedPages,
  coverageLevel,
  engineName,
  lostWindows,
  pageKey,
  parseLostPrompts,
  periodForRange,
  placeLabel,
  summarizeLost,
  trackingStartExplains,
  windowWord,
  type LostCell,
} from './lost-prompts';

const cell = (over: Partial<LostCell> = {}): LostCell => ({
  promptId: 'p1',
  text: 'best coffee subscriptions',
  platform: 'chatgpt-web',
  kind: 'gone',
  before: { answers: 7, mentions: 7, position: 2 },
  now: { answers: 7, mentions: 0, position: null },
  rival: { competitorId: 'c1', name: 'Northbound', mentions: 5, beforeMentions: 0 },
  ...over,
});

describe('parseLostPrompts', () => {
  it('reads the function’s answer', () => {
    const data = parseLostPrompts({
      complete: true,
      as_of: '2026-12-08',
      last_week_lost: 2,
      regained: 1,
      cells: [
        {
          prompt_id: 'p1',
          text: 'best coffee subscriptions',
          platform: 'chatgpt-web',
          kind: 'gone',
          before: { answers: 7, mentions: 7, position: 2.0 },
          now: { answers: 7, mentions: 0, position: null },
          rival: {
            competitor_id: 'c1',
            name: 'Northbound',
            mentions: 5,
            before_mentions: 0,
          },
        },
        {
          prompt_id: 'p2',
          text: 'skip a delivery',
          platform: 'gemini-web',
          kind: 'dropped',
          before: { answers: 7, mentions: 7, position: '1.0' },
          now: { answers: 7, mentions: 7, position: '3.0' },
          rival: null,
        },
      ],
    });
    expect(data).toEqual({
      period: 'week',
      days: 7,
      complete: true,
      asOf: '2026-12-08',
      latestDay: null,
      lastWeekLost: 2,
      regained: 1,
      coverage: null,
      storedAt: null,
      preparing: false,
      tooLarge: false,
      cells: [
        cell(),
        {
          promptId: 'p2',
          text: 'skip a delivery',
          platform: 'gemini-web',
          kind: 'dropped',
          before: { answers: 7, mentions: 7, position: 1 },
          now: { answers: 7, mentions: 7, position: 3 },
          rival: null,
        },
      ],
    });
  });

  it('is null for no answer (no access), and leaves out rows it can’t read', () => {
    expect(parseLostPrompts(null)).toBeNull();
    const data = parseLostPrompts({
      as_of: null,
      cells: [{ prompt_id: 'p1', platform: 'chatgpt-web', kind: 'other' }, null, {}],
    });
    expect(data).toMatchObject({ complete: true, asOf: null, cells: [], lastWeekLost: 0 });
    expect(parseLostPrompts({ complete: false, as_of: 'soon' })?.complete).toBe(false);
  });

  it('reads a period’s answer: its length, coverage, and a stored or held 30 days', () => {
    const data = parseLostPrompts({
      as_of: '2026-12-08',
      cells: [],
      period: 'month',
      days: 30,
      latest_day: '2026-12-09',
      coverage: { now_days: 30, before_days: 12, first_day: '2026-10-28' },
      stored_at: '2026-12-09T06:00:00+00:00',
    });
    expect(data).toMatchObject({
      period: 'month',
      days: 30,
      asOf: '2026-12-08',
      latestDay: '2026-12-09',
      coverage: { nowDays: 30, beforeDays: 12, firstDay: '2026-10-28' },
      storedAt: '2026-12-09T06:00:00+00:00',
      preparing: false,
      tooLarge: false,
    });
    expect(parseLostPrompts({ period: 'month', as_of: null, preparing: true })).toMatchObject({
      period: 'month',
      preparing: true,
      tooLarge: false,
    });
    expect(parseLostPrompts({ period: 'month', as_of: null, too_large: true })?.tooLarge).toBe(
      true,
    );
    // An unknown period reads as the week; a bad stamp as none.
    expect(parseLostPrompts({ period: 'year', stored_at: 'soon' })).toMatchObject({
      period: 'week',
      days: 7,
      storedAt: null,
    });
  });
});

describe('the two windows', () => {
  it('ends the latest on the given day and the earlier the day before it starts', () => {
    expect(lostWindows('2026-12-08')).toEqual({
      now: { from: '2026-12-02', to: '2026-12-08' },
      before: { from: '2026-11-25', to: '2026-12-01' },
    });
    // Across a month and a year.
    expect(lostWindows('2027-01-03').before).toEqual({ from: '2026-12-21', to: '2026-12-27' });
  });

  it('spans a day or 30 days for those periods', () => {
    expect(lostWindows('2026-12-08', 1)).toEqual({
      now: { from: '2026-12-08', to: '2026-12-08' },
      before: { from: '2026-12-07', to: '2026-12-07' },
    });
    expect(lostWindows('2026-12-08', 30)).toEqual({
      now: { from: '2026-11-09', to: '2026-12-08' },
      before: { from: '2026-10-10', to: '2026-11-08' },
    });
  });

  it('names a day today only when it ends today', () => {
    expect(windowWord('day', '2026-12-09', '2026-12-09')).toBe('today');
    expect(windowWord('day', '2026-12-08', '2026-12-09')).toBe('day');
    expect(windowWord('week', '2026-12-09', '2026-12-09')).toBe('week');
    expect(windowWord('month', '2026-12-08', '2026-12-09')).toBe('month');
  });

  it('opens the period a range matches', () => {
    expect(periodForRange('24h')).toBe('day');
    expect(periodForRange('7d')).toBe('week');
    expect(periodForRange('30d')).toBe('month');
    expect(periodForRange('90d')).toBeNull();
    expect(periodForRange('')).toBeNull();
  });
});

describe('coverageLevel', () => {
  const at = (beforeDays: number, days: number) =>
    coverageLevel({ days, coverage: { nowDays: days, beforeDays, firstDay: '2026-11-01' } });

  it('is none with no earlier answers, thin under half the days, partial short of all', () => {
    expect(at(0, 30)).toBe('none');
    expect(at(14, 30)).toBe('thin');
    expect(at(15, 30)).toBe('partial');
    expect(at(29, 30)).toBe('partial');
    expect(at(30, 30)).toBe('full');
    expect(at(0, 1)).toBe('none');
    expect(at(1, 1)).toBe('full');
    expect(at(3, 7)).toBe('thin');
    expect(at(4, 7)).toBe('partial');
  });

  it('is full when the database gave no coverage (before 00598)', () => {
    expect(coverageLevel({ days: 7, coverage: null })).toBe('full');
  });
});

describe('trackingStartExplains', () => {
  // 7 days to Dec 9: the earlier window is Nov 26 – Dec 2.
  const at = (firstDay: string | null, asOf: string | null = '2026-12-09') =>
    trackingStartExplains({ asOf, days: 7, coverage: { nowDays: 7, beforeDays: 2, firstDay } });

  it('is true only when tracking began after the earlier window’s first day', () => {
    expect(at('2026-11-12')).toBe(false);
    expect(at('2026-11-26')).toBe(false);
    expect(at('2026-11-27')).toBe(true);
    expect(at('2026-12-05')).toBe(true);
  });

  it('is false without a first day, a latest day or coverage', () => {
    expect(at(null)).toBe(false);
    expect(at('2026-12-05', null)).toBe(false);
    expect(trackingStartExplains({ asOf: '2026-12-09', days: 7, coverage: null })).toBe(false);
  });
});

describe('summarizeLost', () => {
  it('counts the spots, the prompts, and who and where took the most', () => {
    expect(
      summarizeLost([
        cell(),
        cell({ platform: 'gemini-web' }),
        cell({ promptId: 'p2', rival: { ...cell().rival!, name: 'Kettle' } }),
        cell({ promptId: 'p3', platform: 'gemini-web', rival: null }),
      ]),
    ).toEqual({
      losses: 4,
      prompts: 3,
      topRival: { name: 'Northbound', count: 2 },
      // A tie goes to the engine listed first.
      topEngine: { platform: 'chatgpt-web', count: 2 },
    });
    expect(summarizeLost([])).toEqual({ losses: 0, prompts: 0, topRival: null, topEngine: null });
  });
});

describe('the labels', () => {
  it('shows a place only where the brand was named', () => {
    expect(placeLabel({ answers: 7, mentions: 7, position: 1.6 })).toBe('#2');
    expect(placeLabel({ answers: 7, mentions: 0, position: null })).toBeNull();
    expect(placeLabel({ answers: 7, mentions: 3, position: null })).toBeNull();
  });

  it('names engines and keys rows', () => {
    expect(engineName('chatgpt-web')).toBe('ChatGPT');
    expect(engineName('some-new-engine')).toBe('some-new-engine');
    expect(cellKey(cell())).toBe('p1:chatgpt-web');
  });
});

describe('the cited pages', () => {
  it('knows a page by its host and path', () => {
    expect(pageKey('https://www.Example.com/best/?utm=x#top')).toBe('example.com/best');
    expect(pageKey('not a url')).toBe('not a url');
  });

  it('marks each answer’s pages against the other’s', () => {
    const c = (url: string, title = '') => ({ url, title, startIndex: 0, endIndex: 0 });
    const pages = citedPages(
      [
        c('https://brewline.example/subscriptions'),
        c('https://bean.example/list/'),
        c('https://bean.example/list'),
      ],
      [c('https://www.bean.example/list', 'List'), c('https://cupcompare.example/best')],
    );
    expect(pages.before.map((p) => [p.label, p.mark])).toEqual([
      ['brewline.example/subscriptions', 'removed'],
      ['bean.example/list', 'kept'],
    ]);
    expect(pages.now.map((p) => [p.label, p.mark, p.title])).toEqual([
      ['bean.example/list', 'kept', 'List'],
      ['cupcompare.example/best', 'added', ''],
    ]);
    expect(citedPages([], [])).toEqual({ before: [], now: [] });
  });
});
